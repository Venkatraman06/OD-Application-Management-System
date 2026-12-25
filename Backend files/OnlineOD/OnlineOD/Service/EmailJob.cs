namespace OnlineOD.Service
{
    public class EmailJob
    {
        public string Type { get; set; } = string.Empty; // "Submission", "Approval", "EventCoordinatorAck", "ContactAdmin"
        public string ToEmail { get; set; } = string.Empty;
        public string StaffName { get; set; } = string.Empty;
        public string StudentName { get; set; } = string.Empty;
        public string RegisterNumber { get; set; } = string.Empty;
        public string EventName { get; set; } = string.Empty;
        public string Department { get; set; } = string.Empty;
        public string FromDate { get; set; } = string.Empty;
        public string ToDate { get; set; } = string.Empty;
        public int OdId { get; set; }
        public int StaffId { get; set; }
        public bool IsGroup { get; set; }
        public string GroupName { get; set; } = string.Empty;
        public string RegisterNumbers { get; set; } = string.Empty;
        public string CollegeIndustry { get; set; } = string.Empty;
        public string? StartTime { get; set; }
        public string? EndTime { get; set; }
        public string HodName { get; set; } = string.Empty;
        public string Role { get; set; } = string.Empty;
        public string Dob { get; set; } = string.Empty;
        public string Password { get; set; } = string.Empty;
        public string Message { get; set; } = string.Empty;
        public string? CompetitionType { get; set; }
        public string? YearSection { get; set; }
        public bool IsEventCoordinatorRecipient { get; set; } = false;
        public string? EventCoordinatorName { get; set; }
        public string? EventCoordinatorStatus { get; set; }
        public string? EventCoordinatorActionDate { get; set; }
        public string? EventCoordinatorRemarks { get; set; }
        public string? MemberName { get; set; }
        public string? MemberRegisterNumber { get; set; }
        public string? OriginalFromDate { get; set; }
        public string? OriginalToDate { get; set; }
        public string? OriginalStartTime { get; set; }
        public string? OriginalEndTime { get; set; }
        public bool IsDateEdited { get; set; } = false;
        public bool StaffOverrideUsed { get; set; } = false;
        public string? StaffOverrideByName { get; set; }
        public string? StaffOverrideReason { get; set; }
        public int RetryCount { get; set; } = 0;
    }
}
