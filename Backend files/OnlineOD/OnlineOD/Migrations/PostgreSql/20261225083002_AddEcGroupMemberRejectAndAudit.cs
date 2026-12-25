using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineOD.Migrations.PostgreSql
{
    /// <inheritdoc />
    public partial class AddEcGroupMemberRejectAndAudit : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorMemberRemarks"" text NULL;
                ALTER TABLE ""OdApplies"" ADD COLUMN IF NOT EXISTS ""EventCoordinatorRejectedRegisterNumbers"" text NULL;
            ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"
                ALTER TABLE ""OdApplies"" DROP COLUMN IF EXISTS ""EventCoordinatorMemberRemarks"";
                ALTER TABLE ""OdApplies"" DROP COLUMN IF EXISTS ""EventCoordinatorRejectedRegisterNumbers"";
            ");
        }
    }
}
