using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineOD.Migrations.PostgreSql
{
    /// <inheritdoc />
    public partial class AddCalendarOwnershipAndPerfIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedById"" integer NULL;
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedByName"" character varying(150) NULL;
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""CreatedByRole"" character varying(20) NULL;
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedById"" integer NULL;
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedByName"" character varying(150) NULL;
                ALTER TABLE ""WorkingDayOverrides"" ADD COLUMN IF NOT EXISTS ""UpdatedByRole"" character varying(20) NULL;

                CREATE INDEX IF NOT EXISTS ""IX_WorkingDayOverrides_CreatedById"" ON ""WorkingDayOverrides"" (""CreatedById"");
                CREATE INDEX IF NOT EXISTS ""IX_WorkingDayOverrides_Year"" ON ""WorkingDayOverrides"" (""Year"");
                CREATE INDEX IF NOT EXISTS ""IX_Students_Year"" ON ""Students"" (""Year"");
                CREATE INDEX IF NOT EXISTS ""IX_OdCertificates_OdId"" ON ""OdCertificates"" (""OdId"");
                CREATE INDEX IF NOT EXISTS ""IX_OdApplies_AppliedDate"" ON ""OdApplies"" (""AppliedDate"");
                CREATE INDEX IF NOT EXISTS ""IX_OdApplies_EventCoordinatorId"" ON ""OdApplies"" (""EventCoordinatorId"");
                CREATE INDEX IF NOT EXISTS ""IX_OdApplies_StudentId"" ON ""OdApplies"" (""StudentId"");
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                DROP INDEX IF EXISTS ""IX_WorkingDayOverrides_CreatedById"";
                DROP INDEX IF EXISTS ""IX_WorkingDayOverrides_Year"";
                DROP INDEX IF EXISTS ""IX_Students_Year"";
                DROP INDEX IF EXISTS ""IX_OdCertificates_OdId"";
                DROP INDEX IF EXISTS ""IX_OdApplies_AppliedDate"";
                DROP INDEX IF EXISTS ""IX_OdApplies_EventCoordinatorId"";
                DROP INDEX IF EXISTS ""IX_OdApplies_StudentId"";

                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""CreatedById"";
                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""CreatedByName"";
                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""CreatedByRole"";
                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""UpdatedById"";
                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""UpdatedByName"";
                ALTER TABLE ""WorkingDayOverrides"" DROP COLUMN IF EXISTS ""UpdatedByRole"";
            ");
        }
    }
}
