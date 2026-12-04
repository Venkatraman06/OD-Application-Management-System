using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace OnlineOD.Migrations.PostgreSql
{
    /// <inheritdoc />
    public partial class AddCompetitionTypesAndStaffRole : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CompetitionTypeId",
                table: "Staffs",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "StaffRole",
                table: "Staffs",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CompetitionTypeId",
                table: "Events",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "CompetitionTypes",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Name = table.Column<string>(type: "character varying(150)", maxLength: 150, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CompetitionTypes", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Staffs_CompetitionTypeId",
                table: "Staffs",
                column: "CompetitionTypeId");

            migrationBuilder.CreateIndex(
                name: "IX_Events_CompetitionTypeId",
                table: "Events",
                column: "CompetitionTypeId");

            migrationBuilder.CreateIndex(
                name: "IX_CompetitionTypes_Name",
                table: "CompetitionTypes",
                column: "Name");

            migrationBuilder.AddForeignKey(
                name: "FK_Events_CompetitionTypes_CompetitionTypeId",
                table: "Events",
                column: "CompetitionTypeId",
                principalTable: "CompetitionTypes",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Staffs_CompetitionTypes_CompetitionTypeId",
                table: "Staffs",
                column: "CompetitionTypeId",
                principalTable: "CompetitionTypes",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Events_CompetitionTypes_CompetitionTypeId",
                table: "Events");

            migrationBuilder.DropForeignKey(
                name: "FK_Staffs_CompetitionTypes_CompetitionTypeId",
                table: "Staffs");

            migrationBuilder.DropTable(
                name: "CompetitionTypes");

            migrationBuilder.DropIndex(
                name: "IX_Staffs_CompetitionTypeId",
                table: "Staffs");

            migrationBuilder.DropIndex(
                name: "IX_Events_CompetitionTypeId",
                table: "Events");

            migrationBuilder.DropColumn(
                name: "CompetitionTypeId",
                table: "Staffs");

            migrationBuilder.DropColumn(
                name: "StaffRole",
                table: "Staffs");

            migrationBuilder.DropColumn(
                name: "CompetitionTypeId",
                table: "Events");
        }
    }
}
