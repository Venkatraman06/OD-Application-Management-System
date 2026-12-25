using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace OnlineOD.Models
{
    public class OdApply
    {
        [Key]
        public int OdId { get; set; }
        public int StudentId { get; set; }
        public string? StudentName { get; set; }
        public string? registerNumber { get; set; }
        public string? department { get; set; }

        // Class section this OD request belongs to (copied from the applying
        // student at submit time) — used to route the request to only the
        // staff assigned to this Department + Section.
        public string? Section { get; set; }

        // Category (e.g. "UG", "PG") — used to scope OD requests and calendar
        public string? Category { get; set; } = "UG";

        public string? FromDate { get; set; }
        public string? ToDate { get; set; }
        public string? StartTime { get; set; }
        public string? EndTime { get; set; }
        public int NumberOfDays { get; set; }
        public string? Event { get; set; }

        // Which competition the student is participating in (e.g. Hackathon, Cultural, Sports)
        public string? CompetitionType { get; set; }
        public int? CompetitionTypeId { get; set; }

        [ForeignKey(nameof(CompetitionTypeId))]
        public CompetitionType? CompetitionTypeNavigation { get; set; }

        public string? Reason { get; set; }
        public string? CollegeIndustry { get; set; }
        public DateTime AppliedDate { get; set; } = DateTime.Now;
        public string FacultyStatus { get; set; } = "Pending";
        public string HodStatus { get; set; } = "Pending";

        // Event Coordinator Acknowledgement & Class Staff Override Tracking
        public bool RequiresEventCoordinatorAck { get; set; } = false;

        [MaxLength(30)]
        public string? EventCoordinatorStatus { get; set; } // null for normal ODs; "Pending" | "Approved" | "Rejected" | "Not Assigned"

        public int? EventCoordinatorId { get; set; }

        [MaxLength(150)]
        public string? EventCoordinatorName { get; set; }

        public DateTime? EventCoordinatorActionDate { get; set; }

        [MaxLength(500)]
        public string? EventCoordinatorRemarks { get; set; }

        public string? EventCoordinatorRejectedRegisterNumbers { get; set; }
        public string? EventCoordinatorMemberRemarks { get; set; }

        public bool StaffOverrideUsed { get; set; } = false;
        public int? StaffOverrideById { get; set; }

        [MaxLength(150)]
        public string? StaffOverrideByName { get; set; }

        public DateTime? StaffOverrideDate { get; set; }

        [MaxLength(500)]
        public string? StaffOverrideReason { get; set; }

        public bool HodEmailSent { get; set; } = false;

        // Feature 1 — Group OD
        public bool IsGroupOd { get; set; } = false;
        public string? GroupName { get; set; }
        public string? RegisterNumbers { get; set; } // comma-separated list of member register numbers
        public string? FacultyRejectedRegisterNumbers { get; set; } // comma-separated — members faculty rejected
        public string? FacultyApprovedRegisterNumbers { get; set; } // comma-separated — members whose OWN section-staff has approved them (needed when a group spans multiple sections, since each section's staff can only decide on their own members)
        public string? HodApprovedRegisterNumbers { get; set; }     // comma-separated — members HOD overrode back to approved

        // Feature 3 — Winning certificate
        public string? WinningStatus { get; set; }
        public string? CertificatePhotoUrl { get; set; }
        public bool CertificateVerified { get; set; } = false; // staff has verified the uploaded certificate — locks it from further student edits

        // Feature 4 — Staff/HOD Date & Time Edit Tracking
        public bool IsDateEdited { get; set; } = false;
        public string? DateEditedBy { get; set; } // "Staff" or "HOD"
        public string? OriginalFromDate { get; set; }
        public string? OriginalToDate { get; set; }
        public string? OriginalStartTime { get; set; }
        public string? OriginalEndTime { get; set; }
    }
}