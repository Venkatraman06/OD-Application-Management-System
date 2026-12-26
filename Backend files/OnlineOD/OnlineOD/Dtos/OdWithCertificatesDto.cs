using OnlineOD.Models;

namespace OnlineOD.Dtos
{
    // Mirrors OdApply's fields exactly (so existing frontend code that reads
    // od.studentName, od.fromDate, etc. keeps working unchanged), plus a new
    // "certificates" array — one entry per group member who has uploaded,
    // instead of the old single shared CertificatePhotoUrl field.
    public class OdWithCertificatesDto
    {
        public int OdId { get; set; }
        public int StudentId { get; set; }
        public string? StudentName { get; set; }
        public string? registerNumber { get; set; }
        public string? AppliedByName { get; set; }
        public string? AppliedByRegisterNumber { get; set; }
        public string? department { get; set; }
        public string? Section { get; set; }
        public string? FromDate { get; set; }
        public string? ToDate { get; set; }
        public string? StartTime { get; set; }
        public string? EndTime { get; set; }
        public int NumberOfDays { get; set; }
        public string? Event { get; set; }
        public string? CompetitionType { get; set; }
        public int? CompetitionTypeId { get; set; }
        public string? Reason { get; set; }
        public string? CollegeIndustry { get; set; }
        public int? Year { get; set; }
        public string? Category { get; set; }
        public DateTime AppliedDate { get; set; }
        public string FacultyStatus { get; set; } = "Pending";
        public string HodStatus { get; set; } = "Pending";

        public bool RequiresEventCoordinatorAck { get; set; }
        public string? EventCoordinatorStatus { get; set; }
        public int? EventCoordinatorId { get; set; }
        public string? EventCoordinatorName { get; set; }
        public DateTime? EventCoordinatorActionDate { get; set; }
        public string? EventCoordinatorRemarks { get; set; }
        public string? EventCoordinatorRejectedRegisterNumbers { get; set; }
        public string? EventCoordinatorMemberRemarks { get; set; }
        public bool StaffOverrideUsed { get; set; }
        public int? StaffOverrideById { get; set; }
        public string? StaffOverrideByName { get; set; }
        public DateTime? StaffOverrideDate { get; set; }
        public string? StaffOverrideReason { get; set; }

        public bool IsGroupOd { get; set; }
        public string? GroupName { get; set; }
        public string? RegisterNumbers { get; set; }
        public string? FacultyRejectedRegisterNumbers { get; set; }
        public string? FacultyApprovedRegisterNumbers { get; set; }
        public string? HodApprovedRegisterNumbers { get; set; }

        // Old single-certificate fields — kept for backward compatibility with
        // any certificates uploaded before this change. New uploads go through
        // the Certificates list below instead.
        public string? WinningStatus { get; set; }
        public string? CertificatePhotoUrl { get; set; }
        public bool CertificateVerified { get; set; }

        // True while today falls within FromDate/ToDate — lets the frontend
        // split the pending list into "Ongoing OD" (already started, awaiting
        // no further action window) vs "No Action OD" (not started yet, still
        // needs a decision) without duplicating the date-range check itself.
        public bool IsOngoing { get; set; }

        // Feature 4 — Staff/HOD Date & Time Edit Tracking
        public bool IsDateEdited { get; set; }
        public string? DateEditedBy { get; set; }
        public string? OriginalFromDate { get; set; }
        public string? OriginalToDate { get; set; }
        public string? OriginalStartTime { get; set; }
        public string? OriginalEndTime { get; set; }

        public List<OdCertificate> Certificates { get; set; } = new();
        public List<MissingCertificateDto> MissingPreviousCertificates { get; set; } = new();
        public List<GroupMemberSummaryDto> GroupMembers { get; set; } = new();
        public List<GroupMemberSummaryDto> ApprovedGroupMembers { get; set; } = new();
    }

    public class GroupMemberSummaryDto
    {
        public int? StudentId { get; set; }
        public string RegisterNumber { get; set; } = string.Empty;
        public string? Name { get; set; }
        public string? Department { get; set; }
        public string? Section { get; set; }
        public int? Year { get; set; }
        public string? Category { get; set; }
        public string FacultyStatus { get; set; } = "Pending";
    }
}