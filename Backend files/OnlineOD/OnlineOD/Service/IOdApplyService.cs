using OnlineOD.Dtos;
using OnlineOD.Models;

namespace OnlineOD.Service
{
    public class StaffApprovalResult
    {
        public OdApply? Od { get; set; }
        public bool RequiresOverride { get; set; }
        public string? EventCoordinatorStatus { get; set; }
        public string? Message { get; set; }
        public bool ShouldEmailHod { get; set; }
    }

    public class EventCoordinatorAckResult
    {
        public bool Success { get; set; }
        public int StatusCode { get; set; } = 200;
        public string? Error { get; set; }
        public OdApply? Od { get; set; }
    }

    public interface IOdApplyService
    {
        Task<List<OdApply>> GetAllOdApplyAsync();
        Task<OdApply?> GetOdApplyByIdAsync(int id);
        Task<OdApply> CreateOdApplyAsync(OdApplyDto dto);
        Task<(bool success, string? error)> DeleteOdApplyAsync(int id);
        Task<List<OdApply>> GetByStudentIdAsync(int studentId);
        Task<List<OdApply>> GetByDepartmentAsync(string department, string? section = null, int? year = null, string? category = null);
        Task<List<OdApply>> GetApprovedByFacultyAsync(string department);

        // Returns the distinct class sections actually involved in this OD —
        // for a group OD, this looks up each member's REAL current Section
        // from the Students table (not just the applicant's own Section),
        // since a group can span multiple sections.
        Task<List<string>> GetInvolvedSectionsAsync(OdApply od);

        // Analytics report: event/participation/win-count summary plus a
        // per-student breakdown, scoped to a department (or strict class / competition type).
        Task<OnlineOD.Dtos.AnalyticsSummaryDto> GetAnalyticsAsync(
            string department,
            string? section = null,
            int? year = null,
            int? competitionTypeId = null,
            string? academicYear = null,
            int? semester = null,
            string? category = null,
            string? classFilter = null,
            string? eventName = null,
            string? period = null);
        Task<OnlineOD.Dtos.EventCoordinatorAnalyticsSummaryDto> GetEventCoordinatorAnalyticsAsync(
            int staffId,
            string? academicYear = null,
            int? studentYear = null,
            int? semester = null,
            string? section = null,
            string? eventName = null,
            string? category = null);

        // Section-aware faculty decision. A group OD can span multiple class
        // sections (e.g. Section A + Section B students in one group) — this
        // makes sure a staff member can only decide on the members from their
        // OWN section, and the overall FacultyStatus only becomes "Approved"
        // once every section involved has made its decision.
        Task<OdApply?> ApproveByStaffAsync(int odId, string status, int staffId);
        Task<StaffApprovalResult> ApproveByStaffWithOverrideAsync(int odId, string status, int staffId, bool overrideAck = false, string? overrideReason = null);
        Task<List<OdApply>> GetForEventCoordinatorAsync(int staffId);
        Task<EventCoordinatorAckResult> AcknowledgeByEventCoordinatorAsync(int odId, int coordinatorStaffId, string status, string? remarks = null);
        Task<EventCoordinatorAckResult> RejectMemberByEventCoordinatorAsync(
            int odId,
            int coordinatorStaffId,
            string registerNumber,
            string reason,
            string? fromDate = null,
            string? toDate = null,
            string? startTime = null,
            string? endTime = null);
        Task<EventCoordinatorAckResult> UpdateEventCoordinatorDateTimeAsync(
            int odId,
            int coordinatorStaffId,
            string fromDate,
            string toDate,
            string? startTime = null,
            string? endTime = null);

        Task<OdApply?> UpdateHodStatusAsync(int odId, string status);
        Task<(OdApply? od, bool conflict)> FinalApproveHodAsync(int odId, string status, string? hodDepartment = null);
        Task UpdateCertificateAsync(OdApply od);

        // ── Per-member certificates (group OD safe — each register number gets its own row) ──
        Task<OdCertificate> UploadMemberCertificateAsync(int odId, string registerNumber, string? winningStatus, string certUrl);
        Task<List<OdCertificate>> GetCertificatesForOdAsync(int odId);
        Task<OdCertificate?> VerifyMemberCertificateAsync(int odId, string registerNumber);
        Task<List<OdWithCertificatesDto>> AttachCertificatesAsync(List<OdApply> ods);
        Task<List<MissingCertificateDto>> GetMissingPreviousCertificatesAsync(IEnumerable<string> registerNumbers, int? currentOdId = null);

        // staffId identifies WHICH staff is acting — required so a staff can
        // only reject/unreject members from their OWN class section, never
        // a member belonging to a different section's class staff.
        Task<OdApply?> RejectGroupMemberAsync(int odId, string registerNumber, int staffId);
        Task<OdApply?> UnrejectGroupMemberAsync(int odId, string registerNumber, int staffId);
        Task<OdApply?> HodOverrideGroupMemberAsync(int odId, string registerNumber);

        /// <summary>Staff or HOD alters FromDate, ToDate, StartTime, EndTime, and NumberOfDays of a pending OD.</summary>
        Task<OdApply?> AlterDaysAsync(int odId, string fromDate, string toDate, int numberOfDays, string? startTime = null, string? endTime = null, string? editedBy = null);

        /// <summary>
        /// Student edits their own Group OD (dates, event, reason, members, etc.)
        /// — only allowed while both FacultyStatus and HodStatus are still
        /// "Pending", i.e. before any decision has been made on it.
        /// Returns (null, error) if not found or not editable.
        /// </summary>
        Task<(OdApply? od, string? error)> EditGroupOdAsync(int odId, OnlineOD.Dtos.EditGroupOdDto dto);

        /// <summary>
        /// Searches and filters OD records for the Analytics OD Student / Report Search box.
        /// Supports multi-field filtering, Class/Year/Section smart matching, Solo/Group OD types, Group member search, and Date Range filtering.
        /// </summary>
        Task<List<OdReportSearchResultDto>> SearchOdReportsAsync(
            string? department = null,
            string? studentName = null,
            string? registerNumber = null,
            string? classYearSection = null,
            string? eventName = null,
            string? collegeName = null,
            string? odType = null,
            string? certification = null,
            string? startDate = null,
            string? endDate = null,
            int? year = null,
            string? section = null,
            int? competitionTypeId = null,
            string? category = null);

        /// <summary>
        /// Generates a real Microsoft Excel (.xlsx) workbook for the filtered OD report records.
        /// </summary>
        Task<byte[]> GenerateOdReportExcelAsync(
            string? department = null,
            string? studentName = null,
            string? registerNumber = null,
            string? classYearSection = null,
            string? eventName = null,
            string? collegeName = null,
            string? odType = null,
            string? certification = null,
            string? startDate = null,
            string? endDate = null,
            int? year = null,
            string? section = null,
            int? competitionTypeId = null,
            string? category = null);
    }
}