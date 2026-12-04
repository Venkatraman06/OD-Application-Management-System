using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineOD.Migrations.PostgreSql
{
    /// <inheritdoc />
    public partial class AddEventCoordinatorAckToOdApply : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CompetitionTypeId",
                table: "OdApplies",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "EventCoordinatorActionDate",
                table: "OdApplies",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "EventCoordinatorId",
                table: "OdApplies",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EventCoordinatorName",
                table: "OdApplies",
                type: "character varying(150)",
                maxLength: 150,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EventCoordinatorRemarks",
                table: "OdApplies",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "EventCoordinatorStatus",
                table: "OdApplies",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "HodEmailSent",
                table: "OdApplies",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "RequiresEventCoordinatorAck",
                table: "OdApplies",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int>(
                name: "StaffOverrideById",
                table: "OdApplies",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "StaffOverrideByName",
                table: "OdApplies",
                type: "character varying(150)",
                maxLength: 150,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "StaffOverrideDate",
                table: "OdApplies",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "StaffOverrideReason",
                table: "OdApplies",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "StaffOverrideUsed",
                table: "OdApplies",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_OdApplies_CompetitionTypeId",
                table: "OdApplies",
                column: "CompetitionTypeId");

            migrationBuilder.CreateIndex(
                name: "IX_OdApplies_EventCoordinatorStatus",
                table: "OdApplies",
                column: "EventCoordinatorStatus");

            migrationBuilder.AddForeignKey(
                name: "FK_OdApplies_CompetitionTypes_CompetitionTypeId",
                table: "OdApplies",
                column: "CompetitionTypeId",
                principalTable: "CompetitionTypes",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_OdApplies_CompetitionTypes_CompetitionTypeId",
                table: "OdApplies");

            migrationBuilder.DropIndex(
                name: "IX_OdApplies_CompetitionTypeId",
                table: "OdApplies");

            migrationBuilder.DropIndex(
                name: "IX_OdApplies_EventCoordinatorStatus",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "CompetitionTypeId",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "EventCoordinatorActionDate",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "EventCoordinatorId",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "EventCoordinatorName",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "EventCoordinatorRemarks",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "EventCoordinatorStatus",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "HodEmailSent",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "RequiresEventCoordinatorAck",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "StaffOverrideById",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "StaffOverrideByName",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "StaffOverrideDate",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "StaffOverrideReason",
                table: "OdApplies");

            migrationBuilder.DropColumn(
                name: "StaffOverrideUsed",
                table: "OdApplies");
        }
    }
}
