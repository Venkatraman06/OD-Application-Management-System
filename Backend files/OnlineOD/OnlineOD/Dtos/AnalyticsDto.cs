namespace OnlineOD.Dtos
{
    public class AnalyticsSummaryDto
    {
        public int TotalEvents { get; set; }
        public int TotalParticipants { get; set; }
        public int TotalCertificates { get; set; }

        // Every OD application filed within scope, regardless of FacultyStatus/HodStatus.
        public int TotalOdApplications { get; set; }
        public int ApprovedOds { get; set; }
        public int RejectedOds { get; set; }
        public int PendingOds { get; set; }
        public int NoActionOds { get; set; }
        public int SoloOdCount { get; set; }
        public int GroupOdCount { get; set; }

        public int ParticipatedCount { get; set; }
        public int FirstPrizeCount { get; set; }
        public int SecondPrizeCount { get; set; }
        public int ThirdPrizeCount { get; set; }
        public int OtherCount { get; set; }

        public List<AnalyticsMonthTrendDto> MonthlyTrend { get; set; } = new();
        public List<AnalyticsSectionYearCountDto> SectionYearCounts { get; set; } = new();
        public List<AnalyticsEventCountDto> EventCounts { get; set; } = new();
        public List<AnalyticsCompanyCountDto> CompanyCounts { get; set; } = new();
        public List<AnalyticsStudentEntryDto> Students { get; set; } = new();

        public List<string> AvailableAcademicYears { get; set; } = new();
        public List<int> AvailableStudyYears { get; set; } = new();
        public List<int> AvailableSemesters { get; set; } = new();
        public List<string> AvailableSections { get; set; } = new();
        public List<string> AvailableCategories { get; set; } = new();
        public List<string> AvailableClasses { get; set; } = new();
        public List<string> AvailableEvents { get; set; } = new();
    }

    public class AnalyticsMonthTrendDto
    {
        public string MonthKey { get; set; } = "";
        public int Count { get; set; }
    }

    public class AnalyticsSectionYearCountDto
    {
        public string Label { get; set; } = "";
        public int Count { get; set; }
    }

    public class AnalyticsEventCountDto
    {
        public string Event { get; set; } = "";
        public int Count { get; set; }
    }

    // Per company/college (OdApply.CollegeIndustry) — how many distinct
    // students went there (OD count) vs how many of those actually
    // submitted a certificate afterwards.
    public class AnalyticsCompanyCountDto
    {
        public string CollegeIndustry { get; set; } = "";
        public int OdCount { get; set; }
        public int CertificateCount { get; set; }
    }

    public class AnalyticsStudentEntryDto
    {
        public string StudentName { get; set; } = "";
        public string RegisterNumber { get; set; } = "";
        public string Section { get; set; } = "";
        public string Event { get; set; } = "";
        public string CollegeIndustry { get; set; } = "";
        public string WinningStatus { get; set; } = "";
        public string FromDate { get; set; } = "";
        public string ToDate { get; set; } = "";
        public bool CertificateVerified { get; set; }
    }

    public class EventCoordinatorAnalyticsSummaryDto : AnalyticsSummaryDto
    {
        public int TotalCompetitionOds { get; set; }
        public int EcPendingCount { get; set; }
        public int EcApprovedCount { get; set; }
        public int EcRejectedCount { get; set; }
        public int StaffOverrideCount { get; set; }
        public int CertificatesUploadedCount { get; set; }
        public int CertificatesVerifiedCount { get; set; }
        public string? CompetitionTypeName { get; set; }
        public List<AnalyticsYearBreakdownDto> YearBreakdown { get; set; } = new();
        public List<AnalyticsSectionBreakdownDto> SectionBreakdown { get; set; } = new();
    }

    public class AnalyticsYearBreakdownDto
    {
        public int Year { get; set; }
        public int OdCount { get; set; }
        public int ApprovedCount { get; set; }
    }

    public class AnalyticsSectionBreakdownDto
    {
        public string Section { get; set; } = string.Empty;
        public int OdCount { get; set; }
        public int ApprovedCount { get; set; }
    }
}