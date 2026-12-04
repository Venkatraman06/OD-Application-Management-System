using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace OnlineOD.Models
{
    public class Staff
    {
        [Key]
        public int StaffId { get; set; }
        public string Name { get; set; }
        public string RollNumber { get; set; }
        public string Department { get; set; }

        // The class section this staff member teaches (e.g. "A", "B"). OD
        // requests are routed only to the staff whose Department + Section
        // match the applying student's own Department + Section.
        public string? Section { get; set; }

        public int? Year { get; set; }

        // Staff responsibility type ("Class Coordinator" or "Event Coordinator").
        // Separate from authentication role ("Staff").
        [MaxLength(50)]
        public string? StaffRole { get; set; }

        public int? CompetitionTypeId { get; set; }

        [ForeignKey(nameof(CompetitionTypeId))]
        public CompetitionType? CompetitionType { get; set; }

        public string Password { get; set; }

        public string Email { get; set; }

        public string Category { get; set; } = "UG";

        public bool IsActive { get; set; } = true;

        // Relative URL of the uploaded digital signature image (e.g. /uploads/signatures/staff_1_abc.png).
        // Null when no signature has been uploaded yet.
        public string? DigitalSignature { get; set; }
    }
}