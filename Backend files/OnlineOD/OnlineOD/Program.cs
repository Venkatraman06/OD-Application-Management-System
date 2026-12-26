using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using OnlineOD.Data;
using OnlineOD.Service;
using OnlineOD.Services;
using System;
using System.Text;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);

// Support dynamic port binding for cloud platforms (e.g. Render, Railway)
var port = Environment.GetEnvironmentVariable("PORT");
if (!string.IsNullOrEmpty(port))
{
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
}

var rawConnectionString = Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection")
                       ?? builder.Configuration.GetConnectionString("DefaultConnection")
                       ?? Environment.GetEnvironmentVariable("DATABASE_URL")
                       ?? builder.Configuration["DATABASE_URL"]
                       ?? "";

var databaseProvider = Environment.GetEnvironmentVariable("DatabaseProvider")
                    ?? Environment.GetEnvironmentVariable("DATABASE_PROVIDER")
                    ?? builder.Configuration["DatabaseProvider"]
                    ?? "";

bool isPostgreSql;
if (databaseProvider.Equals("PostgreSQL", StringComparison.OrdinalIgnoreCase))
{
    isPostgreSql = true;
}
else if (databaseProvider.Equals("SqlServer", StringComparison.OrdinalIgnoreCase))
{
    isPostgreSql = false;
}
else
{
    // Automatic fallback: local SQL Server only when LocalDB/SQLExpress/Trusted_Connection is detected
    bool isLocalDb = rawConnectionString.Contains("(localdb)", StringComparison.OrdinalIgnoreCase)
                  || rawConnectionString.Contains("sqlexpress", StringComparison.OrdinalIgnoreCase)
                  || rawConnectionString.Contains("Trusted_Connection", StringComparison.OrdinalIgnoreCase);

    isPostgreSql = rawConnectionString.StartsWith("postgres", StringComparison.OrdinalIgnoreCase)
                || rawConnectionString.Contains("Host=", StringComparison.OrdinalIgnoreCase)
                || rawConnectionString.Contains("neon.tech", StringComparison.OrdinalIgnoreCase)
                || rawConnectionString.Contains("sslmode", StringComparison.OrdinalIgnoreCase)
                || (!isLocalDb && !string.IsNullOrWhiteSpace(rawConnectionString));
}

var connectionString = isPostgreSql
    ? ConvertPostgreSqlUriToConnectionString(rawConnectionString)
    : rawConnectionString.Trim().Trim('\"', '\'');

Console.WriteLine($"[Startup] Database provider selected: {(isPostgreSql ? "PostgreSQL" : "SQL Server")}");

if (isPostgreSql)
{
    AppContext.SetSwitch("Npgsql.EnableLegacyTimestampBehavior", true);
    builder.Services.AddDbContext<ApplicationDbContext, PostgreSqlDbContext>(options =>
        options.UseNpgsql(
            connectionString,
            npgsqlOptions => npgsqlOptions.EnableRetryOnFailure(
                maxRetryCount: 5,
                maxRetryDelay: TimeSpan.FromSeconds(30),
                errorCodesToAdd: null)));
}
else
{
    builder.Services.AddDbContext<ApplicationDbContext>(options =>
        options.UseSqlServer(
            connectionString,
            sqlOptions => sqlOptions.EnableRetryOnFailure(
                maxRetryCount: 5,
                maxRetryDelay: TimeSpan.FromSeconds(30),
                errorNumbersToAdd: null)));
}

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowAll", policy =>
    {
        var configuredOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
            ?? new[]
            {
                "https://od-application-management-system.vercel.app",
                "http://localhost:5500",
                "http://127.0.0.1:5500",
                "http://localhost:3000",
                "http://localhost:5088",
                "http://localhost:5183"
            };

        policy.WithOrigins(configuredOrigins)
              .SetIsOriginAllowed(origin =>
              {
                  if (string.IsNullOrEmpty(origin)) return false;
                  try
                  {
                      var uri = new Uri(origin);
                      return uri.Host == "localhost"
                          || uri.Host == "127.0.0.1"
                          || uri.Host.StartsWith("192.168.")
                          || uri.Host.Equals("od-application-management-system.vercel.app", StringComparison.OrdinalIgnoreCase);
                  }
                  catch
                  {
                      return false;
                  }
              })
              .AllowAnyMethod()
              .AllowAnyHeader()
              .WithExposedHeaders("X-Email-Status", "X-Email-Detail", "X-EventCoord-Status", "X-EventCoord-Detail");
    });
});

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
        options.JsonSerializerOptions.Converters.Add(new DateOnlyJsonConverter());
    });

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.ResolveConflictingActions(apiDescriptions => apiDescriptions.First());
});

builder.Services.AddScoped<IStudentService, StudentService>();
builder.Services.AddScoped<IStaffService, StaffService>();
builder.Services.AddScoped<IHodService, HodService>();
builder.Services.AddScoped<IOdApplyService, OdApplyService>();
builder.Services.AddScoped<IJwtTokenService, JwtTokenService>();
builder.Services.AddScoped<IAdminPasswordService, AdminPasswordService>();
builder.Services.AddScoped<IAdminBootstrapService, AdminBootstrapService>();
builder.Services.AddScoped<OnlineOD.Filters.ActiveAdminFilter>();
builder.Services.AddScoped<EmailService>();
builder.Services.AddSingleton<EmailQueue>();
builder.Services.AddHostedService<EmailBackgroundWorker>();

var jwtSecret = Environment.GetEnvironmentVariable("JwtSettings__SecretKey")
             ?? builder.Configuration["JwtSettings:SecretKey"];

var jwtIssuer = Environment.GetEnvironmentVariable("JwtSettings__Issuer")
             ?? builder.Configuration["JwtSettings:Issuer"]
             ?? "OnlineOD";

var jwtAudience = Environment.GetEnvironmentVariable("JwtSettings__Audience")
               ?? builder.Configuration["JwtSettings:Audience"]
               ?? "OnlineODFrontend";

var keyBytes = !string.IsNullOrWhiteSpace(jwtSecret) && !jwtSecret.Equals("YOUR_JWT_SECRET", StringComparison.OrdinalIgnoreCase)
    ? Encoding.UTF8.GetBytes(jwtSecret.Trim())
    : new byte[32];

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.RequireHttpsMetadata = false;
    options.SaveToken = true;
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidIssuer = jwtIssuer,
        ValidateAudience = true,
        ValidAudience = jwtAudience,
        ValidateLifetime = true,
        ClockSkew = TimeSpan.FromMinutes(1),
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(keyBytes)
    };
});

builder.Services.AddAuthorization();

var app = builder.Build();

// Global Exception Handler: Ensures CORS headers and detailed error JSON on 500 exceptions
app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        context.Response.StatusCode = 500;
        context.Response.ContentType = "application/json";

        var origin = context.Request.Headers["Origin"].ToString();
        if (!string.IsNullOrEmpty(origin))
        {
            context.Response.Headers["Access-Control-Allow-Origin"] = origin;
            context.Response.Headers["Access-Control-Allow-Headers"] = "*";
            context.Response.Headers["Access-Control-Allow-Methods"] = "*";
        }

        var exceptionHandlerPathFeature = context.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerPathFeature>();
        var ex = exceptionHandlerPathFeature?.Error;
        var errorMessage = ex?.Message ?? "An internal server error occurred.";

        await context.Response.WriteAsync(System.Text.Json.JsonSerializer.Serialize(new
        {
            error = "Internal Server Error",
            message = errorMessage,
            path = context.Request.Path.Value
        }));
    });
});

app.UseRouting();
app.UseCors("AllowAll");

// Load any HOD-made calendar overrides from the database into the live
// in-memory working-days set, so edits/removals persist across restarts
// and are honored by server-side OD-date validation immediately.
using (var scope = app.Services.CreateScope())
{
    try
    {
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        try
        {
            if (isPostgreSql)
            {
                db.Database.ExecuteSqlRaw(@"
                    -- Only migrate old PK_WorkingDayOverrides (which was on Date) if Id column does not exist yet
                    DO $$
                    BEGIN
                        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'WorkingDayOverrides' AND column_name = 'Id') THEN
                            ALTER TABLE ""WorkingDayOverrides"" DROP CONSTRAINT IF EXISTS ""PK_WorkingDayOverrides"";
                            ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN ""Id"" serial PRIMARY KEY;
                        END IF;
                    END $$;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""DayType"" text;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""Name"" text;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""Department"" text;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""Course"" text;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""Year"" integer;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""Section"" text;

                    ALTER TABLE ""Students"" ADD COLUMN IF NOT EXISTS ""Category"" text DEFAULT 'UG';
                    ALTER TABLE ""Students"" ALTER COLUMN ""DOB"" DROP NOT NULL;
                    ALTER TABLE ""Staffs"" ADD COLUMN IF NOT EXISTS ""Category"" text DEFAULT 'UG';
                    ALTER TABLE ""Staffs"" ADD COLUMN IF NOT EXISTS ""DigitalSignature"" text;
                    ALTER TABLE ""Hods"" ADD COLUMN IF NOT EXISTS ""Category"" text DEFAULT 'UG';
                    ALTER TABLE ""Hods"" ADD COLUMN IF NOT EXISTS ""DigitalSignature"" text;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""Category"" text DEFAULT 'UG';

                    UPDATE ""Students"" SET ""Category"" = 'UG' WHERE ""Category"" IS NULL OR ""Category"" = '';
                    UPDATE ""Staffs"" SET ""Category"" = 'UG' WHERE ""Category"" IS NULL OR ""Category"" = '';
                    UPDATE ""Hods"" SET ""Category"" = 'UG' WHERE ""Category"" IS NULL OR ""Category"" = '';
                    UPDATE ""OdApplies"" SET ""Category"" = 'UG' WHERE ""Category"" IS NULL OR ""Category"" = '';

                    CREATE TABLE IF NOT EXISTS ""SystemSettings"" (
                        ""Id"" serial PRIMARY KEY,
                        ""Key"" text NOT NULL UNIQUE,
                        ""Value"" text NOT NULL,
                        ""UpdatedAt"" timestamp with time zone NOT NULL DEFAULT NOW()
                    );

                    CREATE TABLE IF NOT EXISTS ""AcademicSemesters"" (
                        ""Id"" serial PRIMARY KEY,
                        ""Category"" text NOT NULL DEFAULT 'UG',
                        ""Year"" integer NOT NULL,
                        ""Semester"" integer NOT NULL,
                        ""StartDate"" text NOT NULL,
                        ""EndDate"" text NOT NULL,
                        ""CreatedAt"" timestamp with time zone NOT NULL DEFAULT NOW()
                    );

                    CREATE TABLE IF NOT EXISTS ""CompetitionTypes"" (
                        ""Id"" serial PRIMARY KEY,
                        ""Name"" varchar(150) NOT NULL,
                        ""CreatedAt"" timestamp with time zone NOT NULL DEFAULT NOW(),
                        ""UpdatedAt"" timestamp with time zone NULL
                    );
                    CREATE INDEX IF NOT EXISTS ""IX_CompetitionTypes_Name"" ON ""CompetitionTypes"" (""Name"");

                    ALTER TABLE ""Events"" ADD COLUMN IF NOT EXISTS ""CompetitionTypeId"" integer NULL REFERENCES ""CompetitionTypes""(""Id"") ON DELETE RESTRICT;
                    ALTER TABLE ""Staffs"" ADD COLUMN IF NOT EXISTS ""StaffRole"" varchar(50) NULL;
                    ALTER TABLE ""Staffs"" ADD COLUMN IF NOT EXISTS ""CompetitionTypeId"" integer NULL REFERENCES ""CompetitionTypes""(""Id"") ON DELETE RESTRICT;

                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""CompetitionTypeId"" integer NULL REFERENCES ""CompetitionTypes""(""Id"") ON DELETE RESTRICT;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""RequiresEventCoordinatorAck"" boolean NOT NULL DEFAULT FALSE;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorStatus"" varchar(30) NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorId"" integer NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorName"" varchar(150) NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorActionDate"" timestamp with time zone NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorRemarks"" varchar(500) NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorRejectedRegisterNumbers"" text NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorMemberRemarks"" text NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""StaffOverrideUsed"" boolean NOT NULL DEFAULT FALSE;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""StaffOverrideById"" integer NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""StaffOverrideByName"" varchar(150) NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""StaffOverrideDate"" timestamp with time zone NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""StaffOverrideReason"" varchar(500) NULL;
                    ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""HodEmailSent"" boolean NOT NULL DEFAULT FALSE;
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_CompetitionTypeId"" ON ""OdApplies"" (""CompetitionTypeId"");
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_EventCoordinatorStatus"" ON ""OdApplies"" (""EventCoordinatorStatus"");
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedByRole"" varchar(20) NULL;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedById"" integer NULL;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedByName"" varchar(150) NULL;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedByRole"" varchar(20) NULL;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedById"" integer NULL;
                    ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedByName"" varchar(150) NULL;
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_StudentId"" ON ""OdApplies"" (""StudentId"");
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_AppliedDate"" ON ""OdApplies"" (""AppliedDate"");
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_EventCoordinatorId"" ON ""OdApplies"" (""EventCoordinatorId"");
                    CREATE INDEX IF NOT EXISTS ""IX_OdApplies_Dept_Fac_Hod"" ON ""OdApplies"" (""department"", ""FacultyStatus"", ""HodStatus"");
                    CREATE INDEX IF NOT EXISTS ""IX_OdCertificates_OdId"" ON ""OdCertificates"" (""OdId"");
                    CREATE INDEX IF NOT EXISTS ""IX_Students_Dept_Year_Sec"" ON ""Students"" (""Department"", ""Year"", ""Section"");
                    CREATE INDEX IF NOT EXISTS ""IX_Students_Year"" ON ""Students"" (""Year"");
                    CREATE INDEX IF NOT EXISTS ""IX_WorkingDayOverrides_CreatedById"" ON ""WorkingDayOverrides"" (""CreatedById"");
                    CREATE INDEX IF NOT EXISTS ""IX_WorkingDayOverrides_Year"" ON ""WorkingDayOverrides"" (""Year"");

                    CREATE TABLE IF NOT EXISTS ""FormTemplates"" (
                        ""Id"" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                        ""TemplateName"" character varying(150) NOT NULL,
                        ""CollegeName"" character varying(250) NOT NULL,
                        ""CollegeAddress"" character varying(600) NOT NULL DEFAULT '',
                        ""IsDefault"" boolean NOT NULL DEFAULT FALSE,
                        ""IsActive"" boolean NOT NULL DEFAULT FALSE,
                        ""CreatedAt"" timestamp with time zone NOT NULL DEFAULT NOW(),
                        ""UpdatedAt"" timestamp with time zone NULL
                    );
                    CREATE UNIQUE INDEX IF NOT EXISTS ""IX_FormTemplates_SingleActive""
                        ON ""FormTemplates"" (""IsActive"") WHERE ""IsActive"" = TRUE;
                    CREATE TABLE IF NOT EXISTS ""FormTemplateLogos"" (
                        ""Id"" integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                        ""FormTemplateId"" integer NOT NULL REFERENCES ""FormTemplates""(""Id"") ON DELETE CASCADE,
                        ""Side"" character varying(10) NOT NULL,
                        ""DisplayOrder"" integer NOT NULL DEFAULT 0,
                        ""FileName"" character varying(255) NOT NULL DEFAULT '',
                        ""ContentType"" character varying(100) NOT NULL DEFAULT '',
                        ""ImageData"" text NOT NULL,
                        ""CreatedAt"" timestamp with time zone NOT NULL DEFAULT NOW()
                    );
                    CREATE INDEX IF NOT EXISTS ""IX_FormTemplateLogos_FormTemplateId_Side_DisplayOrder""
                        ON ""FormTemplateLogos"" (""FormTemplateId"", ""Side"", ""DisplayOrder"");
                ");
            }
            else
            {
                db.Database.ExecuteSqlRaw(@"
                    IF COL_LENGTH('WorkingDayOverrides', 'Id') IS NULL
                    BEGIN
                        IF EXISTS (SELECT * FROM sys.key_constraints WHERE name = 'PK_WorkingDayOverrides')
                        BEGIN
                            ALTER TABLE [WorkingDayOverrides] DROP CONSTRAINT [PK_WorkingDayOverrides];
                        END
                        ALTER TABLE [WorkingDayOverrides] ADD [Id] int IDENTITY(1,1) NOT NULL;
                        ALTER TABLE [WorkingDayOverrides] ADD CONSTRAINT [PK_WorkingDayOverrides] PRIMARY KEY ([Id]);
                    END
                    IF COL_LENGTH('WorkingDayOverrides', 'DayType') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [DayType] nvarchar(max) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'Name') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [Name] nvarchar(max) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'Department') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [Department] nvarchar(max) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'Course') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [Course] nvarchar(max) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'Year') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [Year] int NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'Section') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [Section] nvarchar(max) NULL;

                    IF COL_LENGTH('Students', 'Category') IS NULL
                    BEGIN
                        ALTER TABLE [Students] ADD [Category] nvarchar(50) NOT NULL CONSTRAINT DF_Students_Category DEFAULT 'UG';
                    END
                    IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('Students') AND name = 'DOB' AND is_nullable = 0)
                    BEGIN
                        ALTER TABLE [Students] ALTER COLUMN [DOB] datetime2 NULL;
                    END
                    IF COL_LENGTH('Staffs', 'Category') IS NULL
                    BEGIN
                        ALTER TABLE [Staffs] ADD [Category] nvarchar(50) NOT NULL CONSTRAINT DF_Staffs_Category DEFAULT 'UG';
                    END
                    IF COL_LENGTH('Staffs', 'DigitalSignature') IS NULL
                    BEGIN
                        ALTER TABLE [Staffs] ADD [DigitalSignature] nvarchar(max) NULL;
                    END
                    IF COL_LENGTH('Hods', 'Category') IS NULL
                    BEGIN
                        ALTER TABLE [Hods] ADD [Category] nvarchar(50) NOT NULL CONSTRAINT DF_Hods_Category DEFAULT 'UG';
                    END
                    IF COL_LENGTH('Hods', 'DigitalSignature') IS NULL
                    BEGIN
                        ALTER TABLE [Hods] ADD [DigitalSignature] nvarchar(max) NULL;
                    END
                    IF COL_LENGTH('OdApplies', 'Category') IS NULL
                    BEGIN
                        ALTER TABLE [OdApplies] ADD [Category] nvarchar(50) NOT NULL CONSTRAINT DF_OdApplies_Category DEFAULT 'UG';
                    END

                    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'SystemSettings')
                    BEGIN
                        CREATE TABLE [SystemSettings] (
                            [Id] int IDENTITY(1,1) PRIMARY KEY,
                            [Key] nvarchar(255) NOT NULL UNIQUE,
                            [Value] nvarchar(max) NOT NULL,
                            [UpdatedAt] datetime2 NOT NULL DEFAULT GETUTCDATE()
                        );
                    END

                    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'AcademicSemesters')
                    BEGIN
                        CREATE TABLE [AcademicSemesters] (
                            [Id] int IDENTITY(1,1) PRIMARY KEY,
                            [Category] nvarchar(50) NOT NULL DEFAULT 'UG',
                            [Year] int NOT NULL,
                            [Semester] int NOT NULL,
                            [StartDate] nvarchar(50) NOT NULL,
                            [EndDate] nvarchar(50) NOT NULL,
                            [CreatedAt] datetime2 NOT NULL DEFAULT GETUTCDATE()
                        );
                    END

                    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'CompetitionTypes')
                    BEGIN
                        CREATE TABLE [CompetitionTypes] (
                            [Id] int IDENTITY(1,1) PRIMARY KEY,
                            [Name] nvarchar(150) NOT NULL,
                            [CreatedAt] datetime2 NOT NULL DEFAULT GETUTCDATE(),
                            [UpdatedAt] datetime2 NULL
                        );
                        CREATE INDEX [IX_CompetitionTypes_Name] ON [CompetitionTypes] ([Name]);
                    END

                    IF COL_LENGTH('Events', 'CompetitionTypeId') IS NULL
                    BEGIN
                        ALTER TABLE [Events] ADD [CompetitionTypeId] int NULL;
                        ALTER TABLE [Events] ADD CONSTRAINT [FK_Events_CompetitionTypes_CompetitionTypeId]
                            FOREIGN KEY ([CompetitionTypeId]) REFERENCES [CompetitionTypes]([Id]);
                    END

                    IF COL_LENGTH('Staffs', 'StaffRole') IS NULL
                    BEGIN
                        ALTER TABLE [Staffs] ADD [StaffRole] nvarchar(50) NULL;
                    END

                    IF COL_LENGTH('Staffs', 'CompetitionTypeId') IS NULL
                    BEGIN
                        ALTER TABLE [Staffs] ADD [CompetitionTypeId] int NULL;
                        ALTER TABLE [Staffs] ADD CONSTRAINT [FK_Staffs_CompetitionTypes_CompetitionTypeId]
                            FOREIGN KEY ([CompetitionTypeId]) REFERENCES [CompetitionTypes]([Id]);
                    END

                    IF COL_LENGTH('OdApplies', 'CompetitionTypeId') IS NULL
                    BEGIN
                        ALTER TABLE [OdApplies] ADD [CompetitionTypeId] int NULL;
                        ALTER TABLE [OdApplies] ADD CONSTRAINT [FK_OdApplies_CompetitionTypes_CompetitionTypeId]
                            FOREIGN KEY ([CompetitionTypeId]) REFERENCES [CompetitionTypes]([Id]);
                        CREATE INDEX [IX_OdApplies_CompetitionTypeId] ON [OdApplies] ([CompetitionTypeId]);
                    END
                    IF COL_LENGTH('OdApplies', 'RequiresEventCoordinatorAck') IS NULL
                        ALTER TABLE [OdApplies] ADD [RequiresEventCoordinatorAck] bit NOT NULL CONSTRAINT DF_OdApplies_RequiresEventCoordinatorAck DEFAULT 0;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorStatus') IS NULL
                    BEGIN
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorStatus] nvarchar(30) NULL;
                        CREATE INDEX [IX_OdApplies_EventCoordinatorStatus] ON [OdApplies] ([EventCoordinatorStatus]);
                    END
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorId') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorId] int NULL;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorName') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorName] nvarchar(150) NULL;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorActionDate') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorActionDate] datetime2 NULL;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorRemarks') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorRemarks] nvarchar(500) NULL;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorRejectedRegisterNumbers') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorRejectedRegisterNumbers] nvarchar(max) NULL;
                    IF COL_LENGTH('OdApplies', 'EventCoordinatorMemberRemarks') IS NULL
                        ALTER TABLE [OdApplies] ADD [EventCoordinatorMemberRemarks] nvarchar(max) NULL;
                    IF COL_LENGTH('OdApplies', 'StaffOverrideUsed') IS NULL
                        ALTER TABLE [OdApplies] ADD [StaffOverrideUsed] bit NOT NULL CONSTRAINT DF_OdApplies_StaffOverrideUsed DEFAULT 0;
                    IF COL_LENGTH('OdApplies', 'StaffOverrideById') IS NULL
                        ALTER TABLE [OdApplies] ADD [StaffOverrideById] int NULL;
                    IF COL_LENGTH('OdApplies', 'StaffOverrideByName') IS NULL
                        ALTER TABLE [OdApplies] ADD [StaffOverrideByName] nvarchar(150) NULL;
                    IF COL_LENGTH('OdApplies', 'StaffOverrideDate') IS NULL
                        ALTER TABLE [OdApplies] ADD [StaffOverrideDate] datetime2 NULL;
                    IF COL_LENGTH('OdApplies', 'StaffOverrideReason') IS NULL
                        ALTER TABLE [OdApplies] ADD [StaffOverrideReason] nvarchar(500) NULL;
                    IF COL_LENGTH('OdApplies', 'HodEmailSent') IS NULL
                        ALTER TABLE [OdApplies] ADD [HodEmailSent] bit NOT NULL CONSTRAINT DF_OdApplies_HodEmailSent DEFAULT 0;

                    IF COL_LENGTH('WorkingDayOverrides', 'CreatedByRole') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [CreatedByRole] nvarchar(20) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'CreatedById') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [CreatedById] int NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'CreatedByName') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [CreatedByName] nvarchar(150) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'UpdatedByRole') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [UpdatedByRole] nvarchar(20) NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'UpdatedById') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [UpdatedById] int NULL;
                    IF COL_LENGTH('WorkingDayOverrides', 'UpdatedByName') IS NULL
                        ALTER TABLE [WorkingDayOverrides] ADD [UpdatedByName] nvarchar(150) NULL;

                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OdApplies_StudentId' AND object_id = OBJECT_ID('OdApplies'))
                        CREATE INDEX [IX_OdApplies_StudentId] ON [OdApplies] ([StudentId]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OdApplies_AppliedDate' AND object_id = OBJECT_ID('OdApplies'))
                        CREATE INDEX [IX_OdApplies_AppliedDate] ON [OdApplies] ([AppliedDate]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OdApplies_EventCoordinatorId' AND object_id = OBJECT_ID('OdApplies'))
                        CREATE INDEX [IX_OdApplies_EventCoordinatorId] ON [OdApplies] ([EventCoordinatorId]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OdCertificates_OdId' AND object_id = OBJECT_ID('OdCertificates'))
                        CREATE INDEX [IX_OdCertificates_OdId] ON [OdCertificates] ([OdId]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Students_Year' AND object_id = OBJECT_ID('Students'))
                        CREATE INDEX [IX_Students_Year] ON [Students] ([Year]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_WorkingDayOverrides_CreatedById' AND object_id = OBJECT_ID('WorkingDayOverrides'))
                        CREATE INDEX [IX_WorkingDayOverrides_CreatedById] ON [WorkingDayOverrides] ([CreatedById]);
                    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_WorkingDayOverrides_Year' AND object_id = OBJECT_ID('WorkingDayOverrides'))
                        CREATE INDEX [IX_WorkingDayOverrides_Year] ON [WorkingDayOverrides] ([Year]);

                    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'FormTemplates')
                    BEGIN
                        CREATE TABLE [FormTemplates] (
                            [Id] int IDENTITY(1,1) PRIMARY KEY,
                            [TemplateName] nvarchar(150) NOT NULL,
                            [CollegeName] nvarchar(250) NOT NULL,
                            [CollegeAddress] nvarchar(600) NOT NULL DEFAULT '',
                            [IsDefault] bit NOT NULL DEFAULT 0,
                            [IsActive] bit NOT NULL DEFAULT 0,
                            [CreatedAt] datetime2 NOT NULL DEFAULT GETUTCDATE(),
                            [UpdatedAt] datetime2 NULL
                        );
                        CREATE UNIQUE INDEX [IX_FormTemplates_SingleActive]
                            ON [FormTemplates] ([IsActive]) WHERE [IsActive] = 1;
                    END
                    IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'FormTemplateLogos')
                    BEGIN
                        CREATE TABLE [FormTemplateLogos] (
                            [Id] int IDENTITY(1,1) PRIMARY KEY,
                            [FormTemplateId] int NOT NULL,
                            [Side] nvarchar(10) NOT NULL,
                            [DisplayOrder] int NOT NULL DEFAULT 0,
                            [FileName] nvarchar(255) NOT NULL DEFAULT '',
                            [ContentType] nvarchar(100) NOT NULL DEFAULT '',
                            [ImageData] nvarchar(max) NOT NULL,
                            [CreatedAt] datetime2 NOT NULL DEFAULT GETUTCDATE(),
                            CONSTRAINT [FK_FormTemplateLogos_FormTemplates_FormTemplateId]
                                FOREIGN KEY ([FormTemplateId]) REFERENCES [FormTemplates]([Id]) ON DELETE CASCADE
                        );
                        CREATE INDEX [IX_FormTemplateLogos_FormTemplateId_Side_DisplayOrder]
                            ON [FormTemplateLogos] ([FormTemplateId], [Side], [DisplayOrder]);
                    END
                ");
            }
        }
        catch (Exception colEx)
        {
            Console.WriteLine($"[Startup] Schema check: {colEx.Message}");
        }

        // Seed built-in Default Form Template if none exists yet, and ensure one template is active
        try
        {
            if (!db.FormTemplates.Any())
            {
                db.FormTemplates.Add(new OnlineOD.Models.FormTemplate
                {
                    TemplateName = "Default Template",
                    CollegeName = "Nandha Arts and Science College (Autonomous)",
                    CollegeAddress = "(Affiliated to Bharathiar University, Coimbatore)\nRecognized under section 2(f) and 12(B) of the UGC Act 1956,\nApproved by AICTE, New Delhi & Re-Accredited by NAAC with 'B+' Grade",
                    IsDefault = true,
                    IsActive = true,
                    CreatedAt = DateTime.UtcNow
                });
                db.SaveChanges();
            }
            else if (!db.FormTemplates.Any(t => t.IsActive))
            {
                var def = db.FormTemplates.FirstOrDefault(t => t.IsDefault) ?? db.FormTemplates.First();
                def.IsActive = true;
                def.UpdatedAt = DateTime.UtcNow;
                db.SaveChanges();
            }
        }
        catch (Exception tplEx)
        {
            Console.WriteLine($"[Startup] FormTemplate seed check: {tplEx.Message}");
        }

        var overrides = db.WorkingDayOverrides.AsNoTracking().ToList();
        WorkingDaysCalendar.LoadOverrides(overrides);

        try
        {
            var bootstrapper = scope.ServiceProvider.GetRequiredService<IAdminBootstrapService>();
            await bootstrapper.BootstrapAsync();
        }
        catch (Exception bootstrapEx)
        {
            Console.WriteLine($"[Startup] Admin bootstrap check: {bootstrapEx.Message}");
        }
    }
    catch (Exception ex)
    {
        Console.WriteLine($"[Startup] Could not load working-day overrides — {ex.Message}");
    }
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseStaticFiles();          // ← needed for /uploads/ certificate files

var frontendPath = Path.Combine(app.Environment.ContentRootPath, "..", "..", "Frontend files", "Frontend files OD");
if (Directory.Exists(frontendPath))
{
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(Path.GetFullPath(frontendPath)),
        RequestPath = ""
    });
}

app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.Run();

// Helper to convert URI format (postgres://user:pass@host/db) to standard ADO.NET connection string
static string ConvertPostgreSqlUriToConnectionString(string connStr)
{
    if (string.IsNullOrWhiteSpace(connStr)) return connStr;
    connStr = connStr.Trim().Trim('\"', '\'');

    if (connStr.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) ||
        connStr.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
    {
        try
        {
            var uri = new Uri(connStr);
            var userInfo = uri.UserInfo.Split(':', 2);
            var username = userInfo.Length > 0 ? Uri.UnescapeDataString(userInfo[0]) : "";
            var password = userInfo.Length > 1 ? Uri.UnescapeDataString(userInfo[1]) : "";
            var host = uri.Host;
            var port = uri.Port > 0 ? uri.Port : 5432;
            var database = uri.AbsolutePath.TrimStart('/');

            var builder = new NpgsqlConnectionStringBuilder
            {
                Host = host,
                Port = port,
                Database = database,
                Username = username,
                Password = password,
                SslMode = SslMode.Require
            };

            return builder.ConnectionString;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[Startup] Warning: could not parse PostgreSQL URI — {ex.Message}");
            return connStr;
        }
    }

    return connStr;
}
