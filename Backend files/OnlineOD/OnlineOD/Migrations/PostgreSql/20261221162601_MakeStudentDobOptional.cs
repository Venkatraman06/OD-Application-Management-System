using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineOD.Migrations.PostgreSql
{
    /// <inheritdoc />
    public partial class MakeStudentDobOptional : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                ALTER TABLE ""Students"" ALTER COLUMN ""DOB"" DROP NOT NULL;
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                UPDATE ""Students"" SET ""DOB"" = COALESCE(""DOB"", TIMESTAMPTZ '1900-01-01 00:00:00+00');
                ALTER TABLE ""Students"" ALTER COLUMN ""DOB"" SET NOT NULL;
            ");
        }
    }
}
