using OnlineOD.Data;
using OnlineOD.Models;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Dtos;
using System;

namespace OnlineOD.Service
{
    public class OdApplyService : IOdApplyService
    {
        private readonly ApplicationDbContext _context;

        public OdApplyService(ApplicationDbContext context)
        {
            _context = context;
        }

        // Get all OD applications
        public async Task<List<OdApply>> GetAllOdApplyAsync()
        {
            return await _context.OdApplies.AsNoTracking().ToListAsync();
        }

        // Get OD application by ID
        public async Task<OdApply?> GetOdApplyByIdAsync(int id)
        {
            return await _context.OdApplies.FindAsync(id);
        }

        // Get OD applications by student ID
        public async Task<List<OdApply>> GetByStudentIdAsync(int studentId)
        {
            return await _context.OdApplies
                .AsNoTracking()
                .Where(o => o.StudentId == studentId)
                .OrderByDescending(o => o.AppliedDate)
                .ToListAsync();
        }

        // Get OD applications by department
        // Section filtering (when provided) determines visibility PER STAFF:
        // - Solo OD: matches the single applicant's own Section, as before.
        // - Group OD: matches if ANY member's ACTUAL current Section (looked
        //   up from the Students table) equals the target — not just the
        //   Section of whichever student originally created the group. This
        //   is what makes a mixed Section-A + Section-B group visible to
        //   BOTH class staffs instead of only the applicant's own staff.
        public async Task<List<OdApply>> GetByDepartmentAsync(string department, string? section = null, int? year = null, string? category = null)
        {
            var targetDept = (department ?? "").Trim().ToLower();
            var targetSection = (section ?? "").Trim().ToLower();
            var targetCat = (category ?? "").Trim().ToLower();

            var ods = await _context.OdApplies
                .AsNoTracking()
                .Where(o => ((o.department ?? "").Trim().ToLower() == targetDept) || o.IsGroupOd)
                .OrderByDescending(o => o.AppliedDate)
                .ToListAsync();

            var classStudents = await _context.Students
                .AsNoTracking()
                .Where(s => (s.Department ?? "").Trim().ToLower() == targetDept)
                .Select(s => new
                {
                    s.StudentId,
                    RegisterNumber = (s.RegisterNumber ?? "").Trim().ToLower(),
                    Section = (s.Section ?? "").Trim().ToLower(),
                    Category = (s.Category ?? "UG").Trim().ToLower(),
                    s.Year
                })
                .ToListAsync();

            var matchingStudentIds = classStudents
                .Where(s =>
                    (string.IsNullOrEmpty(targetSection) || s.Section == targetSection) &&
                    (!year.HasValue || year.Value <= 0 || s.Year == year.Value) &&
                    (string.IsNullOrEmpty(targetCat) || targetCat == "all" || s.Category == targetCat))
                .Select(s => s.StudentId)
                .ToHashSet();

            var matchingRegs = classStudents
                .Where(s =>
                    (string.IsNullOrEmpty(targetSection) || s.Section == targetSection) &&
                    (!year.HasValue || year.Value <= 0 || s.Year == year.Value) &&
                    (string.IsNullOrEmpty(targetCat) || targetCat == "all" || s.Category == targetCat) &&
                    !string.IsNullOrEmpty(s.RegisterNumber))
                .Select(s => s.RegisterNumber)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            var allRegToYear = classStudents
                .Where(s => !string.IsNullOrEmpty(s.RegisterNumber))
                .GroupBy(s => s.RegisterNumber)
                .ToDictionary(g => g.Key, g => g.First().Year, StringComparer.OrdinalIgnoreCase);

            return ods.Where(o =>
            {
                var odDept = (o.department ?? "").Trim().ToLower();
                if (!o.IsGroupOd)
                {
                    if (odDept != targetDept) return false;
                    if (matchingStudentIds.Contains(o.StudentId)) return true;
                    var reg = (o.registerNumber ?? "").Trim().ToLower();
                    if (!string.IsNullOrEmpty(reg) && matchingRegs.Contains(reg)) return true;
                    if (string.IsNullOrEmpty(targetCat) &&
                        (!year.HasValue || year.Value <= 0) &&
                        (string.IsNullOrEmpty(targetSection) || (o.Section ?? "").Trim().ToLower() == targetSection))
                        return !allRegToYear.ContainsKey(reg); // fallback only if student row missing
                    return false;
                }

                var applicantReg = (o.registerNumber ?? "").Trim().ToLower();
                if (odDept == targetDept && (matchingStudentIds.Contains(o.StudentId) || (!string.IsNullOrEmpty(applicantReg) && matchingRegs.Contains(applicantReg))))
                    return true;

                if (!string.IsNullOrWhiteSpace(o.RegisterNumbers))
                {
                    var members = ParseList(o.RegisterNumbers);
                    if (members.Any(m => matchingRegs.Contains(m.ToLower())))
                        return true;
                }
                return false;
            }).ToList();
        }

        public async Task<List<string>> GetInvolvedSectionsAsync(OdApply od)
        {
            var sections = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // 1. If OD entity has Section explicitly set
            if (!string.IsNullOrWhiteSpace(od.Section))
            {
                sections.Add(od.Section.Trim());
            }

            // 2. Also lookup applicant student's section from database
            if (od.StudentId > 0)
            {
                var applicant = await _context.Students.FindAsync(od.StudentId);
                if (applicant != null && !string.IsNullOrWhiteSpace(applicant.Section))
                {
                    sections.Add(applicant.Section.Trim());
                }
            }

            // 3. For group ODs, include applicant's register number and all member register numbers
            if (od.IsGroupOd)
            {
                var regs = ParseList(od.RegisterNumbers).Select(r => r.ToLower()).ToHashSet();
                if (!string.IsNullOrWhiteSpace(od.registerNumber))
                {
                    regs.Add(od.registerNumber.Trim().ToLower());
                }

                if (regs.Count > 0)
                {
                    var memberSections = await _context.Students
                        .Where(s => regs.Contains(s.RegisterNumber.ToLower()))
                        .Select(s => s.Section)
                        .ToListAsync();

                    foreach (var sec in memberSections)
                    {
                        if (!string.IsNullOrWhiteSpace(sec))
                        {
                            sections.Add(sec.Trim());
                        }
                    }
                }
            }

            return sections.ToList();
        }

        // Analytics report — supports department (HOD), class (Dept+Year+Section for Class Staff),
        private static (DateTime StartDt, DateTime EndDt, string StartStr, string EndStr)? TryParseAcademicYearRange(string? academicYear)
        {
            var clean = (academicYear ?? "").Trim();
            if (string.IsNullOrEmpty(clean) || clean.Equals("all", StringComparison.OrdinalIgnoreCase))
                return null;

            if (clean.Contains('-'))
            {
                var parts = clean.Split('-', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                if (parts.Length == 2 && int.TryParse(parts[0], out var y1) && int.TryParse(parts[1], out var y2))
                {
                    var startDt = new DateTime(y1, 6, 1);
                    var endDt = new DateTime(y2, 5, 31, 23, 59, 59);
                    return (startDt, endDt, startDt.ToString("yyyy-MM-dd"), endDt.ToString("yyyy-MM-dd"));
                }
            }
            else if (int.TryParse(clean, out var singleYr) && singleYr >= 2000 && singleYr <= 2100)
            {
                var startDt = new DateTime(singleYr, 1, 1);
                var endDt = new DateTime(singleYr, 12, 31, 23, 59, 59);
                return (startDt, endDt, startDt.ToString("yyyy-MM-dd"), endDt.ToString("yyyy-MM-dd"));
            }

            return null;
        }

        private static string ResolveOdDateKey(string? fromDate, DateTime appliedDate)
        {
            if (DateTime.TryParse(fromDate, out var fd))
                return fd.ToString("yyyy-MM-dd");
            return appliedDate == default ? DateTime.Today.ToString("yyyy-MM-dd") : appliedDate.ToString("yyyy-MM-dd");
        }

        private static int ResolveOdSemester(string? category, int studentYear, int studentSemester, string refDateKey, List<AcademicSemester> academicSemesters)
        {
            var cleanCat = string.IsNullOrWhiteSpace(category) ? "UG" : category.Trim();
            if (studentYear > 0 && academicSemesters.Count > 0)
            {
                var dateMatch = academicSemesters.FirstOrDefault(a =>
                    string.Equals((a.Category ?? "").Trim(), cleanCat, StringComparison.OrdinalIgnoreCase) &&
                    a.Year == studentYear &&
                    string.Compare(a.StartDate, refDateKey, StringComparison.Ordinal) <= 0 &&
                    string.Compare(a.EndDate, refDateKey, StringComparison.Ordinal) >= 0);

                if (dateMatch != null && dateMatch.Semester > 0)
                    return dateMatch.Semester;
            }
            return studentSemester;
        }

        private static string ToAcademicYearLabel(DateTime dt) =>
            dt.Month >= 6 ? $"{dt.Year}-{dt.Year + 1}" : $"{dt.Year - 1}-{dt.Year}";

        // Consolidated analytics summary for HOD, Class Coordinator, or Event Coordinator.
        // Executes database-level filtering before computing charts, breakdowns, and dropdown metadata.
        public async Task<AnalyticsSummaryDto> GetAnalyticsAsync(
            string department,
            string? section = null,
            int? year = null,
            int? competitionTypeId = null,
            string? academicYear = null,
            int? semester = null,
            string? category = null,
            string? classFilter = null,
            string? eventName = null,
            string? period = null)
        {
            var deptLower = (department ?? "").Trim().ToLower();
            var secLower = (section ?? "").Trim().ToLower();
            var catLower = (category ?? "").Trim().ToLower();
            var classLower = (classFilter ?? "").Trim().ToLower();
            var eventLower = (eventName ?? "").Trim().ToLower();
            if (secLower == "all") secLower = "";
            if (catLower == "all") catLower = "";
            if (classLower == "all") classLower = "";
            if (eventLower == "all") eventLower = "";

            var acRange = TryParseAcademicYearRange(academicYear);

            DateTime? periodStartDt = null;
            string? periodStartStr = null;
            var cleanPeriod = (period ?? "").Trim().ToLower();
            if (cleanPeriod == "week")
            {
                var now = DateTime.Today;
                periodStartDt = now.AddDays(-(int)now.DayOfWeek);
                periodStartStr = periodStartDt.Value.ToString("yyyy-MM-dd");
            }
            else if (cleanPeriod == "month")
            {
                periodStartDt = new DateTime(DateTime.Today.Year, DateTime.Today.Month, 1);
                periodStartStr = periodStartDt.Value.ToString("yyyy-MM-dd");
            }
            else if (cleanPeriod == "year")
            {
                periodStartDt = new DateTime(DateTime.Today.Year, 1, 1);
                periodStartStr = periodStartDt.Value.ToString("yyyy-MM-dd");
            }

            // 1. Fetch department students (single lean projection) and configured academic semesters
            var deptStudents = await _context.Students
                .AsNoTracking()
                .Where(s => s.Department != null && s.Department.Trim().ToLower() == deptLower)
                .Select(s => new { s.StudentId, s.Name, s.RegisterNumber, s.Department, s.Section, s.Year, s.semester, s.Category })
                .ToListAsync();

            var academicSemesters = await _context.AcademicSemesters
                .AsNoTracking()
                .ToListAsync();

            var studentByReg = deptStudents
                .Where(s => !string.IsNullOrWhiteSpace(s.RegisterNumber))
                .GroupBy(s => s.RegisterNumber!.Trim().ToLower())
                .ToDictionary(g => g.Key, g => g.First());
            var studentById = deptStudents.ToDictionary(s => s.StudentId);

            // Compute available filter options from actual DB records for this department/class
            var availableStudyYears = deptStudents
                .Where(s => s.Year > 0
                    && (string.IsNullOrEmpty(secLower) || (s.Section ?? "").Trim().ToLower() == secLower)
                    && (string.IsNullOrEmpty(catLower) || (s.Category ?? "UG").Trim().ToLower() == catLower))
                .Select(s => s.Year)
                .Union(academicSemesters.Where(a => a.Year > 0 && (string.IsNullOrEmpty(catLower) || (a.Category ?? "UG").Trim().ToLower() == catLower)).Select(a => a.Year))
                .Distinct()
                .OrderBy(y => y)
                .ToList();

            var availableSemesters = deptStudents
                .Where(s => s.semester > 0
                    && (!year.HasValue || year.Value <= 0 || s.Year == year.Value)
                    && (string.IsNullOrEmpty(catLower) || (s.Category ?? "UG").Trim().ToLower() == catLower))
                .Select(s => s.semester)
                .Union(academicSemesters
                    .Where(a => a.Semester > 0
                        && (!year.HasValue || year.Value <= 0 || a.Year == year.Value)
                        && (string.IsNullOrEmpty(catLower) || (a.Category ?? "UG").Trim().ToLower() == catLower))
                    .Select(a => a.Semester))
                .Distinct()
                .OrderBy(sem => sem)
                .ToList();

            var availableSections = deptStudents
                .Select(s => (s.Section ?? "").Trim().ToUpper())
                .Where(s => !string.IsNullOrEmpty(s))
                .Distinct()
                .OrderBy(s => s)
                .ToList();

            var availableCategories = deptStudents
                .Select(s => (s.Category ?? "UG").Trim().ToUpper())
                .Where(c => !string.IsNullOrEmpty(c))
                .Distinct()
                .OrderBy(c => c)
                .ToList();

            // Base department/competition scope metadata query for dropdown options (Academic Years, Classes, Events)
            var scopeMetaQuery = _context.OdApplies
                .AsNoTracking()
                .Where(o => o.department != null && o.department.Trim().ToLower() == deptLower);

            if (competitionTypeId.HasValue)
            {
                scopeMetaQuery = scopeMetaQuery.Where(o => o.RequiresEventCoordinatorAck
                    && o.CompetitionTypeId == competitionTypeId.Value
                    && o.EventCoordinatorStatus != null
                    && o.EventCoordinatorStatus != "Not Assigned");
            }

            var scopeMetaRows = await scopeMetaQuery
                .Select(o => new { o.department, o.Section, o.Event, o.FromDate, o.AppliedDate })
                .ToListAsync();

            var availableClasses = scopeMetaRows
                .Select(o => (o.department ?? "").Trim())
                .Where(d => !string.IsNullOrEmpty(d))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(d => d)
                .ToList();

            foreach (var s in scopeMetaRows.Select(o => (o.Section ?? "").Trim().ToUpper()).Where(s => !string.IsNullOrEmpty(s)))
            {
                if (!availableSections.Contains(s)) availableSections.Add(s);
            }
            availableSections.Sort();

            var availableEvents = scopeMetaRows
                .Select(o => (o.Event ?? "").Trim())
                .Where(e => !string.IsNullOrEmpty(e))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(e => e)
                .ToList();

            var acYearSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var nowYr = DateTime.Today.Year;
            acYearSet.Add($"{nowYr - 1}-{nowYr}");
            acYearSet.Add($"{nowYr}-{nowYr + 1}");
            foreach (var row in scopeMetaRows)
            {
                var refDt = DateTime.TryParse(row.FromDate, out var fd) ? fd : row.AppliedDate;
                if (refDt != default) acYearSet.Add(ToAcademicYearLabel(refDt));
            }
            var availableAcademicYears = acYearSet.OrderByDescending(x => x).ToList();

            // 2. Determine matching students at DB-level for class/year/section/category filters
            bool hasStudentFilters = !string.IsNullOrEmpty(secLower) || (year.HasValue && year.Value > 0) || !string.IsNullOrEmpty(catLower);
            var matchingStudentList = deptStudents
                .Where(s => (string.IsNullOrEmpty(secLower) || (s.Section ?? "").Trim().ToLower() == secLower)
                         && (!year.HasValue || year.Value <= 0 || s.Year == year.Value)
                         && (string.IsNullOrEmpty(catLower) || (s.Category ?? "UG").Trim().ToLower() == catLower))
                .ToList();

            var matchingStudentIds = matchingStudentList.Select(s => s.StudentId).ToHashSet();
            var matchingRegs = matchingStudentList
                .Select(s => (s.RegisterNumber ?? "").Trim().ToLower())
                .Where(r => !string.IsNullOrEmpty(r))
                .ToHashSet();

            // 3. Apply database-level query predicates directly on OdApplies
            var odQuery = _context.OdApplies
                .AsNoTracking()
                .Where(o => o.department != null && o.department.Trim().ToLower() == deptLower);

            if (!string.IsNullOrEmpty(classLower))
            {
                odQuery = odQuery.Where(o => o.department != null && o.department.Trim().ToLower() == classLower);
            }

            if (competitionTypeId.HasValue)
            {
                odQuery = odQuery.Where(o => o.RequiresEventCoordinatorAck
                    && o.CompetitionTypeId == competitionTypeId.Value
                    && o.EventCoordinatorStatus != null
                    && o.EventCoordinatorStatus != "Not Assigned");
            }

            if (!string.IsNullOrEmpty(eventLower))
            {
                odQuery = odQuery.Where(o => o.Event != null && o.Event.Trim().ToLower() == eventLower);
            }

            if (acRange.HasValue)
            {
                var sStr = acRange.Value.StartStr;
                var eStr = acRange.Value.EndStr;
                var sDt = acRange.Value.StartDt;
                var eDt = acRange.Value.EndDt;
                odQuery = odQuery.Where(o =>
                    (!string.IsNullOrEmpty(o.FromDate) && string.Compare(o.FromDate, sStr) >= 0 && string.Compare(o.FromDate, eStr) <= 0) ||
                    (string.IsNullOrEmpty(o.FromDate) && o.AppliedDate >= sDt && o.AppliedDate <= eDt));
            }

            if (periodStartStr != null && periodStartDt.HasValue)
            {
                var pStr = periodStartStr;
                var pDt = periodStartDt.Value;
                odQuery = odQuery.Where(o =>
                    (!string.IsNullOrEmpty(o.FromDate) && string.Compare(o.FromDate, pStr) >= 0) ||
                    o.AppliedDate >= pDt);
            }

            if (hasStudentFilters)
            {
                var stuIdsSql = matchingStudentIds.ToList();
                var regsSql = matchingRegs.ToList();
                odQuery = odQuery.Where(o =>
                    o.IsGroupOd ||
                    stuIdsSql.Contains(o.StudentId) ||
                    (o.registerNumber != null && regsSql.Contains(o.registerNumber.Trim().ToLower())));
            }

            if (semester.HasValue && semester.Value > 0)
            {
                int targetSem = semester.Value;
                var matchingSemConfigs = academicSemesters
                    .Where(a => a.Semester == targetSem
                        && (!year.HasValue || year.Value <= 0 || a.Year == year.Value)
                        && (string.IsNullOrEmpty(catLower) || (a.Category ?? "UG").Trim().ToLower() == catLower))
                    .ToList();
                var stuSemIds = matchingStudentList.Where(s => s.semester == targetSem).Select(s => s.StudentId).ToHashSet();
                var stuSemRegs = matchingStudentList.Where(s => s.semester == targetSem && !string.IsNullOrWhiteSpace(s.RegisterNumber))
                    .Select(s => s.RegisterNumber!.Trim().ToLower()).ToHashSet();

                if (matchingSemConfigs.Count == 0)
                {
                    var idsList = stuSemIds.ToList();
                    var regsList = stuSemRegs.ToList();
                    odQuery = odQuery.Where(o =>
                        o.IsGroupOd ||
                        idsList.Contains(o.StudentId) ||
                        (o.registerNumber != null && regsList.Contains(o.registerNumber.Trim().ToLower())));
                }
            }

            var filteredOds = await odQuery
                .Select(o => new
                {
                    o.OdId,
                    o.StudentId,
                    o.StudentName,
                    o.registerNumber,
                    o.Section,
                    o.Event,
                    o.CollegeIndustry,
                    o.FromDate,
                    o.ToDate,
                    o.AppliedDate,
                    o.FacultyStatus,
                    o.HodStatus,
                    o.IsGroupOd,
                    o.GroupName,
                    o.RegisterNumbers
                })
                .ToListAsync();

            // Final exact check for Group OD membership + configured AcademicSemester vs Student.semester resolution
            bool hasSemesterFilter = semester.HasValue && semester.Value > 0;
            if (hasStudentFilters || hasSemesterFilter)
            {
                filteredOds = filteredOds.Where(o =>
                {
                    var refDateKey = ResolveOdDateKey(o.FromDate, o.AppliedDate);

                    bool StudentMatches((int StudentId, string? Reg, string? Sec, int Yr, int Sem, string? Cat)? st, string? fallbackSec)
                    {
                        var effSec = (st?.Sec ?? fallbackSec ?? "").Trim().ToLower();
                        var effCat = (st?.Cat ?? "UG").Trim().ToLower();
                        var effYr = st?.Yr ?? 0;
                        var effSem = ResolveOdSemester(st?.Cat, effYr, st?.Sem ?? 0, refDateKey, academicSemesters);

                        if (!string.IsNullOrEmpty(secLower) && effSec != secLower) return false;
                        if (year.HasValue && year.Value > 0 && effYr != year.Value) return false;
                        if (!string.IsNullOrEmpty(catLower) && effCat != catLower) return false;
                        if (hasSemesterFilter && effSem != semester!.Value) return false;
                        return true;
                    }

                    (int StudentId, string? Reg, string? Sec, int Yr, int Sem, string? Cat)? ToTuple(int sid)
                        => studentById.TryGetValue(sid, out var s) ? (s.StudentId, s.RegisterNumber, s.Section, s.Year, s.semester, s.Category) : null;
                    (int StudentId, string? Reg, string? Sec, int Yr, int Sem, string? Cat)? ToTupleByReg(string? r)
                    {
                        var k = (r ?? "").Trim().ToLower();
                        return (!string.IsNullOrEmpty(k) && studentByReg.TryGetValue(k, out var s))
                            ? (s.StudentId, s.RegisterNumber, s.Section, s.Year, s.semester, s.Category)
                            : null;
                    }

                    var appStu = ToTuple(o.StudentId) ?? ToTupleByReg(o.registerNumber);
                    if (StudentMatches(appStu, o.Section)) return true;

                    if (o.IsGroupOd && !string.IsNullOrWhiteSpace(o.RegisterNumbers))
                    {
                        return ParseList(o.RegisterNumbers).Any(m => StudentMatches(ToTupleByReg(m), o.Section));
                    }
                    return false;
                }).ToList();
            }

            var odMap = filteredOds.ToDictionary(o => o.OdId);

            var certsQuery = _context.OdCertificates
                .AsNoTracking()
                .Where(c => !string.IsNullOrEmpty(c.CertificatePhotoUrl));

            if (odMap.Count > 0 && odMap.Count <= 200)
            {
                var odIds = odMap.Keys.ToList();
                certsQuery = certsQuery.Where(c => odIds.Contains(c.OdId));
            }

            var certs = odMap.Count == 0
                ? new List<OdCertificate>()
                : (await certsQuery
                    .Select(c => new OdCertificate
                    {
                        OdId = c.OdId,
                        RegisterNumber = c.RegisterNumber ?? "",
                        WinningStatus = c.WinningStatus,
                        CertificateVerified = c.CertificateVerified
                    })
                    .ToListAsync())
                    .Where(c => odMap.ContainsKey(c.OdId))
                    .ToList();

            if (hasStudentFilters || hasSemesterFilter)
            {
                certs = certs.Where(c =>
                {
                    var o = odMap[c.OdId];
                    var regK = (c.RegisterNumber ?? "").Trim().ToLower();
                    studentByReg.TryGetValue(regK, out var s);
                    var refDateKey = ResolveOdDateKey(o.FromDate, o.AppliedDate);
                    var effSec = (s?.Section ?? o.Section ?? "").Trim().ToLower();
                    var effCat = (s?.Category ?? "UG").Trim().ToLower();
                    var effYr = s?.Year ?? 0;
                    var effSem = ResolveOdSemester(s?.Category, effYr, s?.semester ?? 0, refDateKey, academicSemesters);

                    if (!string.IsNullOrEmpty(secLower) && effSec != secLower) return false;
                    if (year.HasValue && year.Value > 0 && effYr != year.Value) return false;
                    if (!string.IsNullOrEmpty(catLower) && effCat != catLower) return false;
                    if (hasSemesterFilter && effSem != semester!.Value) return false;
                    return true;
                }).ToList();
            }

            // Compute status & type counts + charts from the SAME filtered dataset
            int approvedOds = 0, rejectedOds = 0, pendingOds = 0, noActionOds = 0;
            int soloOdCount = 0, groupOdCount = 0;
            var monthCounts = new Dictionary<string, int>(StringComparer.Ordinal);
            var secYearCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            foreach (var o in filteredOds)
            {
                var fs = (o.FacultyStatus ?? "").Trim().ToLowerInvariant();
                var hs = (o.HodStatus ?? "").Trim().ToLowerInvariant();
                if (fs == "approved" && hs == "approved") approvedOds++;
                else if (fs == "rejected" || hs == "rejected") rejectedOds++;
                else if (fs == "pending" || hs == "pending") pendingOds++;
                else noActionOds++;

                if (o.IsGroupOd || !string.IsNullOrWhiteSpace(o.GroupName)) groupOdCount++;
                else soloOdCount++;

                DateTime trendDt = o.AppliedDate != default
                    ? o.AppliedDate
                    : (DateTime.TryParse(o.FromDate, out var fd) ? fd : default);
                if (trendDt != default)
                {
                    var mKey = $"{trendDt:yyyy-MM}";
                    monthCounts[mKey] = monthCounts.TryGetValue(mKey, out var mc) ? mc + 1 : 1;
                }

                studentById.TryGetValue(o.StudentId, out var stuInfo);
                if (stuInfo == null && !string.IsNullOrWhiteSpace(o.registerNumber))
                    studentByReg.TryGetValue(o.registerNumber.Trim().ToLower(), out stuInfo);

                var sVal = (stuInfo?.Section ?? o.Section ?? "").Trim();
                var yVal = stuInfo?.Year ?? 0;
                var label = (!string.IsNullOrEmpty(sVal) && yVal > 0) ? $"Yr{yVal}-Sec{sVal}"
                    : !string.IsNullOrEmpty(sVal) ? $"Sec-{sVal}"
                    : yVal > 0 ? $"Yr{yVal}"
                    : "Unknown";
                secYearCounts[label] = secYearCounts.TryGetValue(label, out var sc) ? sc + 1 : 1;
            }

            var monthlyTrend = monthCounts
                .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .TakeLast(12)
                .Select(kv => new AnalyticsMonthTrendDto { MonthKey = kv.Key, Count = kv.Value })
                .ToList();

            var sectionYearCounts = secYearCounts
                .OrderByDescending(kv => kv.Value)
                .Take(10)
                .Select(kv => new AnalyticsSectionYearCountDto { Label = kv.Key, Count = kv.Value })
                .ToList();

            var regNumbers = certs.Select(c => (c.RegisterNumber ?? "").Trim().ToLower()).Where(r => r.Length > 0).Distinct().ToList();
            var students = new List<AnalyticsStudentEntryDto>();
            int participated = 0, first = 0, second = 0, third = 0, other = 0;

            foreach (var c in certs)
            {
                if (!odMap.TryGetValue(c.OdId, out var o)) continue;
                var regLower = (c.RegisterNumber ?? "").Trim().ToLower();
                studentByReg.TryGetValue(regLower, out var sInfo);

                var name = !string.IsNullOrEmpty(sInfo?.Name)
                    ? sInfo.Name
                    : (regLower == (o.registerNumber ?? "").ToLower() ? o.StudentName : c.RegisterNumber) ?? c.RegisterNumber;
                var sec = sInfo?.Section ?? o.Section ?? "";

                var status = (c.WinningStatus ?? "").Trim();
                switch (status)
                {
                    case "1st Prize": first++; break;
                    case "2nd Prize": second++; break;
                    case "3rd Prize": third++; break;
                    case "Participated": participated++; break;
                    default: other++; break;
                }

                students.Add(new AnalyticsStudentEntryDto
                {
                    StudentName = name,
                    RegisterNumber = c.RegisterNumber ?? "",
                    Section = sec,
                    Event = o.Event ?? "",
                    CollegeIndustry = o.CollegeIndustry ?? "",
                    WinningStatus = string.IsNullOrEmpty(status) ? "Not Specified" : status,
                    FromDate = o.FromDate ?? "",
                    ToDate = o.ToDate ?? "",
                    CertificateVerified = c.CertificateVerified
                });
            }

            var eventCounts = certs
                .Where(c => odMap.ContainsKey(c.OdId))
                .GroupBy(c => { var o = odMap[c.OdId]; return string.IsNullOrWhiteSpace(o.Event) ? "Unspecified" : o.Event!.Trim(); })
                .Select(g => new AnalyticsEventCountDto
                {
                    Event = g.Key,
                    Count = g.Select(c => (c.RegisterNumber ?? "").ToLower()).Distinct().Count()
                })
                .OrderByDescending(e => e.Count)
                .ToList();

            var odCountByCompany = filteredOds
                .GroupBy(o => string.IsNullOrWhiteSpace(o.CollegeIndustry) ? "Unspecified" : o.CollegeIndustry!.Trim())
                .ToDictionary(
                    g => g.Key,
                    g => g.Sum(o => o.IsGroupOd
                        ? Math.Max(ParseList(o.RegisterNumbers).Count, 1)
                        : 1));

            var certCountByCompany = certs
                .Where(c => odMap.ContainsKey(c.OdId))
                .GroupBy(c => { var o = odMap[c.OdId]; return string.IsNullOrWhiteSpace(o.CollegeIndustry) ? "Unspecified" : o.CollegeIndustry!.Trim(); })
                .ToDictionary(
                    g => g.Key,
                    g => g.Select(c => (c.RegisterNumber ?? "").ToLower()).Distinct().Count());

            var companyCounts = odCountByCompany.Keys
                .Union(certCountByCompany.Keys)
                .Select(company => new AnalyticsCompanyCountDto
                {
                    CollegeIndustry = company,
                    OdCount = odCountByCompany.TryGetValue(company, out var odc) ? odc : 0,
                    CertificateCount = certCountByCompany.TryGetValue(company, out var cc) ? cc : 0
                })
                .OrderByDescending(c => c.OdCount)
                .ToList();

            return new AnalyticsSummaryDto
            {
                TotalEvents = eventCounts.Count,
                TotalParticipants = regNumbers.Count,
                TotalCertificates = certs.Count,
                TotalOdApplications = filteredOds.Count,
                ApprovedOds = approvedOds,
                RejectedOds = rejectedOds,
                PendingOds = pendingOds,
                NoActionOds = noActionOds,
                SoloOdCount = soloOdCount,
                GroupOdCount = groupOdCount,
                ParticipatedCount = participated,
                FirstPrizeCount = first,
                SecondPrizeCount = second,
                ThirdPrizeCount = third,
                OtherCount = other,
                MonthlyTrend = monthlyTrend,
                SectionYearCounts = sectionYearCounts,
                EventCounts = eventCounts,
                CompanyCounts = companyCounts,
                Students = students.OrderByDescending(s => s.FromDate).ToList(),
                AvailableAcademicYears = availableAcademicYears,
                AvailableStudyYears = availableStudyYears,
                AvailableSemesters = availableSemesters,
                AvailableSections = availableSections,
                AvailableCategories = availableCategories,
                AvailableClasses = availableClasses,
                AvailableEvents = availableEvents
            };
        }

        public async Task<EventCoordinatorAnalyticsSummaryDto> GetEventCoordinatorAnalyticsAsync(
            int staffId,
            string? academicYear = null,
            int? studentYear = null,
            int? semester = null,
            string? section = null,
            string? eventName = null,
            string? category = null)
        {
            var staff = await _context.Staffs
                .AsNoTracking()
                .Where(s => s.StaffId == staffId)
                .Select(s => new
                {
                    s.StaffId,
                    s.Department,
                    s.StaffRole,
                    s.CompetitionTypeId,
                    CompetitionTypeName = s.CompetitionType != null ? s.CompetitionType.Name : null,
                    s.IsActive
                })
                .FirstOrDefaultAsync();

            if (staff == null || !staff.IsActive ||
                !(string.Equals(staff.StaffRole?.Trim(), "Event Coordinator", StringComparison.OrdinalIgnoreCase) ||
                  string.Equals(staff.StaffRole?.Trim(), "Class & Event Coordinator", StringComparison.OrdinalIgnoreCase)) ||
                !staff.CompetitionTypeId.HasValue)
            {
                throw new UnauthorizedAccessException("Only an active Event Coordinator can access competition analytics.");
            }

            var deptLower = (staff.Department ?? "").Trim().ToLower();
            var ctId = staff.CompetitionTypeId.Value;

            var deptStudents = await _context.Students
                .AsNoTracking()
                .Where(s => (s.Department ?? "").Trim().ToLower() == deptLower)
                .Select(s => new { s.StudentId, s.Name, s.RegisterNumber, s.Section, s.Year, s.semester, s.Category })
                .ToListAsync();

            var academicSemesters = await _context.AcademicSemesters
                .AsNoTracking()
                .ToListAsync();

            var stuById = deptStudents.ToDictionary(s => s.StudentId);
            var stuByReg = deptStudents
                .Where(s => !string.IsNullOrWhiteSpace(s.RegisterNumber))
                .GroupBy(s => s.RegisterNumber!.Trim().ToLower())
                .ToDictionary(g => g.Key, g => g.First());

            var acRange = TryParseAcademicYearRange(academicYear);
            var cleanSec = (section ?? "").Trim().ToLower();
            var cleanEvent = (eventName ?? "").Trim().ToLower();
            var cleanCat = (category ?? "").Trim().ToLower();
            if (cleanSec == "all") cleanSec = "";
            if (cleanEvent == "all") cleanEvent = "";
            if (cleanCat == "all") cleanCat = "";

            var baseQuery = _context.OdApplies
                .AsNoTracking()
                .Where(o => o.RequiresEventCoordinatorAck
                    && o.CompetitionTypeId == ctId
                    && (o.department ?? "").Trim().ToLower() == deptLower
                    && o.EventCoordinatorStatus != null
                    && o.EventCoordinatorStatus != "Not Assigned");

            var metaRows = await baseQuery
                .Select(o => new { o.Section, o.Event, o.FromDate, o.AppliedDate })
                .ToListAsync();

            var acYearSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var nowYr = DateTime.Today.Year;
            acYearSet.Add($"{nowYr - 1}-{nowYr}");
            acYearSet.Add($"{nowYr}-{nowYr + 1}");
            foreach (var r in metaRows)
            {
                var refDt = DateTime.TryParse(r.FromDate, out var fd) ? fd : r.AppliedDate;
                if (refDt != default) acYearSet.Add(ToAcademicYearLabel(refDt));
            }

            var availableStudyYears = deptStudents
                .Where(s => s.Year > 0 && (string.IsNullOrEmpty(cleanCat) || (s.Category ?? "UG").Trim().ToLower() == cleanCat))
                .Select(s => s.Year)
                .Union(academicSemesters.Where(a => a.Year > 0 && (string.IsNullOrEmpty(cleanCat) || (a.Category ?? "UG").Trim().ToLower() == cleanCat)).Select(a => a.Year))
                .Distinct().OrderBy(y => y).ToList();

            var availableCategories = deptStudents
                .Select(s => (s.Category ?? "UG").Trim().ToUpper())
                .Where(c => !string.IsNullOrEmpty(c))
                .Distinct().OrderBy(c => c).ToList();

            var availableSemesters = deptStudents
                .Where(s => s.semester > 0
                    && (!studentYear.HasValue || studentYear.Value <= 0 || s.Year == studentYear.Value)
                    && (string.IsNullOrEmpty(cleanCat) || (s.Category ?? "UG").Trim().ToLower() == cleanCat))
                .Select(s => s.semester)
                .Union(academicSemesters
                    .Where(a => a.Semester > 0
                        && (!studentYear.HasValue || studentYear.Value <= 0 || a.Year == studentYear.Value)
                        && (string.IsNullOrEmpty(cleanCat) || (a.Category ?? "UG").Trim().ToLower() == cleanCat))
                    .Select(a => a.Semester))
                .Distinct().OrderBy(sem => sem).ToList();

            var availableSections = deptStudents
                .Where(s => (string.IsNullOrEmpty(cleanCat) || (s.Category ?? "UG").Trim().ToLower() == cleanCat))
                .Select(s => (s.Section ?? "").Trim().ToUpper())
                .Union(metaRows.Select(r => (r.Section ?? "").Trim().ToUpper()))
                .Where(s => !string.IsNullOrEmpty(s))
                .Distinct().OrderBy(s => s).ToList();

            var availableEvents = metaRows
                .Select(r => (r.Event ?? "").Trim())
                .Where(e => !string.IsNullOrEmpty(e))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(e => e).ToList();

            // Database-level filtering on OdApplies
            var odQuery = baseQuery;
            if (acRange.HasValue)
            {
                var sStr = acRange.Value.StartStr;
                var eStr = acRange.Value.EndStr;
                var sDt = acRange.Value.StartDt;
                var eDt = acRange.Value.EndDt;
                odQuery = odQuery.Where(o =>
                    (!string.IsNullOrEmpty(o.FromDate) && string.Compare(o.FromDate, sStr) >= 0 && string.Compare(o.FromDate, eStr) <= 0) ||
                    (string.IsNullOrEmpty(o.FromDate) && o.AppliedDate >= sDt && o.AppliedDate <= eDt));
            }
            if (!string.IsNullOrEmpty(cleanEvent))
            {
                odQuery = odQuery.Where(o => o.Event != null && o.Event.Trim().ToLower().Contains(cleanEvent));
            }
            if ((studentYear.HasValue && studentYear.Value > 0) || !string.IsNullOrEmpty(cleanSec) || !string.IsNullOrEmpty(cleanCat))
            {
                var stuPreIds = deptStudents
                    .Where(s => (!studentYear.HasValue || studentYear.Value <= 0 || s.Year == studentYear.Value)
                             && (string.IsNullOrEmpty(cleanSec) || (s.Section ?? "").Trim().ToLower() == cleanSec)
                             && (string.IsNullOrEmpty(cleanCat) || (s.Category ?? "UG").Trim().ToLower() == cleanCat))
                    .Select(s => s.StudentId).ToList();
                var stuPreRegs = deptStudents
                    .Where(s => (!studentYear.HasValue || studentYear.Value <= 0 || s.Year == studentYear.Value)
                             && (string.IsNullOrEmpty(cleanSec) || (s.Section ?? "").Trim().ToLower() == cleanSec)
                             && (string.IsNullOrEmpty(cleanCat) || (s.Category ?? "UG").Trim().ToLower() == cleanCat)
                             && !string.IsNullOrWhiteSpace(s.RegisterNumber))
                    .Select(s => s.RegisterNumber!.Trim().ToLower()).ToList();

                odQuery = odQuery.Where(o =>
                    o.IsGroupOd ||
                    stuPreIds.Contains(o.StudentId) ||
                    (o.registerNumber != null && stuPreRegs.Contains(o.registerNumber.Trim().ToLower())));
            }

            var compOds = await odQuery
                .Select(o => new
                {
                    o.OdId,
                    o.StudentId,
                    o.StudentName,
                    o.registerNumber,
                    o.Section,
                    o.Event,
                    o.CollegeIndustry,
                    o.FromDate,
                    o.ToDate,
                    o.AppliedDate,
                    o.IsGroupOd,
                    o.RegisterNumbers,
                    o.FacultyStatus,
                    o.HodStatus,
                    o.EventCoordinatorStatus,
                    o.StaffOverrideUsed
                })
                .ToListAsync();

            bool hasSemFilter = semester.HasValue && semester.Value > 0;
            var filteredOds = compOds.Where(o =>
            {
                var refDateKey = ResolveOdDateKey(o.FromDate, o.AppliedDate);

                stuById.TryGetValue(o.StudentId, out var applicant);
                if (applicant == null && !string.IsNullOrWhiteSpace(o.registerNumber))
                    stuByReg.TryGetValue(o.registerNumber.Trim().ToLower(), out applicant);

                bool MemberMatches(int yr, string? sec, int stuSem, string? cat)
                {
                    if (studentYear.HasValue && studentYear.Value > 0 && yr != studentYear.Value) return false;
                    if (!string.IsNullOrEmpty(cleanCat) && (cat ?? "UG").Trim().ToLower() != cleanCat) return false;
                    if (!string.IsNullOrEmpty(cleanSec) && (sec ?? "").Trim().ToLower() != cleanSec) return false;
                    if (hasSemFilter)
                    {
                        var effSem = ResolveOdSemester(cat, yr, stuSem, refDateKey, academicSemesters);
                        if (effSem != semester!.Value) return false;
                    }
                    return true;
                }

                if (applicant != null && MemberMatches(applicant.Year, applicant.Section ?? o.Section, applicant.semester, applicant.Category))
                    return true;

                if (applicant == null && (!studentYear.HasValue || studentYear.Value <= 0) && string.IsNullOrEmpty(cleanCat) && !hasSemFilter)
                {
                    if (string.IsNullOrEmpty(cleanSec) || (o.Section ?? "").Trim().ToLower() == cleanSec)
                        return true;
                }

                if (o.IsGroupOd && !string.IsNullOrWhiteSpace(o.RegisterNumbers))
                {
                    return ParseList(o.RegisterNumbers).Any(m =>
                        stuByReg.TryGetValue(m.ToLower(), out var ms) &&
                        MemberMatches(ms.Year, ms.Section ?? o.Section, ms.semester, ms.Category));
                }

                return false;
            }).ToList();

            var odIds = filteredOds.Select(o => o.OdId).ToList();
            var odMap = filteredOds.ToDictionary(o => o.OdId);

            var certs = odIds.Count == 0
                ? new List<OdCertificate>()
                : await _context.OdCertificates
                    .AsNoTracking()
                    .Where(c => odIds.Contains(c.OdId) && !string.IsNullOrEmpty(c.CertificatePhotoUrl))
                    .ToListAsync();

            int approvedOds = filteredOds.Count(o => string.Equals(o.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase));
            int rejectedOds = filteredOds.Count(o =>
                string.Equals(o.HodStatus, "Rejected", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(o.FacultyStatus, "Rejected", StringComparison.OrdinalIgnoreCase));
            int pendingOds = filteredOds.Count - approvedOds - rejectedOds;

            int ecNoAction = filteredOds.Count(o =>
                string.Equals(o.EventCoordinatorStatus, "Pending", StringComparison.OrdinalIgnoreCase) &&
                (IsOdOngoing(o.FromDate, o.ToDate) || !string.Equals(o.FacultyStatus, "Pending", StringComparison.OrdinalIgnoreCase)));
            int ecPending = filteredOds.Count(o =>
                string.Equals(o.EventCoordinatorStatus, "Pending", StringComparison.OrdinalIgnoreCase) &&
                !IsOdOngoing(o.FromDate, o.ToDate) &&
                string.Equals(o.FacultyStatus, "Pending", StringComparison.OrdinalIgnoreCase));
            int ecApproved = filteredOds.Count(o => string.Equals(o.EventCoordinatorStatus, "Approved", StringComparison.OrdinalIgnoreCase));
            int ecRejected = filteredOds.Count(o => string.Equals(o.EventCoordinatorStatus, "Rejected", StringComparison.OrdinalIgnoreCase));
            int staffOverrides = filteredOds.Count(o => o.StaffOverrideUsed);
            int soloOdCount = filteredOds.Count(o => !o.IsGroupOd);
            int groupOdCount = filteredOds.Count(o => o.IsGroupOd);

            var ecMonthlyTrend = filteredOds
                .Select(o => DateTime.TryParse(o.FromDate, out var fd) ? fd : o.AppliedDate)
                .Where(dt => dt != default)
                .GroupBy(dt => $"{dt.Year:D4}-{dt.Month:D2}")
                .OrderBy(g => g.Key)
                .Select(g => new AnalyticsMonthTrendDto { MonthKey = g.Key, Count = g.Count() })
                .ToList();

            int participated = 0, first = 0, second = 0, third = 0, other = 0;
            var certStudents = new List<AnalyticsStudentEntryDto>();
            foreach (var c in certs)
            {
                if (!odMap.TryGetValue(c.OdId, out var o)) continue;
                var regLower = (c.RegisterNumber ?? "").Trim().ToLower();
                stuByReg.TryGetValue(regLower, out var sInfo);

                var status = (c.WinningStatus ?? "").Trim();
                switch (status)
                {
                    case "1st Prize": first++; break;
                    case "2nd Prize": second++; break;
                    case "3rd Prize": third++; break;
                    case "Participated": participated++; break;
                    default: other++; break;
                }

                certStudents.Add(new AnalyticsStudentEntryDto
                {
                    StudentName = sInfo?.Name ?? (regLower == (o.registerNumber ?? "").ToLower() ? (o.StudentName ?? "") : c.RegisterNumber ?? ""),
                    RegisterNumber = c.RegisterNumber ?? "",
                    Section = sInfo?.Section ?? o.Section ?? "",
                    Event = o.Event ?? "",
                    CollegeIndustry = o.CollegeIndustry ?? "",
                    WinningStatus = string.IsNullOrEmpty(status) ? "Not Specified" : status,
                    FromDate = o.FromDate ?? "",
                    ToDate = o.ToDate ?? "",
                    CertificateVerified = c.CertificateVerified
                });
            }

            var eventCounts = filteredOds
                .GroupBy(o => string.IsNullOrWhiteSpace(o.Event) ? "Unspecified" : o.Event!.Trim())
                .Select(g => new AnalyticsEventCountDto
                {
                    Event = g.Key,
                    Count = g.Sum(o => o.IsGroupOd ? Math.Max(ParseList(o.RegisterNumbers).Count, 1) : 1)
                })
                .OrderByDescending(e => e.Count)
                .ToList();

            var odCountByCompany = filteredOds
                .GroupBy(o => string.IsNullOrWhiteSpace(o.CollegeIndustry) ? "Unspecified" : o.CollegeIndustry!.Trim())
                .ToDictionary(g => g.Key, g => g.Sum(o => o.IsGroupOd ? Math.Max(ParseList(o.RegisterNumbers).Count, 1) : 1));

            var certCountByCompany = certs
                .Where(c => odMap.ContainsKey(c.OdId))
                .GroupBy(c => { var o = odMap[c.OdId]; return string.IsNullOrWhiteSpace(o.CollegeIndustry) ? "Unspecified" : o.CollegeIndustry!.Trim(); })
                .ToDictionary(g => g.Key, g => g.Select(c => (c.RegisterNumber ?? "").ToLower()).Distinct().Count());

            var companyCounts = odCountByCompany.Keys
                .Union(certCountByCompany.Keys)
                .Select(company => new AnalyticsCompanyCountDto
                {
                    CollegeIndustry = company,
                    OdCount = odCountByCompany.TryGetValue(company, out var odc) ? odc : 0,
                    CertificateCount = certCountByCompany.TryGetValue(company, out var cc) ? cc : 0
                })
                .OrderByDescending(c => c.OdCount)
                .ToList();

            var yearBreakdown = filteredOds
                .GroupBy(o => stuById.TryGetValue(o.StudentId, out var a) ? a.Year : (stuByReg.TryGetValue((o.registerNumber ?? "").Trim().ToLower(), out var b) ? b.Year : 0))
                .Where(g => g.Key > 0)
                .OrderBy(g => g.Key)
                .Select(g => new AnalyticsYearBreakdownDto
                {
                    Year = g.Key,
                    OdCount = g.Count(),
                    ApprovedCount = g.Count(x => string.Equals(x.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                })
                .ToList();

            var sectionBreakdown = filteredOds
                .GroupBy(o => ((stuById.TryGetValue(o.StudentId, out var a) ? a.Section : o.Section) ?? "Unspecified").Trim().ToUpper())
                .OrderBy(g => g.Key)
                .Select(g => new AnalyticsSectionBreakdownDto
                {
                    Section = g.Key,
                    OdCount = g.Count(),
                    ApprovedCount = g.Count(x => string.Equals(x.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                })
                .ToList();

            var distinctParticipants = filteredOds
                .SelectMany(o => o.IsGroupOd && !string.IsNullOrWhiteSpace(o.RegisterNumbers)
                    ? ParseList(o.RegisterNumbers)
                    : new List<string> { o.registerNumber ?? "" })
                .Select(r => r.Trim().ToLower())
                .Where(r => r.Length > 0)
                .Distinct()
                .Count();

            return new EventCoordinatorAnalyticsSummaryDto
            {
                TotalEvents = eventCounts.Count,
                TotalParticipants = distinctParticipants,
                TotalCertificates = certs.Count,
                TotalOdApplications = filteredOds.Count,
                TotalCompetitionOds = filteredOds.Count,
                ApprovedOds = approvedOds,
                RejectedOds = rejectedOds,
                PendingOds = pendingOds,
                NoActionOds = ecNoAction,
                SoloOdCount = soloOdCount,
                GroupOdCount = groupOdCount,
                MonthlyTrend = ecMonthlyTrend,
                EcPendingCount = ecPending,
                EcApprovedCount = ecApproved,
                EcRejectedCount = ecRejected,
                StaffOverrideCount = staffOverrides,
                CertificatesUploadedCount = certs.Count,
                CertificatesVerifiedCount = certs.Count(c => c.CertificateVerified),
                CompetitionTypeName = staff.CompetitionTypeName,
                ParticipatedCount = participated,
                FirstPrizeCount = first,
                SecondPrizeCount = second,
                ThirdPrizeCount = third,
                OtherCount = other,
                EventCounts = eventCounts,
                CompanyCounts = companyCounts,
                YearBreakdown = yearBreakdown,
                SectionBreakdown = sectionBreakdown,
                Students = certStudents.OrderByDescending(s => s.FromDate).ToList(),
                AvailableAcademicYears = acYearSet.OrderByDescending(x => x).ToList(),
                AvailableStudyYears = availableStudyYears,
                AvailableSemesters = availableSemesters,
                AvailableSections = availableSections,
                AvailableCategories = availableCategories,
                AvailableEvents = availableEvents
            };
        }

        // Get OD applications approved by faculty for a department
        public async Task<List<OdApply>> GetApprovedByFacultyAsync(string department)
        {
            var deptLower = (department ?? "").Trim().ToLower();
            return await _context.OdApplies
                .AsNoTracking()
                .Where(o => o.department != null && o.department.Trim().ToLower() == deptLower && o.FacultyStatus == "Approved")
                .OrderByDescending(o => o.AppliedDate)
                .ToListAsync();
        }

        // Get OD applications approved by HOD for a department

        public async Task<OdApply> CreateOdApplyAsync(OdApplyDto dto)
        {
            var applicant = await _context.Students.FindAsync(dto.StudentId);
            if (applicant != null && !applicant.IsActive)
            {
                throw new InvalidOperationException($"The student with register number {applicant.RegisterNumber} has been deactivated by their class advisor and cannot apply for OD.");
            }

            if (dto.IsGroupOd && !string.IsNullOrWhiteSpace(dto.RegisterNumbers))
            {
                var memberRegs = dto.RegisterNumbers
                    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Select(r => r.ToUpper())
                    .ToList();

                if (memberRegs.Count > 0)
                {
                    var deactivated = await _context.Students
                        .AsNoTracking()
                        .Where(s => !s.IsActive && memberRegs.Contains(s.RegisterNumber.ToUpper()))
                        .Select(s => s.RegisterNumber)
                        .FirstOrDefaultAsync();

                    if (deactivated != null)
                    {
                        throw new InvalidOperationException($"The student with register number {deactivated} has been deactivated by their class advisor and cannot be added to the Group OD.");
                    }
                }
            }



            var od = new OdApply
            {
                StudentId = dto.StudentId,
                StudentName = !string.IsNullOrWhiteSpace(applicant?.Name) ? applicant.Name : dto.StudentName,
                registerNumber = !string.IsNullOrWhiteSpace(applicant?.RegisterNumber) ? applicant.RegisterNumber : dto.registerNumber,
                department = !string.IsNullOrWhiteSpace(applicant?.Department) ? applicant.Department : dto.department,
                Section = !string.IsNullOrWhiteSpace(applicant?.Section) ? applicant.Section : dto.Section,
                Category = applicant?.Category ?? "UG",
                FromDate = dto.FromDate,
                ToDate = dto.ToDate,
                StartTime = dto.StartTime,
                EndTime = dto.EndTime,
                NumberOfDays = WorkingDaysCalendar.CountWorkingDays(dto.FromDate, dto.ToDate) is int wd && wd > 0 ? wd : dto.NumberOfDays,
                Event = dto.Event,
                CompetitionType = dto.CompetitionType,
                Reason = dto.Reason,
                CollegeIndustry = dto.CollegeIndustry,
                AppliedDate = DateTime.Now,
                FacultyStatus = "Pending",
                HodStatus = "Pending",
                IsGroupOd = dto.IsGroupOd,
                GroupName = dto.GroupName,
                RegisterNumbers = dto.RegisterNumbers
            };

            await ApplyCompetitionRoutingAsync(od, dto.CompetitionTypeId, dto.CompetitionType, dto.IsOtherEvent);

            _context.OdApplies.Add(od);
            await _context.SaveChangesAsync();
            return od;
        }

        private async Task ApplyCompetitionRoutingAsync(OdApply od, int? competitionTypeId, string? competitionTypeName, bool isOtherEvent)
        {
            var eventTrimmed = (od.Event ?? "").Trim();
            var ctNameTrimmed = (competitionTypeName ?? "").Trim();
            var explicitOther = isOtherEvent
                || eventTrimmed.Equals("Other", StringComparison.OrdinalIgnoreCase)
                || eventTrimmed.Equals("__other__", StringComparison.OrdinalIgnoreCase)
                || (competitionTypeId == null && ctNameTrimmed.Equals("Other", StringComparison.OrdinalIgnoreCase));

            CompetitionType? resolvedType = null;
            if (!explicitOther)
            {
                if (competitionTypeId.HasValue)
                {
                    resolvedType = await _context.CompetitionTypes
                        .AsNoTracking()
                        .FirstOrDefaultAsync(c => c.Id == competitionTypeId.Value);
                }

                if (resolvedType == null && !string.IsNullOrWhiteSpace(ctNameTrimmed))
                {
                    var lower = ctNameTrimmed.ToLower();
                    resolvedType = await _context.CompetitionTypes
                        .AsNoTracking()
                        .FirstOrDefaultAsync(c => c.Name.ToLower() == lower);
                }

                if (resolvedType == null && !string.IsNullOrWhiteSpace(eventTrimmed))
                {
                    var evLower = eventTrimmed.ToLower();
                    var ev = await _context.Events
                        .AsNoTracking()
                        .FirstOrDefaultAsync(e => e.EventName.ToLower() == evLower && e.CompetitionTypeId != null);
                    if (ev?.CompetitionTypeId != null)
                    {
                        resolvedType = await _context.CompetitionTypes
                            .AsNoTracking()
                            .FirstOrDefaultAsync(c => c.Id == ev.CompetitionTypeId.Value);
                    }
                }
            }

            if (resolvedType != null)
            {
                od.CompetitionTypeId = resolvedType.Id;
                od.CompetitionType = resolvedType.Name;
                od.RequiresEventCoordinatorAck = true;

                var deptNorm = (od.department ?? "").Trim().ToLower();
                var primaryCoordinator = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.IsActive
                        && (s.StaffRole == "Event Coordinator" || s.StaffRole == "Class & Event Coordinator")
                        && s.CompetitionTypeId == resolvedType.Id
                        && (s.Department ?? "").Trim().ToLower() == deptNorm)
                    .OrderBy(s => s.StaffId)
                    .Select(s => new { s.StaffId, s.Name })
                    .FirstOrDefaultAsync();

                if (primaryCoordinator != null)
                {
                    od.EventCoordinatorStatus = "Pending";
                    od.EventCoordinatorId = primaryCoordinator.StaffId;
                    od.EventCoordinatorName = primaryCoordinator.Name;
                }
                else
                {
                    od.EventCoordinatorStatus = "Not Assigned";
                    od.EventCoordinatorId = null;
                    od.EventCoordinatorName = null;
                }
            }
            else
            {
                od.CompetitionTypeId = null;
                if (explicitOther)
                    od.CompetitionType = "Other";
                od.RequiresEventCoordinatorAck = false;
                od.EventCoordinatorStatus = null;
                od.EventCoordinatorId = null;
                od.EventCoordinatorName = null;
            }
        }

        public async Task<List<OdApply>> GetForEventCoordinatorAsync(int staffId)
        {
            var staff = await _context.Staffs
                .AsNoTracking()
                .Where(s => s.StaffId == staffId)
                .Select(s => new Staff
                {
                    StaffId = s.StaffId,
                    Department = s.Department,
                    StaffRole = s.StaffRole,
                    CompetitionTypeId = s.CompetitionTypeId,
                    IsActive = s.IsActive
                })
                .FirstOrDefaultAsync();

            if (staff == null || !staff.IsActive || !staff.HasEventCoordinatorRole || !staff.CompetitionTypeId.HasValue)
                return new List<OdApply>();

            var deptNorm = (staff.Department ?? "").Trim().ToLower();
            var ctId = staff.CompetitionTypeId.Value;

            return await _context.OdApplies
                .AsNoTracking()
                .Where(o => o.RequiresEventCoordinatorAck
                    && o.CompetitionTypeId == ctId
                    && (o.department ?? "").Trim().ToLower() == deptNorm
                    && o.EventCoordinatorStatus != null
                    && o.EventCoordinatorStatus != "Not Assigned")
                .OrderByDescending(o => o.AppliedDate)
                .ToListAsync();
        }

        public async Task<EventCoordinatorAckResult> AcknowledgeByEventCoordinatorAsync(
            int odId,
            int coordinatorStaffId,
            string status,
            string? remarks = null)
        {
            var normStatus = (status ?? "").Trim();
            if (normStatus.Equals("Approved", StringComparison.OrdinalIgnoreCase))
                normStatus = "Approved";
            else if (normStatus.Equals("Rejected", StringComparison.OrdinalIgnoreCase))
                normStatus = "Rejected";
            else
                return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Invalid acknowledgement status. Allowed values: Approved, Rejected." };

            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync(async () =>
            {
                using var tx = await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

                var staff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == coordinatorStaffId)
                    .Select(s => new Staff
                    {
                        StaffId = s.StaffId,
                        Name = s.Name,
                        Department = s.Department,
                        StaffRole = s.StaffRole,
                        CompetitionTypeId = s.CompetitionTypeId,
                        IsActive = s.IsActive
                    })
                    .FirstOrDefaultAsync();
                if (staff == null || !staff.IsActive || !staff.HasEventCoordinatorRole || !staff.CompetitionTypeId.HasValue)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "Only an active Event Coordinator can acknowledge competition ODs." };
                }

                var od = await _context.OdApplies.FindAsync(odId);
                if (od == null)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 404, Error = "OD application not found." };
                }

                if (!od.RequiresEventCoordinatorAck
                    || od.CompetitionTypeId != staff.CompetitionTypeId.Value
                    || !string.Equals((od.department ?? "").Trim(), (staff.Department ?? "").Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "This OD application does not belong to your department or competition type." };
                }

                if (string.Equals(od.EventCoordinatorStatus, "Not Assigned", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "No Event Coordinator is assigned to this OD application." };
                }

                if (!string.Equals(od.EventCoordinatorStatus, "Pending", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 409, Error = "Event Coordinator acknowledgement has already been submitted for this OD application." };
                }

                if (!string.Equals(od.FacultyStatus, "Pending", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 409, Error = "Class Staff has already made a decision on this OD application." };
                }

                if (IsOdOngoing(od.FromDate, od.ToDate))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Cannot acknowledge this OD because the event start date has already arrived or passed." };
                }

                od.EventCoordinatorStatus = normStatus;
                od.EventCoordinatorId = staff.StaffId;
                od.EventCoordinatorName = staff.Name;
                od.EventCoordinatorActionDate = DateTime.UtcNow;
                od.EventCoordinatorRemarks = string.IsNullOrWhiteSpace(remarks) ? null : remarks.Trim();

                await _context.SaveChangesAsync();
                await tx.CommitAsync();

                return new EventCoordinatorAckResult { Success = true, StatusCode = 200, Od = od };
            });
        }

        public async Task<EventCoordinatorAckResult> RejectMemberByEventCoordinatorAsync(
            int odId,
            int coordinatorStaffId,
            string registerNumber,
            string reason,
            string? fromDate = null,
            string? toDate = null,
            string? startTime = null,
            string? endTime = null)
        {
            var cleanReg = (registerNumber ?? "").Trim();
            var cleanReason = (reason ?? "").Trim();
            if (string.IsNullOrWhiteSpace(cleanReg))
                return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Member register number is required." };
            if (string.IsNullOrWhiteSpace(cleanReason))
                return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Rejection reason is required." };

            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync(async () =>
            {
                using var tx = await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

                var staff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == coordinatorStaffId)
                    .Select(s => new Staff
                    {
                        StaffId = s.StaffId,
                        Name = s.Name,
                        Department = s.Department,
                        StaffRole = s.StaffRole,
                        CompetitionTypeId = s.CompetitionTypeId,
                        IsActive = s.IsActive
                    })
                    .FirstOrDefaultAsync();
                if (staff == null || !staff.IsActive || !staff.HasEventCoordinatorRole || !staff.CompetitionTypeId.HasValue)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "Only an active Event Coordinator can reject group members on competition ODs." };
                }

                var od = await _context.OdApplies.FindAsync(odId);
                if (od == null)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 404, Error = "OD application not found." };
                }

                if (!od.RequiresEventCoordinatorAck
                    || od.CompetitionTypeId != staff.CompetitionTypeId.Value
                    || !string.Equals((od.department ?? "").Trim(), (staff.Department ?? "").Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "This OD application does not belong to your department or competition type." };
                }

                if (string.Equals(od.EventCoordinatorStatus, "Not Assigned", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "No Event Coordinator is assigned to this OD application." };
                }

                if (!od.IsGroupOd)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Individual member rejection applies only to Group OD applications." };
                }

                if (string.Equals(od.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 409, Error = "This OD has already received final HOD approval." };
                }

                var allMembers = ParseList(od.RegisterNumbers);
                if (!string.IsNullOrWhiteSpace(od.registerNumber) && !allMembers.Any(m => m.Equals(od.registerNumber.Trim(), StringComparison.OrdinalIgnoreCase)))
                {
                    allMembers.Insert(0, od.registerNumber.Trim());
                }

                var matchedMember = allMembers.FirstOrDefault(m => m.Equals(cleanReg, StringComparison.OrdinalIgnoreCase));
                if (matchedMember == null)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 404, Error = $"Register number '{cleanReg}' is not part of this Group OD." };
                }

                var origFrom = od.FromDate;
                var origTo = od.ToDate;
                var origStart = od.StartTime;
                var origEnd = od.EndTime;

                bool hasDateUpdate = !string.IsNullOrWhiteSpace(fromDate) || !string.IsNullOrWhiteSpace(toDate)
                                     || !string.IsNullOrWhiteSpace(startTime) || !string.IsNullOrWhiteSpace(endTime);
                if (hasDateUpdate)
                {
                    var newFrom = !string.IsNullOrWhiteSpace(fromDate) ? fromDate.Trim() : (od.FromDate ?? "");
                    var newTo = !string.IsNullOrWhiteSpace(toDate) ? toDate.Trim() : newFrom;

                    if (!DateTime.TryParse(newFrom, out var dtFrom) || !DateTime.TryParse(newTo, out var dtTo))
                    {
                        await tx.RollbackAsync();
                        return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Invalid OD date format." };
                    }
                    if (dtTo.Date < dtFrom.Date)
                    {
                        await tx.RollbackAsync();
                        return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "To Date must be on or after From Date." };
                    }

                    var newStart = !string.IsNullOrWhiteSpace(startTime) ? startTime.Trim() : od.StartTime;
                    var newEnd = !string.IsNullOrWhiteSpace(endTime) ? endTime.Trim() : od.EndTime;

                    if (!string.IsNullOrWhiteSpace(newStart) || !string.IsNullOrWhiteSpace(newEnd))
                    {
                        if (string.IsNullOrWhiteSpace(newStart) || string.IsNullOrWhiteSpace(newEnd)
                            || !TimeSpan.TryParse(newStart, out var tsStart)
                            || !TimeSpan.TryParse(newEnd, out var tsEnd)
                            || tsEnd <= tsStart)
                        {
                            await tx.RollbackAsync();
                            return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Invalid time range: Start Time and End Time must both be valid and End Time must be later than Start Time." };
                        }
                    }

                    if (!od.IsDateEdited)
                    {
                        od.OriginalFromDate = od.FromDate;
                        od.OriginalToDate = od.ToDate;
                        od.OriginalStartTime = od.StartTime;
                        od.OriginalEndTime = od.EndTime;
                    }

                    bool changed = !string.Equals(od.FromDate, newFrom, StringComparison.OrdinalIgnoreCase)
                        || !string.Equals(od.ToDate, newTo, StringComparison.OrdinalIgnoreCase)
                        || !string.Equals(od.StartTime ?? "", newStart ?? "", StringComparison.OrdinalIgnoreCase)
                        || !string.Equals(od.EndTime ?? "", newEnd ?? "", StringComparison.OrdinalIgnoreCase);

                    if (changed)
                    {
                        od.IsDateEdited = true;
                        od.DateEditedBy = $"Event Coordinator ({staff.Name})";
                        od.FromDate = newFrom;
                        od.ToDate = newTo;
                        od.StartTime = newStart;
                        od.EndTime = newEnd;
                        int days = WorkingDaysCalendar.CountWorkingDays(newFrom, newTo);
                        if (days <= 0) days = Math.Max(1, (int)(dtTo.Date - dtFrom.Date).TotalDays + 1);
                        od.NumberOfDays = days;
                    }
                }

                var ecRejected = ParseList(od.EventCoordinatorRejectedRegisterNumbers);
                if (!ecRejected.Any(r => r.Equals(matchedMember, StringComparison.OrdinalIgnoreCase)))
                {
                    ecRejected.Add(matchedMember);
                }
                od.EventCoordinatorRejectedRegisterNumbers = JoinList(ecRejected);

                // Persist per-member audit trail in EventCoordinatorMemberRemarks JSON map
                Dictionary<string, Dictionary<string, object?>> memberAudit;
                try
                {
                    memberAudit = string.IsNullOrWhiteSpace(od.EventCoordinatorMemberRemarks)
                        ? new Dictionary<string, Dictionary<string, object?>>(StringComparer.OrdinalIgnoreCase)
                        : System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, object?>>>(od.EventCoordinatorMemberRemarks)
                          ?? new Dictionary<string, Dictionary<string, object?>>(StringComparer.OrdinalIgnoreCase);
                }
                catch
                {
                    memberAudit = new Dictionary<string, Dictionary<string, object?>>(StringComparer.OrdinalIgnoreCase);
                }

                memberAudit[matchedMember.ToUpperInvariant()] = new Dictionary<string, object?>
                {
                    ["registerNumber"] = matchedMember,
                    ["status"] = "Rejected",
                    ["reason"] = cleanReason,
                    ["coordinatorId"] = staff.StaffId,
                    ["coordinatorName"] = staff.Name,
                    ["actionDate"] = DateTime.UtcNow.ToString("o"),
                    ["originalFromDate"] = origFrom,
                    ["originalToDate"] = origTo,
                    ["originalStartTime"] = origStart,
                    ["originalEndTime"] = origEnd,
                    ["updatedFromDate"] = od.FromDate,
                    ["updatedToDate"] = od.ToDate,
                    ["updatedStartTime"] = od.StartTime,
                    ["updatedEndTime"] = od.EndTime
                };
                od.EventCoordinatorMemberRemarks = System.Text.Json.JsonSerializer.Serialize(memberAudit);

                // Only reject the overall EventCoordinatorStatus if EVERY group member was rejected
                if (allMembers.Count > 0 && ecRejected.Count >= allMembers.Count)
                {
                    od.EventCoordinatorStatus = "Rejected";
                    od.EventCoordinatorId = staff.StaffId;
                    od.EventCoordinatorName = staff.Name;
                    od.EventCoordinatorActionDate = DateTime.UtcNow;
                    od.EventCoordinatorRemarks = cleanReason;
                }

                await _context.SaveChangesAsync();
                await tx.CommitAsync();

                return new EventCoordinatorAckResult { Success = true, StatusCode = 200, Od = od };
            });
        }

        public async Task<EventCoordinatorAckResult> UpdateEventCoordinatorDateTimeAsync(
            int odId,
            int coordinatorStaffId,
            string fromDate,
            string toDate,
            string? startTime = null,
            string? endTime = null)
        {
            var newFrom = (fromDate ?? "").Trim();
            var newTo = string.IsNullOrWhiteSpace(toDate) ? newFrom : toDate.Trim();
            if (!DateTime.TryParse(newFrom, out var dtFrom) || !DateTime.TryParse(newTo, out var dtTo))
                return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Valid From Date and To Date are required." };
            if (dtTo.Date < dtFrom.Date)
                return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "To Date must be on or after From Date." };

            var newStart = string.IsNullOrWhiteSpace(startTime) ? null : startTime.Trim();
            var newEnd = string.IsNullOrWhiteSpace(endTime) ? null : endTime.Trim();
            if (!string.IsNullOrWhiteSpace(newStart) || !string.IsNullOrWhiteSpace(newEnd))
            {
                if (string.IsNullOrWhiteSpace(newStart) || string.IsNullOrWhiteSpace(newEnd)
                    || !TimeSpan.TryParse(newStart, out var tsStart)
                    || !TimeSpan.TryParse(newEnd, out var tsEnd)
                    || tsEnd <= tsStart)
                {
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 400, Error = "Invalid time range: End Time must be later than Start Time." };
                }
            }

            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync(async () =>
            {
                using var tx = await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

                var staff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == coordinatorStaffId)
                    .Select(s => new Staff
                    {
                        StaffId = s.StaffId,
                        Name = s.Name,
                        Department = s.Department,
                        StaffRole = s.StaffRole,
                        CompetitionTypeId = s.CompetitionTypeId,
                        IsActive = s.IsActive
                    })
                    .FirstOrDefaultAsync();
                if (staff == null || !staff.IsActive || !staff.HasEventCoordinatorRole || !staff.CompetitionTypeId.HasValue)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "Only an active Event Coordinator can update competition OD dates/times." };
                }

                var od = await _context.OdApplies.FindAsync(odId);
                if (od == null)
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 404, Error = "OD application not found." };
                }

                if (!od.RequiresEventCoordinatorAck
                    || od.CompetitionTypeId != staff.CompetitionTypeId.Value
                    || !string.Equals((od.department ?? "").Trim(), (staff.Department ?? "").Trim(), StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 403, Error = "This OD application does not belong to your department or competition type." };
                }

                if (string.Equals(od.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                {
                    await tx.RollbackAsync();
                    return new EventCoordinatorAckResult { Success = false, StatusCode = 409, Error = "Cannot edit dates/time after final HOD approval." };
                }

                if (!od.IsDateEdited)
                {
                    od.OriginalFromDate = od.FromDate;
                    od.OriginalToDate = od.ToDate;
                    od.OriginalStartTime = od.StartTime;
                    od.OriginalEndTime = od.EndTime;
                }

                od.IsDateEdited = true;
                od.DateEditedBy = $"Event Coordinator ({staff.Name})";
                od.FromDate = newFrom;
                od.ToDate = newTo;
                od.StartTime = newStart;
                od.EndTime = newEnd;
                int days = WorkingDaysCalendar.CountWorkingDays(newFrom, newTo);
                if (days <= 0) days = Math.Max(1, (int)(dtTo.Date - dtFrom.Date).TotalDays + 1);
                od.NumberOfDays = days;

                await _context.SaveChangesAsync();
                await tx.CommitAsync();

                return new EventCoordinatorAckResult { Success = true, StatusCode = 200, Od = od };
            });
        }

        // Section-aware faculty decision. A group OD can include students
        // from multiple class sections (e.g. Section A + Section B) — each
        // section's staff can only decide on the members from THEIR OWN
        // section, and the OD's overall FacultyStatus only becomes
        // "Approved"/"Rejected" once every involved section has decided.
        // Throws InvalidOperationException if the given staff has no
        // students from their own section on this OD (nothing for them to
        // decide) — the controller turns this into a clear 400 response.
        public async Task<OdApply?> ApproveByStaffAsync(int odId, string status, int staffId)
        {
            var res = await ApproveByStaffWithOverrideAsync(odId, status, staffId, overrideAck: true, overrideReason: null);
            return res.Od;
        }

        public async Task<StaffApprovalResult> ApproveByStaffWithOverrideAsync(
            int odId,
            string status,
            int staffId,
            bool overrideAck = false,
            string? overrideReason = null)
        {
            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync(async () =>
            {
                using var tx = await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

                var od = await _context.OdApplies.FindAsync(odId);
                if (od == null)
                {
                    await tx.RollbackAsync();
                    return new StaffApprovalResult { Od = null };
                }

                var staff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == staffId)
                    .Select(s => new Staff
                    {
                        StaffId = s.StaffId,
                        Name = s.Name,
                        Department = s.Department,
                        Section = s.Section,
                        Year = s.Year,
                        Category = s.Category,
                        StaffRole = s.StaffRole,
                        IsActive = s.IsActive
                    })
                    .FirstOrDefaultAsync();
                if (staff != null && !staff.HasClassCoordinatorRole)
                {
                    await tx.RollbackAsync();
                    throw new UnauthorizedAccessException("Only a Class Coordinator can perform Class Staff approval or rejection.");
                }

                if (od.RequiresEventCoordinatorAck)
                {
                    var ecStatus = (od.EventCoordinatorStatus ?? "").Trim();
                    var ecRejectedMembers = ParseList(od.EventCoordinatorRejectedRegisterNumbers)
                        .Select(r => r.ToLower())
                        .ToHashSet();

                    bool myMembersAllEcRejected = false;
                    if (od.IsGroupOd && ecRejectedMembers.Count > 0 && staff != null)
                    {
                        var stDept = (staff.Department ?? "").Trim().ToLower();
                        var stSec = (staff.Section ?? "").Trim().ToLower();
                        var stCat = (staff.Category ?? "UG").Trim().ToLower();
                        var stYr = staff.Year ?? 0;
                        var grpRegs = ParseList(od.RegisterNumbers);
                        var grpRegsLower = grpRegs.Select(r => r.ToLower()).ToList();
                        var grpRows = grpRegsLower.Count == 0
                            ? new Dictionary<string, (string Dept, string Sec, int Yr, string Cat)>()
                            : (await _context.Students.AsNoTracking()
                                .Where(s => grpRegsLower.Contains(s.RegisterNumber.ToLower()))
                                .Select(s => new { Key = s.RegisterNumber.ToLower(), s.Department, s.Section, s.Year, s.Category })
                                .ToListAsync())
                                .GroupBy(s => s.Key)
                                .ToDictionary(g => g.Key, g => (
                                    Dept: (g.First().Department ?? "").Trim().ToLower(),
                                    Sec: (g.First().Section ?? "").Trim().ToLower(),
                                    Yr: g.First().Year,
                                    Cat: (g.First().Category ?? "UG").Trim().ToLower()));
                        var staffMembers = grpRegs.Where(r =>
                            grpRows.TryGetValue(r.ToLower(), out var info) &&
                            (string.IsNullOrEmpty(stDept) || info.Dept == stDept) &&
                            (string.IsNullOrEmpty(stSec) || info.Sec == stSec) &&
                            (stYr <= 0 || info.Yr == stYr) &&
                            info.Cat == stCat).ToList();
                        myMembersAllEcRejected = staffMembers.Count > 0 && staffMembers.All(m => ecRejectedMembers.Contains(m.ToLower()));
                    }

                    if (ecStatus.Equals("Pending", StringComparison.OrdinalIgnoreCase))
                    {
                        if (!overrideAck)
                        {
                            await tx.RollbackAsync();
                            return new StaffApprovalResult
                            {
                                Od = od,
                                RequiresOverride = true,
                                EventCoordinatorStatus = "Pending",
                                Message = "Event Coordinator has not acknowledged this OD application yet."
                            };
                        }

                        od.StaffOverrideUsed = true;
                        od.StaffOverrideById = staffId;
                        od.StaffOverrideByName = staff?.Name ?? "Class Staff";
                        od.StaffOverrideDate = DateTime.UtcNow;
                        od.StaffOverrideReason = string.IsNullOrWhiteSpace(overrideReason)
                            ? "Forwarded to HOD while Event Coordinator acknowledgement was Pending"
                            : overrideReason.Trim();
                    }
                    else if ((ecStatus.Equals("Rejected", StringComparison.OrdinalIgnoreCase) || myMembersAllEcRejected)
                        && status.Equals("Approved", StringComparison.OrdinalIgnoreCase))
                    {
                        if (!overrideAck)
                        {
                            await tx.RollbackAsync();
                            return new StaffApprovalResult
                            {
                                Od = od,
                                RequiresOverride = true,
                                EventCoordinatorStatus = "Rejected",
                                Message = myMembersAllEcRejected
                                    ? "Event Coordinator rejected the member(s) from your class on this Group OD."
                                    : "Event Coordinator rejected the acknowledgement for this OD application."
                            };
                        }

                        od.StaffOverrideUsed = true;
                        od.StaffOverrideById = staffId;
                        od.StaffOverrideByName = staff?.Name ?? "Class Staff";
                        od.StaffOverrideDate = DateTime.UtcNow;
                        od.StaffOverrideReason = string.IsNullOrWhiteSpace(overrideReason)
                            ? "Approved by Class Staff despite Event Coordinator rejection"
                            : overrideReason.Trim();
                    }
                }

                // Solo OD: single applicant, single decision — unchanged behavior.
                if (!od.IsGroupOd)
                {
                    od.FacultyStatus = status;
                }
                else
                {
                    var staffDept = (staff?.Department ?? "").Trim().ToLower();
                    var staffSection = (staff?.Section ?? "").Trim().ToLower();
                    var staffCat = (staff?.Category ?? "UG").Trim().ToLower();
                    var staffYear = staff?.Year ?? 0;

                    var allMembers = ParseList(od.RegisterNumbers);
                    var memberRegsLower = allMembers.Select(r => r.ToLower()).ToList();

                    var studentRows = memberRegsLower.Count == 0
                        ? new Dictionary<string, (string Dept, string Sec, int Yr, string Cat)>()
                        : (await _context.Students
                            .AsNoTracking()
                            .Where(s => memberRegsLower.Contains(s.RegisterNumber.ToLower()))
                            .Select(s => new { Key = s.RegisterNumber.ToLower(), s.Department, s.Section, s.Year, s.Category })
                            .ToListAsync())
                            .GroupBy(s => s.Key)
                            .ToDictionary(
                                g => g.Key,
                                g => (
                                    Dept: (g.First().Department ?? "").Trim().ToLower(),
                                    Sec: (g.First().Section ?? "").Trim().ToLower(),
                                    Yr: g.First().Year,
                                    Cat: (g.First().Category ?? "UG").Trim().ToLower()));

                    var myMembers = allMembers.Where(reg =>
                        studentRows.TryGetValue(reg.ToLower(), out var stuInfo) &&
                        (string.IsNullOrEmpty(staffDept) || stuInfo.Dept == staffDept) &&
                        (string.IsNullOrEmpty(staffSection) || stuInfo.Sec == staffSection) &&
                        (staffYear <= 0 || stuInfo.Yr == staffYear) &&
                        stuInfo.Cat == staffCat
                    ).ToList();

                    if (myMembers.Count == 0)
                    {
                        await tx.RollbackAsync();
                        throw new InvalidOperationException("You have no students from your own class section on this OD.");
                    }

                    var approved = ParseList(od.FacultyApprovedRegisterNumbers);
                    var rejected = ParseList(od.FacultyRejectedRegisterNumbers);

                    foreach (var reg in myMembers)
                    {
                        approved.RemoveAll(r => r.Equals(reg, StringComparison.OrdinalIgnoreCase));
                        rejected.RemoveAll(r => r.Equals(reg, StringComparison.OrdinalIgnoreCase));
                        if (status == "Approved") approved.Add(reg);
                        else rejected.Add(reg);
                    }

                    od.FacultyApprovedRegisterNumbers = JoinList(approved);
                    od.FacultyRejectedRegisterNumbers = JoinList(rejected);

                    var decidedCount = approved.Select(r => r.ToLower())
                        .Union(rejected.Select(r => r.ToLower()))
                        .Distinct()
                        .Count();

                    if (decidedCount >= allMembers.Count)
                    {
                        // Only if every single member across every section ended up
                        // rejected does the whole OD get marked Rejected — otherwise
                        // it proceeds to HOD with the rejected members flagged
                        // individually (same as the existing single-section behavior).
                        od.FacultyStatus = rejected.Count >= allMembers.Count ? "Rejected" : "Approved";
                    }
                    else
                    {
                        // Still waiting on at least one other section's staff to decide.
                        od.FacultyStatus = "Pending";
                    }
                }

                bool shouldEmailHod = false;
                if (string.Equals(od.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase) && !od.HodEmailSent)
                {
                    od.HodEmailSent = true;
                    shouldEmailHod = true;
                }

                await _context.SaveChangesAsync();
                await tx.CommitAsync();

                return new StaffApprovalResult
                {
                    Od = od,
                    RequiresOverride = false,
                    ShouldEmailHod = shouldEmailHod
                };
            });
        }

        public async Task<OdApply?> UpdateHodStatusAsync(int odId, string status)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return null;
            od.HodStatus = status;
            await _context.SaveChangesAsync();
            return od;
        }

        public async Task<(OdApply? od, bool conflict)> FinalApproveHodAsync(int odId, string status, string? hodDepartment = null)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return (null, false);

            if (!string.IsNullOrWhiteSpace(hodDepartment) &&
                !string.Equals((od.department ?? "").Trim(), hodDepartment.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                throw new UnauthorizedAccessException("You are not authorized to approve OD applications outside of your department.");
            }

            if (IsOdOngoing(od.FromDate, od.ToDate))
            {
                throw new InvalidOperationException("This OD is already ongoing and can no longer be approved or rejected.");
            }

            if (!string.Equals(od.HodStatus, "Pending", StringComparison.OrdinalIgnoreCase))
            {
                return (od, true);
            }

            od.HodStatus = status;
            await _context.SaveChangesAsync();
            return (od, false);
        }

        // Delete an OD application by ID

        public async Task<(bool success, string? error)> DeleteOdApplyAsync(int id)
        {
            var od = await _context.OdApplies.FindAsync(id);
            if (od == null) return (false, "OD not found.");

            // Students can only withdraw an OD while it is still pending —
            // once any staff (faculty) has acted on it, it can no longer be
            // cancelled from the student side.
            if (!string.Equals(od.FacultyStatus, "Pending", StringComparison.OrdinalIgnoreCase))
                return (false, "This OD has already been reviewed by staff and can no longer be cancelled.");

            _context.OdApplies.Remove(od);
            await _context.SaveChangesAsync();
            return (true, null);
        }

        // In OdApplyService.cs
        // In OdApplyService.cs
        public async Task UpdateCertificateAsync(OdApply od)
        {
            _context.OdApplies.Update(od);
            await _context.SaveChangesAsync();
        }

        // ── Per-member certificates (group OD safe) ──
        // Each (OdId, RegisterNumber) pair gets its own row, so one group
        // member uploading/replacing their certificate never touches another
        // member's certificate on the same OD.

        public async Task<OdCertificate> UploadMemberCertificateAsync(int odId, string registerNumber, string? winningStatus, string certUrl)
        {
            var reg = registerNumber.Trim();
            var existing = await _context.OdCertificates
                .FirstOrDefaultAsync(c => c.OdId == odId && c.RegisterNumber.ToLower() == reg.ToLower());

            if (existing != null)
            {
                existing.WinningStatus = winningStatus;
                existing.CertificatePhotoUrl = certUrl;
                existing.UploadedDate = DateTime.Now;
                await _context.SaveChangesAsync();
                return existing;
            }

            var cert = new OdCertificate
            {
                OdId = odId,
                RegisterNumber = reg,
                WinningStatus = winningStatus,
                CertificatePhotoUrl = certUrl
            };
            _context.OdCertificates.Add(cert);
            await _context.SaveChangesAsync();
            return cert;
        }

        public async Task<List<OdCertificate>> GetCertificatesForOdAsync(int odId)
        {
            return await _context.OdCertificates
                .Where(c => c.OdId == odId)
                .ToListAsync();
        }

        public async Task<OdCertificate?> VerifyMemberCertificateAsync(int odId, string registerNumber)
        {
            var reg = registerNumber.Trim();
            var cert = await _context.OdCertificates
                .FirstOrDefaultAsync(c => c.OdId == odId && c.RegisterNumber.ToLower() == reg.ToLower());
            if (cert == null) return null;

            cert.CertificateVerified = true;
            await _context.SaveChangesAsync();
            return cert;
        }

        // Bulk-attaches each OD's per-member certificates and previous missing certificate warnings in extra queries
        // (instead of one query per OD), then maps to the response DTO.
        public async Task<List<OdWithCertificatesDto>> AttachCertificatesAsync(List<OdApply> ods)
        {
            if (ods == null || ods.Count == 0)
                return new List<OdWithCertificatesDto>();

            var odIds = ods.Select(o => o.OdId).ToList();
            var allCerts = await _context.OdCertificates
                .AsNoTracking()
                .Where(c => odIds.Contains(c.OdId))
                .ToListAsync();
            var certsByOd = allCerts.GroupBy(c => c.OdId).ToDictionary(g => g.Key, g => g.ToList());

            var studentIds = ods.Select(o => o.StudentId).Distinct().ToList();

            // Collect all involved register numbers across all ODs to compute group member details & missing previous certs
            var allRegs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var groupRegsLower = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var od in ods)
            {
                if (!string.IsNullOrWhiteSpace(od.registerNumber))
                    allRegs.Add(od.registerNumber.Trim());
                if (od.IsGroupOd && !string.IsNullOrWhiteSpace(od.RegisterNumbers))
                {
                    foreach (var reg in ParseList(od.RegisterNumbers))
                    {
                        var clean = reg.Trim();
                        allRegs.Add(clean);
                        groupRegsLower.Add(clean.ToLower());
                    }
                }
            }

            var studentRows = studentIds.Count == 0
                ? new()
                : await _context.Students
                    .AsNoTracking()
                    .Where(s => studentIds.Contains(s.StudentId))
                    .Select(s => new { s.StudentId, s.Name, s.RegisterNumber, s.Department, s.Section, s.Year, s.Category })
                    .ToListAsync();

            var studentYears = studentRows.GroupBy(s => s.StudentId).ToDictionary(g => g.Key, g => g.First().Year);
            var studentCats = studentRows.GroupBy(s => s.StudentId).ToDictionary(g => g.Key, g => g.First().Category ?? "UG");
            var studentById = studentRows.GroupBy(s => s.StudentId).ToDictionary(g => g.Key, g => g.First());
            var studentByReg = studentRows
                .Where(s => !string.IsNullOrWhiteSpace(s.RegisterNumber))
                .GroupBy(s => s.RegisterNumber.Trim().ToLower())
                .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

            var missingMemberRegs = groupRegsLower.Where(r => !studentByReg.ContainsKey(r)).ToList();
            if (missingMemberRegs.Count > 0)
            {
                var extraMembers = await _context.Students
                    .AsNoTracking()
                    .Where(s => missingMemberRegs.Contains(s.RegisterNumber.ToLower()))
                    .Select(s => new { s.StudentId, s.Name, s.RegisterNumber, s.Department, s.Section, s.Year, s.Category })
                    .ToListAsync();

                foreach (var m in extraMembers)
                {
                    var key = (m.RegisterNumber ?? "").Trim().ToLower();
                    if (!string.IsNullOrEmpty(key) && !studentByReg.ContainsKey(key))
                    {
                        studentByReg[key] = m;
                    }
                }
            }

            var preloadedNames = studentByReg.ToDictionary(
                kvp => kvp.Key,
                kvp => kvp.Value.Name ?? "",
                StringComparer.OrdinalIgnoreCase);

            var allMissing = await GetMissingPreviousCertificatesInternalAsync(allRegs, null, preloadedNames);
            var missingByReg = allMissing
                .GroupBy(m => m.RegisterNumber.Trim().ToLower())
                .ToDictionary(g => g.Key, g => g.ToList());

            return ods.Select(od =>
            {
                var memberRegs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                if (!string.IsNullOrWhiteSpace(od.registerNumber))
                    memberRegs.Add(od.registerNumber.Trim().ToLower());

                var groupMemberSummaries = new List<GroupMemberSummaryDto>();
                if (od.IsGroupOd && !string.IsNullOrWhiteSpace(od.RegisterNumbers))
                {
                    var approved = ParseList(od.FacultyApprovedRegisterNumbers).Select(r => r.ToLower()).ToHashSet();
                    var rejected = ParseList(od.FacultyRejectedRegisterNumbers).Select(r => r.ToLower()).ToHashSet();
                    var hodAppr = ParseList(od.HodApprovedRegisterNumbers).Select(r => r.ToLower()).ToHashSet();
                    var seenMemberRegs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                    foreach (var reg in ParseList(od.RegisterNumbers))
                    {
                        var cleanReg = reg.Trim();
                        if (string.IsNullOrEmpty(cleanReg) || !seenMemberRegs.Add(cleanReg))
                            continue;

                        var rLower = cleanReg.ToLower();
                        if (!rejected.Contains(rLower) || hodAppr.Contains(rLower))
                        {
                            memberRegs.Add(rLower);
                        }

                        string memberFacultyStatus;
                        if (rejected.Contains(rLower))
                        {
                            memberFacultyStatus = "Rejected";
                        }
                        else if (approved.Contains(rLower))
                        {
                            memberFacultyStatus = "Approved";
                        }
                        else if (approved.Count == 0 && rejected.Count == 0 &&
                                 string.Equals(od.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                        {
                            memberFacultyStatus = "Approved";
                        }
                        else if (approved.Count == 0 && rejected.Count == 0 &&
                                 string.Equals(od.FacultyStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
                        {
                            memberFacultyStatus = "Rejected";
                        }
                        else
                        {
                            memberFacultyStatus = "Pending";
                        }

                        if (studentByReg.TryGetValue(rLower, out var ms))
                        {
                            groupMemberSummaries.Add(new GroupMemberSummaryDto
                            {
                                StudentId = ms.StudentId,
                                RegisterNumber = ms.RegisterNumber,
                                Name = ms.Name,
                                Department = ms.Department,
                                Section = ms.Section,
                                Year = ms.Year,
                                Category = ms.Category ?? "UG",
                                FacultyStatus = memberFacultyStatus
                            });
                        }
                        else
                        {
                            groupMemberSummaries.Add(new GroupMemberSummaryDto
                            {
                                StudentId = null,
                                RegisterNumber = cleanReg,
                                FacultyStatus = memberFacultyStatus
                            });
                        }
                    }
                }

                var approvedGroupMemberSummaries = groupMemberSummaries
                    .Where(m => string.Equals(m.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                    .ToList();

                var odMissingList = new List<MissingCertificateDto>();
                foreach (var reg in memberRegs)
                {
                    if (missingByReg.TryGetValue(reg, out var list))
                    {
                        foreach (var m in list)
                        {
                            if (m.OdId != od.OdId && !odMissingList.Any(x => x.OdId == m.OdId && x.RegisterNumber.Equals(m.RegisterNumber, StringComparison.OrdinalIgnoreCase)))
                            {
                                odMissingList.Add(m);
                            }
                        }
                    }
                }

                studentById.TryGetValue(od.StudentId, out var applicantRow);

                return new OdWithCertificatesDto
                {
                    OdId = od.OdId,
                    StudentId = od.StudentId,
                    StudentName = applicantRow?.Name ?? od.StudentName,
                    registerNumber = applicantRow?.RegisterNumber ?? od.registerNumber,
                    AppliedByName = applicantRow?.Name ?? od.StudentName,
                    AppliedByRegisterNumber = applicantRow?.RegisterNumber ?? od.registerNumber,
                    department = od.department,
                    Section = od.Section,
                    FromDate = od.FromDate,
                    ToDate = od.ToDate,
                    StartTime = od.StartTime,
                    EndTime = od.EndTime,
                    NumberOfDays = od.NumberOfDays,
                    Event = od.Event,
                    CompetitionType = od.CompetitionType,
                    CompetitionTypeId = od.CompetitionTypeId,
                    RequiresEventCoordinatorAck = od.RequiresEventCoordinatorAck,
                    EventCoordinatorStatus = od.EventCoordinatorStatus,
                    EventCoordinatorId = od.EventCoordinatorId,
                    EventCoordinatorName = od.EventCoordinatorName,
                    EventCoordinatorActionDate = od.EventCoordinatorActionDate,
                    EventCoordinatorRemarks = od.EventCoordinatorRemarks,
                    EventCoordinatorRejectedRegisterNumbers = od.EventCoordinatorRejectedRegisterNumbers,
                    EventCoordinatorMemberRemarks = od.EventCoordinatorMemberRemarks,
                    StaffOverrideUsed = od.StaffOverrideUsed,
                    StaffOverrideById = od.StaffOverrideById,
                    StaffOverrideByName = od.StaffOverrideByName,
                    StaffOverrideDate = od.StaffOverrideDate,
                    StaffOverrideReason = od.StaffOverrideReason,
                    Reason = od.Reason,
                    CollegeIndustry = od.CollegeIndustry,
                    Year = studentYears.TryGetValue(od.StudentId, out var yr) ? yr : (int?)null,
                    Category = studentCats.TryGetValue(od.StudentId, out var catVal) ? catVal : "UG",
                    AppliedDate = od.AppliedDate,
                    FacultyStatus = od.FacultyStatus,
                    HodStatus = od.HodStatus,
                    IsGroupOd = od.IsGroupOd,
                    GroupName = od.GroupName,
                    RegisterNumbers = od.RegisterNumbers,
                    FacultyRejectedRegisterNumbers = od.FacultyRejectedRegisterNumbers,
                    FacultyApprovedRegisterNumbers = od.FacultyApprovedRegisterNumbers,
                    HodApprovedRegisterNumbers = od.HodApprovedRegisterNumbers,
                    WinningStatus = od.WinningStatus,
                    CertificatePhotoUrl = od.CertificatePhotoUrl,
                    CertificateVerified = od.CertificateVerified,
                    IsOngoing = IsOdOngoing(od.FromDate, od.ToDate),
                    IsDateEdited = od.IsDateEdited,
                    DateEditedBy = od.DateEditedBy,
                    OriginalFromDate = od.OriginalFromDate,
                    OriginalToDate = od.OriginalToDate,
                    OriginalStartTime = od.OriginalStartTime,
                    OriginalEndTime = od.OriginalEndTime,
                    Certificates = certsByOd.TryGetValue(od.OdId, out var cList) ? cList : new List<OdCertificate>(),
                    MissingPreviousCertificates = odMissingList,
                    GroupMembers = groupMemberSummaries,
                    ApprovedGroupMembers = approvedGroupMemberSummaries
                };
            }).ToList();
        }

        public Task<List<MissingCertificateDto>> GetMissingPreviousCertificatesAsync(IEnumerable<string> registerNumbers, int? currentOdId = null)
        {
            return GetMissingPreviousCertificatesInternalAsync(registerNumbers, currentOdId, null);
        }

        private async Task<List<MissingCertificateDto>> GetMissingPreviousCertificatesInternalAsync(
            IEnumerable<string> registerNumbers,
            int? currentOdId,
            IReadOnlyDictionary<string, string>? preloadedNames)
        {
            var targets = registerNumbers
                .Where(r => !string.IsNullOrWhiteSpace(r))
                .Select(r => r.Trim().ToLower())
                .Distinct()
                .ToList();

            if (targets.Count == 0) return new List<MissingCertificateDto>();

            var today = DateTime.Today;
            var targetSet = targets.ToHashSet(StringComparer.OrdinalIgnoreCase);

            // Narrow DB query: only HOD-Approved ODs, avoiding huge IN parameter lists for large batches
            var baseMissingQuery = _context.OdApplies
                .AsNoTracking()
                .Where(o => o.HodStatus == "Approved" && (!currentOdId.HasValue || o.OdId != currentOdId.Value));

            if (targets.Count <= 40)
            {
                baseMissingQuery = baseMissingQuery.Where(o =>
                    o.IsGroupOd || (o.registerNumber != null && targets.Contains(o.registerNumber.ToLower())));
            }

            var candidateOds = await baseMissingQuery
                .Select(o => new
                {
                    o.OdId,
                    o.registerNumber,
                    o.StudentName,
                    o.Event,
                    o.FromDate,
                    o.ToDate,
                    o.CollegeIndustry,
                    o.IsGroupOd,
                    o.GroupName,
                    o.RegisterNumbers,
                    o.FacultyRejectedRegisterNumbers,
                    o.HodApprovedRegisterNumbers,
                    o.CertificatePhotoUrl
                })
                .ToListAsync();

            var completedOds = candidateOds.Where(o =>
                DateTime.TryParse(o.ToDate, out var to) && to.Date < today &&
                (targetSet.Contains((o.registerNumber ?? "").Trim().ToLower()) ||
                 (o.IsGroupOd && !string.IsNullOrWhiteSpace(o.RegisterNumbers) &&
                  ParseList(o.RegisterNumbers).Any(m => targetSet.Contains(m.ToLower())))))
                .ToList();

            if (completedOds.Count == 0) return new List<MissingCertificateDto>();

            var completedOdIds = completedOds.Select(o => o.OdId).ToList();

            // Fetch only OdId & RegisterNumber for uploaded certificates on these completed ODs
            var certsQuery = _context.OdCertificates
                .AsNoTracking()
                .Where(c => !string.IsNullOrEmpty(c.CertificatePhotoUrl));

            if (completedOdIds.Count <= 40)
            {
                certsQuery = certsQuery.Where(c => completedOdIds.Contains(c.OdId));
            }

            var certs = await certsQuery
                .Select(c => new { c.OdId, c.RegisterNumber })
                .ToListAsync();

            var completedIdSet = completedOdIds.ToHashSet();
            var certsByOdAndReg = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var c in certs)
            {
                if (completedIdSet.Contains(c.OdId) && !string.IsNullOrWhiteSpace(c.RegisterNumber))
                {
                    certsByOdAndReg.Add($"{c.OdId}_{c.RegisterNumber.Trim().ToLower()}");
                }
            }

            // Reuse preloaded names from AttachCertificatesAsync when available; only query DB for any missing registers
            var students = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var uncachedTargets = new List<string>();
            if (preloadedNames != null)
            {
                foreach (var t in targets)
                {
                    if (preloadedNames.TryGetValue(t, out var n))
                        students[t] = n;
                    else
                        uncachedTargets.Add(t);
                }
            }
            else
            {
                uncachedTargets.AddRange(targets);
            }

            if (uncachedTargets.Count > 0)
            {
                var fetchedNames = uncachedTargets.Count <= 40
                    ? await _context.Students
                        .AsNoTracking()
                        .Where(s => uncachedTargets.Contains(s.RegisterNumber.ToLower()))
                        .Select(s => new { s.RegisterNumber, s.Name })
                        .ToListAsync()
                    : await _context.Students
                        .AsNoTracking()
                        .Select(s => new { s.RegisterNumber, s.Name })
                        .ToListAsync();

                foreach (var s in fetchedNames)
                {
                    var key = (s.RegisterNumber ?? "").Trim().ToLower();
                    if (!string.IsNullOrEmpty(key) && targetSet.Contains(key))
                        students[key] = s.Name ?? "";
                }
            }

            var result = new List<MissingCertificateDto>();

            foreach (var target in targets)
            {
                students.TryGetValue(target, out var studentName);

                foreach (var od in completedOds)
                {
                    bool isApplicant = (od.registerNumber ?? "").Trim().ToLower() == target;
                    bool isGroupMember = false;

                    if (od.IsGroupOd && !string.IsNullOrWhiteSpace(od.RegisterNumbers))
                    {
                        var members = ParseList(od.RegisterNumbers).Select(m => m.ToLower()).ToList();
                        if (members.Contains(target))
                        {
                            var rejected = ParseList(od.FacultyRejectedRegisterNumbers).Select(m => m.ToLower()).ToList();
                            var hodApproved = ParseList(od.HodApprovedRegisterNumbers).Select(m => m.ToLower()).ToList();
                            bool isRejected = rejected.Contains(target) && !hodApproved.Contains(target);
                            if (!isRejected)
                            {
                                isGroupMember = true;
                            }
                        }
                    }

                    if (isApplicant || isGroupMember)
                    {
                        bool hasCert = certsByOdAndReg.Contains($"{od.OdId}_{target}");
                        if (!hasCert && !od.IsGroupOd && !string.IsNullOrEmpty(od.CertificatePhotoUrl) && isApplicant)
                        {
                            hasCert = true;
                        }

                        if (!hasCert)
                        {
                            result.Add(new MissingCertificateDto
                            {
                                OdId = od.OdId,
                                RegisterNumber = target.ToUpper(),
                                StudentName = !string.IsNullOrWhiteSpace(studentName) ? studentName : (isApplicant ? od.StudentName : ""),
                                EventName = od.Event,
                                FromDate = od.FromDate,
                                ToDate = od.ToDate,
                                CollegeName = od.CollegeIndustry,
                                IsGroupOd = od.IsGroupOd,
                                GroupName = od.GroupName
                            });
                        }
                    }
                }
            }

            return result
                .OrderByDescending(r => DateTime.TryParse(r.ToDate, out var d) ? d : DateTime.MinValue)
                .ToList();
        }

        // True once today is on/after the OD's own FromDate — covers an OD
        // currently in progress AND one whose dates are already fully over.
        // Mirrors the same rule enforced in HodController/StaffController
        // when blocking approve/reject once the decision window has begun
        // or passed with no action taken.
        private static bool IsOdOngoing(string? fromDateRaw, string? toDateRaw)
        {
            if (!DateTime.TryParse(fromDateRaw, out var from))
                return false;
            var today = DateTime.Today;
            return today >= from.Date;
        }

        // ── Group member per-register-number status ──

        private static List<string> ParseList(string? csv) =>
            (csv ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                       .Select(r => r.Trim())
                       .Where(r => r.Length > 0)
                       .ToList();

        private static string JoinList(List<string> list) => string.Join(",", list);

        // Confirms the given student's ACTUAL current Section (looked up from
        // the Students table) matches this staff's own Section — used to stop
        // a Section-B staff from rejecting/unrejecting a Section-A member on
        // a shared group OD, and vice versa.
        private async Task<bool> IsMemberInStaffSectionAsync(string registerNumber, int staffId)
        {
            var staff = await _context.Staffs
                .AsNoTracking()
                .Where(s => s.StaffId == staffId)
                .Select(s => new Staff
                {
                    StaffId = s.StaffId,
                    Department = s.Department,
                    Section = s.Section,
                    Year = s.Year,
                    Category = s.Category,
                    StaffRole = s.StaffRole,
                    IsActive = s.IsActive
                })
                .FirstOrDefaultAsync();
            if (staff == null || !staff.HasClassCoordinatorRole) return false;

            var staffDept = (staff.Department ?? "").Trim().ToLower();
            var staffSection = (staff.Section ?? "").Trim().ToLower();
            var staffCat = (staff.Category ?? "UG").Trim().ToLower();
            var regLower = (registerNumber ?? "").Trim().ToLower();

            var student = await _context.Students
                .AsNoTracking()
                .Where(s => s.RegisterNumber.ToLower() == regLower)
                .Select(s => new { s.Department, s.Section, s.Year, s.Category })
                .FirstOrDefaultAsync();
            if (student == null) return false;

            var studentDept = (student.Department ?? "").Trim().ToLower();
            var studentSection = (student.Section ?? "").Trim().ToLower();
            var studentCat = (student.Category ?? "UG").Trim().ToLower();

            if (!string.IsNullOrEmpty(staffDept) && studentDept != staffDept)
                return false;
            if (!string.IsNullOrEmpty(staffSection) && studentSection != staffSection)
                return false;
            if (staff.Year.HasValue && staff.Year.Value > 0 && student.Year != staff.Year.Value)
                return false;
            if (staffCat != studentCat)
                return false;

            return true;
        }

        public async Task<OdApply?> RejectGroupMemberAsync(int odId, string registerNumber, int staffId)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return null;

            if (!await IsMemberInStaffSectionAsync(registerNumber, staffId))
                throw new InvalidOperationException("This student is not in your class section — only their own class staff can reject them.");

            var rejected = ParseList(od.FacultyRejectedRegisterNumbers);
            if (!rejected.Any(r => r.Equals(registerNumber, StringComparison.OrdinalIgnoreCase)))
                rejected.Add(registerNumber);
            od.FacultyRejectedRegisterNumbers = JoinList(rejected);

            // If HOD had previously overridden this member, clear that override
            // since faculty is now actively re-rejecting it
            var hodApproved = ParseList(od.HodApprovedRegisterNumbers);
            hodApproved.RemoveAll(r => r.Equals(registerNumber, StringComparison.OrdinalIgnoreCase));
            od.HodApprovedRegisterNumbers = JoinList(hodApproved);

            // Also clear any prior approval for this member — a re-reject
            // should always win over a stale approval from earlier.
            var approved = ParseList(od.FacultyApprovedRegisterNumbers);
            approved.RemoveAll(r => r.Equals(registerNumber, StringComparison.OrdinalIgnoreCase));
            od.FacultyApprovedRegisterNumbers = JoinList(approved);

            await _context.SaveChangesAsync();
            return od;
        }

        public async Task<OdApply?> UnrejectGroupMemberAsync(int odId, string registerNumber, int staffId)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return null;

            if (!await IsMemberInStaffSectionAsync(registerNumber, staffId))
                throw new InvalidOperationException("This student is not in your class section — only their own class staff can undo their rejection.");

            var rejected = ParseList(od.FacultyRejectedRegisterNumbers);
            rejected.RemoveAll(r => r.Equals(registerNumber, StringComparison.OrdinalIgnoreCase));
            od.FacultyRejectedRegisterNumbers = JoinList(rejected);

            await _context.SaveChangesAsync();
            return od;
        }

        public async Task<OdApply?> HodOverrideGroupMemberAsync(int odId, string registerNumber)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return null;

            var hodApproved = ParseList(od.HodApprovedRegisterNumbers);
            if (!hodApproved.Any(r => r.Equals(registerNumber, StringComparison.OrdinalIgnoreCase)))
                hodApproved.Add(registerNumber);
            od.HodApprovedRegisterNumbers = JoinList(hodApproved);

            await _context.SaveChangesAsync();
            return od;
        }


        public async Task<OdApply?> AlterDaysAsync(int odId, string fromDate, string toDate, int numberOfDays, string? startTime = null, string? endTime = null, string? editedBy = null)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return null;

            // Allow altering while not yet fully approved by HOD
            if (string.Equals(od.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                return null;

            // Recompute days server-side to stay consistent — count only
            // published college working days, not raw calendar days.
            int computedDays = WorkingDaysCalendar.CountWorkingDays(fromDate, toDate);
            if (computedDays <= 0)
                computedDays = numberOfDays;

            // Save original date & time on first alteration
            if (!od.IsDateEdited)
            {
                od.OriginalFromDate = od.FromDate;
                od.OriginalToDate = od.ToDate;
                od.OriginalStartTime = od.StartTime;
                od.OriginalEndTime = od.EndTime;
            }

            od.IsDateEdited = true;
            od.DateEditedBy = !string.IsNullOrWhiteSpace(editedBy) ? editedBy : (string.Equals(od.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase) ? "HOD" : "Staff");

            od.FromDate = fromDate;
            od.ToDate = toDate;
            od.StartTime = startTime;
            od.EndTime = endTime;
            od.NumberOfDays = computedDays;

            await _context.SaveChangesAsync();
            return od;
        }

        // Student edits their own Group OD — only while nobody (faculty or
        // HOD) has made a decision on it yet.
        public async Task<(OdApply? od, string? error)> EditGroupOdAsync(int odId, EditGroupOdDto dto)
        {
            var od = await _context.OdApplies.FindAsync(odId);
            if (od == null) return (null, "OD not found.");

            // Approved applications cannot be edited (blocked once approved by either Faculty or HOD)
            if (string.Equals(od.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(od.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
            {
                return (null, "This OD has already been approved and cannot be edited.");
            }

            if (string.IsNullOrWhiteSpace(dto.FromDate) || string.IsNullOrWhiteSpace(dto.ToDate))
                return (null, "From Date and To Date are required.");

            var dateError = WorkingDaysCalendar.ValidateRange(dto.FromDate, dto.ToDate);
            if (dateError != null)
                return (null, dateError);

            List<string> memberList = new();
            if (od.IsGroupOd)
            {
                memberList = (dto.RegisterNumbers ?? "")
                    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .Select(r => r.ToUpperInvariant())
                    .Distinct()
                    .ToList();

                if (memberList.Count < 2)
                    return (null, "A Group OD needs at least 2 members.");

                var allStudents = await _context.Students.ToListAsync();
                var validRegNumbers = allStudents
                    .Select(s => s.RegisterNumber.ToUpper())
                    .ToList();
                var invalidMembers = memberList.Where(r => !validRegNumbers.Contains(r)).ToList();
                if (invalidMembers.Count > 0)
                    return (null, $"No user found for: {string.Join(", ", invalidMembers)}");

                var deactivated = allStudents
                    .FirstOrDefault(s => memberList.Contains(s.RegisterNumber.ToUpper()) && !s.IsActive);
                if (deactivated != null)
                    return (null, $"The student with register number {deactivated.RegisterNumber} has been deactivated by their class advisor and cannot be added to the Group OD.");
            }

            int computedDays = WorkingDaysCalendar.CountWorkingDays(dto.FromDate, dto.ToDate);
            if (computedDays <= 0)
                computedDays = dto.NumberOfDays;

            od.FromDate = dto.FromDate;
            od.ToDate = dto.ToDate;
            if (!string.IsNullOrWhiteSpace(dto.StartTime)) od.StartTime = dto.StartTime;
            if (!string.IsNullOrWhiteSpace(dto.EndTime)) od.EndTime = dto.EndTime;
            od.NumberOfDays = computedDays;
            if (!string.IsNullOrWhiteSpace(dto.Event)) od.Event = dto.Event;
            if (!string.IsNullOrWhiteSpace(dto.CompetitionType)) od.CompetitionType = dto.CompetitionType;
            if (!string.IsNullOrWhiteSpace(dto.Reason)) od.Reason = dto.Reason;
            if (!string.IsNullOrWhiteSpace(dto.CollegeIndustry)) od.CollegeIndustry = dto.CollegeIndustry;

            if (od.IsGroupOd)
            {
                if (!string.IsNullOrWhiteSpace(dto.GroupName)) od.GroupName = dto.GroupName;
                if (memberList.Count > 0) od.RegisterNumbers = string.Join(",", memberList);
            }

            // Reset status back to Pending when edited so staff & HOD can re-evaluate
            od.FacultyStatus = "Pending";
            od.HodStatus = "Pending";
            od.FacultyRejectedRegisterNumbers = null;
            od.FacultyApprovedRegisterNumbers = null;
            od.HodApprovedRegisterNumbers = null;
            od.EventCoordinatorActionDate = null;
            od.EventCoordinatorRemarks = null;
            od.StaffOverrideUsed = false;
            od.StaffOverrideById = null;
            od.StaffOverrideByName = null;
            od.StaffOverrideDate = null;
            od.StaffOverrideReason = null;
            od.HodEmailSent = false;

            await ApplyCompetitionRoutingAsync(
                od,
                dto.CompetitionTypeId ?? (string.IsNullOrWhiteSpace(dto.CompetitionType) ? null : od.CompetitionTypeId),
                dto.CompetitionType ?? od.CompetitionType,
                dto.IsOtherEvent);

            await _context.SaveChangesAsync();
            return (od, null);
        }

        // ── Analytics OD Student / Report Search ───────────────────────────────
        public async Task<List<OdReportSearchResultDto>> SearchOdReportsAsync(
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
            string? category = null)
        {
            IQueryable<OdApply> query = _context.OdApplies.AsNoTracking();

            if (!string.IsNullOrWhiteSpace(department))
            {
                var deptFilter = department.Trim().ToLower();
                query = query.Where(o => o.IsGroupOd || (o.department != null && o.department.Trim().ToLower() == deptFilter));
            }

            if (competitionTypeId.HasValue)
            {
                query = query.Where(o => o.RequiresEventCoordinatorAck
                    && o.CompetitionTypeId == competitionTypeId.Value
                    && o.EventCoordinatorStatus != null
                    && o.EventCoordinatorStatus != "Not Assigned");
            }

            if (!string.IsNullOrWhiteSpace(odType) && !odType.Equals("All", StringComparison.OrdinalIgnoreCase))
            {
                var isGroup = odType.Contains("group", StringComparison.OrdinalIgnoreCase);
                query = query.Where(o => o.IsGroupOd == isGroup);
            }

            if (!string.IsNullOrWhiteSpace(eventName))
            {
                var ev = eventName.Trim().ToLower();
                query = query.Where(o => o.Event != null && o.Event.ToLower().Contains(ev));
            }

            if (!string.IsNullOrWhiteSpace(collegeName))
            {
                var col = collegeName.Trim().ToLower();
                query = query.Where(o => o.CollegeIndustry != null && o.CollegeIndustry.ToLower().Contains(col));
            }

            if (!string.IsNullOrWhiteSpace(startDate))
            {
                var sDate = startDate.Trim();
                query = query.Where(o => (o.ToDate != null && string.Compare(o.ToDate, sDate) >= 0) || (o.FromDate != null && string.Compare(o.FromDate, sDate) >= 0));
            }

            if (!string.IsNullOrWhiteSpace(endDate))
            {
                var eDate = endDate.Trim();
                query = query.Where(o => (o.FromDate != null && string.Compare(o.FromDate, eDate) <= 0));
            }

            var candidateOds = await query.OrderByDescending(o => o.AppliedDate).ToListAsync();
            if (candidateOds.Count == 0)
                return new List<OdReportSearchResultDto>();

            // Fast student lookups (only required columns, no Password/DOB)
            var allStudents = await _context.Students
                .AsNoTracking()
                .Select(s => new Student
                {
                    StudentId = s.StudentId,
                    Name = s.Name,
                    RegisterNumber = s.RegisterNumber,
                    Department = s.Department,
                    Category = s.Category,
                    Year = s.Year,
                    Section = s.Section
                })
                .ToListAsync();
            var studentById = allStudents.ToDictionary(s => s.StudentId);
            var studentByReg = allStudents
                .GroupBy(s => (s.RegisterNumber ?? "").Trim().ToLower())
                .Where(g => !string.IsNullOrEmpty(g.Key))
                .ToDictionary(g => g.Key, g => g.First());

            // Fetch certificates for all candidate ODs without large SQL IN parameter lists
            var candidateOdIds = candidateOds.Select(o => o.OdId).ToList();
            var candidateIdSet = candidateOdIds.ToHashSet();
            var allOdCerts = candidateOdIds.Count <= 40
                ? await _context.OdCertificates.AsNoTracking()
                    .Where(c => candidateOdIds.Contains(c.OdId))
                    .ToListAsync()
                : (await _context.OdCertificates.AsNoTracking().ToListAsync())
                    .Where(c => candidateIdSet.Contains(c.OdId))
                    .ToList();
            var certsByOd = allOdCerts.GroupBy(c => c.OdId).ToDictionary(g => g.Key, g => g.ToList());

            var targetDept = !string.IsNullOrWhiteSpace(department) ? department.Trim().ToLower() : null;
            var targetStudentName = !string.IsNullOrWhiteSpace(studentName) ? studentName.Trim().ToLower() : null;
            var targetRegNo = !string.IsNullOrWhiteSpace(registerNumber) ? registerNumber.Trim().ToLower() : null;
            var targetClassStr = !string.IsNullOrWhiteSpace(classYearSection) ? classYearSection.Trim().ToLower() : null;
            var targetCert = !string.IsNullOrWhiteSpace(certification) && !certification.Equals("All", StringComparison.OrdinalIgnoreCase)
                ? certification.Trim()
                : null;

            List<string> classTokens = new();
            if (!string.IsNullOrWhiteSpace(targetClassStr))
            {
                classTokens = targetClassStr
                    .Split(new[] { ' ', ',', '/', '-', '_' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                    .ToList();
            }

            var results = new List<OdReportSearchResultDto>();

            foreach (var od in candidateOds)
            {
                studentById.TryGetValue(od.StudentId, out var applicant);
                if (applicant == null && !string.IsNullOrWhiteSpace(od.registerNumber))
                {
                    studentByReg.TryGetValue(od.registerNumber.Trim().ToLower(), out applicant);
                }

                var associatedStudents = new List<Student>();
                if (applicant != null) associatedStudents.Add(applicant);

                var memberRegs = ParseList(od.RegisterNumbers);
                foreach (var reg in memberRegs)
                {
                    if (studentByReg.TryGetValue(reg.ToLower(), out var memberStudent))
                    {
                        if (!associatedStudents.Any(s => s.StudentId == memberStudent.StudentId))
                            associatedStudents.Add(memberStudent);
                    }
                }

                // 1. Department Scope Filter
                if (targetDept != null)
                {
                    bool deptMatch = (od.department != null && od.department.Trim().ToLower().Contains(targetDept))
                        || associatedStudents.Any(s => (s.Department ?? "").Trim().ToLower().Contains(targetDept));

                    if (!deptMatch) continue;
                }

                // Explicit Year Filter (Staff automatic restriction)
                if (year.HasValue && year.Value > 0)
                {
                    bool yearMatch = (applicant != null && applicant.Year == year.Value)
                        || associatedStudents.Any(s => s.Year == year.Value);

                    if (!yearMatch) continue;
                }

                // Explicit Section Filter (Staff automatic restriction)
                if (!string.IsNullOrWhiteSpace(section))
                {
                    var targetSec = NormalizeSectionString(section);
                    bool sectionMatch = (applicant != null && NormalizeSectionString(applicant.Section) == targetSec)
                        || NormalizeSectionString(od.Section) == targetSec
                        || associatedStudents.Any(s => NormalizeSectionString(s.Section) == targetSec);

                    if (!sectionMatch) continue;
                }

                // Explicit Category Filter (UG/PG isolation for Class Coordinator)
                if (!string.IsNullOrWhiteSpace(category) && !category.Equals("All", StringComparison.OrdinalIgnoreCase))
                {
                    var targetCategory = category.Trim().ToLower();
                    bool categoryMatch = associatedStudents.Any(s => (s.Category ?? "UG").Trim().ToLower() == targetCategory);
                    if (!categoryMatch) continue;
                }

                // 2. Student Name Filter
                if (targetStudentName != null)
                {
                    bool nameMatch = (od.StudentName != null && od.StudentName.ToLower().Contains(targetStudentName))
                        || associatedStudents.Any(s => (s.Name ?? "").ToLower().Contains(targetStudentName));

                    if (!nameMatch) continue;
                }

                // 3. Register Number Filter
                if (targetRegNo != null)
                {
                    bool regMatch = (od.registerNumber != null && od.registerNumber.ToLower().Contains(targetRegNo))
                        || (od.RegisterNumbers != null && od.RegisterNumbers.ToLower().Contains(targetRegNo))
                        || associatedStudents.Any(s => (s.RegisterNumber ?? "").ToLower().Contains(targetRegNo));

                    if (!regMatch) continue;
                }

                // 4. Class / Year / Section Filter
                if (classTokens.Count > 0)
                {
                    bool classMatch = false;
                    var candidateDescriptors = new List<(string Dept, int Year, string Section)>();

                    if (applicant != null)
                    {
                        candidateDescriptors.Add((applicant.Department ?? "", applicant.Year, applicant.Section ?? ""));
                    }
                    else
                    {
                        candidateDescriptors.Add((od.department ?? "", 0, od.Section ?? ""));
                    }

                    foreach (var m in associatedStudents)
                    {
                        if (applicant == null || m.StudentId != applicant.StudentId)
                        {
                            candidateDescriptors.Add((m.Department ?? "", m.Year, m.Section ?? ""));
                        }
                    }

                    foreach (var desc in candidateDescriptors)
                    {
                        var dDept = desc.Dept.ToLower();
                        var dSec = NormalizeSectionString(desc.Section);
                        var dYear = desc.Year;
                        var dYearStr = dYear > 0 ? dYear.ToString() : "";
                        var dYearRoman = dYear == 1 ? "i" : dYear == 2 ? "ii" : dYear == 3 ? "iii" : dYear == 4 ? "iv" : "";

                        bool allTokensMatch = true;
                        foreach (var token in classTokens)
                        {
                            var t = token.ToLower();
                            if (t == "year" || t == "sec" || t == "section" || t == "class" || t == "std" || t == "b.sc" || t == "bsc" || t == "b.e" || t == "be" || t == "b.tech")
                            {
                                continue;
                            }

                            bool tokenMatch = false;
                            if (t == dYearStr || t == $"{dYearStr}st" || t == $"{dYearStr}nd" || t == $"{dYearStr}rd" || t == $"{dYearStr}th" || (!string.IsNullOrEmpty(dYearRoman) && t == dYearRoman))
                            {
                                tokenMatch = true;
                            }
                            else if (t == dSec || NormalizeSectionString(t) == dSec)
                            {
                                tokenMatch = true;
                            }
                            else if (dDept.Contains(t) || t.Contains(dDept))
                            {
                                tokenMatch = true;
                            }

                            if (!tokenMatch)
                            {
                                allTokensMatch = false;
                                break;
                            }
                        }

                        if (allTokensMatch)
                        {
                            classMatch = true;
                            break;
                        }
                    }

                    if (!classMatch) continue;
                }

                // 5. Build Group Member Info & Certificate Data
                certsByOd.TryGetValue(od.OdId, out var odCerts);
                odCerts ??= new List<OdCertificate>();

                var memberInfoList = new List<GroupMemberInfoDto>();
                var applicantReg = (applicant?.RegisterNumber ?? od.registerNumber ?? "").Trim();
                var applicantCert = odCerts.FirstOrDefault(c => c.RegisterNumber.Equals(applicantReg, StringComparison.OrdinalIgnoreCase));

                string soloCertStatus = !string.IsNullOrWhiteSpace(applicantCert?.WinningStatus)
                    ? applicantCert.WinningStatus.Trim()
                    : (!string.IsNullOrWhiteSpace(od.WinningStatus) ? od.WinningStatus.Trim() : (applicantCert != null || !string.IsNullOrWhiteSpace(od.CertificatePhotoUrl) ? "Submitted" : "Not Submitted"));

                bool soloHasCert = (applicantCert != null && !string.IsNullOrWhiteSpace(applicantCert.CertificatePhotoUrl)) || !string.IsNullOrWhiteSpace(od.CertificatePhotoUrl);
                bool soloCertVerified = applicantCert?.CertificateVerified ?? false;

                if (od.IsGroupOd)
                {
                    var allGroupRegs = new List<string>();
                    if (!string.IsNullOrWhiteSpace(applicantReg))
                        allGroupRegs.Add(applicantReg);
                    foreach (var r in memberRegs)
                    {
                        if (!allGroupRegs.Any(x => x.Equals(r, StringComparison.OrdinalIgnoreCase)))
                            allGroupRegs.Add(r);
                    }

                    foreach (var r in allGroupRegs)
                    {
                        var mCert = odCerts.FirstOrDefault(c => c.RegisterNumber.Equals(r, StringComparison.OrdinalIgnoreCase));
                        string mCertStatus = !string.IsNullOrWhiteSpace(mCert?.WinningStatus)
                            ? mCert.WinningStatus.Trim()
                            : (r.Equals(applicantReg, StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(od.WinningStatus) ? od.WinningStatus.Trim() : (mCert != null ? "Submitted" : "Not Submitted"));

                        bool mHasCert = (mCert != null && !string.IsNullOrWhiteSpace(mCert.CertificatePhotoUrl)) || (r.Equals(applicantReg, StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(od.CertificatePhotoUrl));
                        bool mCertVerified = mCert?.CertificateVerified ?? false;

                        if (studentByReg.TryGetValue(r.ToLower(), out var sObj))
                        {
                            memberInfoList.Add(new GroupMemberInfoDto
                            {
                                StudentName = sObj.Name ?? "",
                                RegisterNumber = sObj.RegisterNumber ?? "",
                                Department = sObj.Department ?? "",
                                Year = sObj.Year,
                                Section = sObj.Section ?? "",
                                CertificationStatus = mCertStatus,
                                HasCertificate = mHasCert,
                                CertificateVerified = mCertVerified
                            });
                        }
                        else
                        {
                            memberInfoList.Add(new GroupMemberInfoDto
                            {
                                StudentName = r.Equals(od.registerNumber, StringComparison.OrdinalIgnoreCase) ? (od.StudentName ?? "") : "",
                                RegisterNumber = r,
                                Department = od.department ?? "",
                                Section = od.Section ?? "",
                                CertificationStatus = mCertStatus,
                                HasCertificate = mHasCert,
                                CertificateVerified = mCertVerified
                            });
                        }
                    }
                }

                // Determine primary / overall Certification Status for this OD
                string overallCertStatus = soloCertStatus;
                if (od.IsGroupOd && memberInfoList.Count > 0)
                {
                    var memberStatuses = memberInfoList
                        .Select(m => m.CertificationStatus)
                        .Where(s => !string.IsNullOrWhiteSpace(s) && !s.Equals("Not Submitted", StringComparison.OrdinalIgnoreCase))
                        .Distinct()
                        .ToList();

                    if (memberStatuses.Count > 0)
                    {
                        overallCertStatus = string.Join(", ", memberStatuses);
                    }
                }

                // 6. Certification Filter Check
                if (targetCert != null)
                {
                    bool certMatch = MatchesCertification(overallCertStatus, targetCert)
                        || MatchesCertification(soloCertStatus, targetCert)
                        || memberInfoList.Any(m => MatchesCertification(m.CertificationStatus, targetCert));

                    if (!certMatch) continue;
                }

                // Determine overall status
                string overallStatus = "Pending";
                if (string.Equals(od.HodStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                {
                    overallStatus = "Approved";
                }
                else if (string.Equals(od.HodStatus, "Rejected", StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(od.FacultyStatus, "Rejected", StringComparison.OrdinalIgnoreCase))
                {
                    overallStatus = "Rejected";
                }
                else if (string.Equals(od.FacultyStatus, "Approved", StringComparison.OrdinalIgnoreCase))
                {
                    overallStatus = "Faculty Approved";
                }

                results.Add(new OdReportSearchResultDto
                {
                    OdId = od.OdId,
                    StudentId = od.StudentId,
                    StudentName = applicant?.Name ?? od.StudentName ?? "",
                    RegisterNumber = applicant?.RegisterNumber ?? od.registerNumber ?? "",
                    ClassName = applicant?.Department ?? od.department ?? "",
                    Year = applicant?.Year,
                    Section = applicant?.Section ?? od.Section ?? "",
                    EventName = od.Event ?? "",
                    CollegeName = od.CollegeIndustry ?? "",
                    OdType = od.IsGroupOd ? "Group OD" : "Solo OD",
                    IsGroupOd = od.IsGroupOd,
                    GroupName = od.GroupName,
                    RegisterNumbers = od.RegisterNumbers,
                    Members = memberInfoList,
                    FromDate = od.FromDate ?? "",
                    ToDate = od.ToDate ?? "",
                    StartTime = od.StartTime,
                    EndTime = od.EndTime,
                    NumberOfDays = od.NumberOfDays,
                    AppliedDate = od.AppliedDate,
                    FacultyStatus = od.FacultyStatus,
                    HodStatus = od.HodStatus,
                    OverallStatus = overallStatus,
                    Reason = od.Reason,
                    CompetitionType = od.CompetitionType,
                    CertificationStatus = overallCertStatus,
                    HasCertificate = soloHasCert || memberInfoList.Any(m => m.HasCertificate),
                    CertificateVerified = soloCertVerified || memberInfoList.Any(m => m.CertificateVerified)
                });
            }

            return results;
        }

        private static bool MatchesCertification(string? status, string targetCert)
        {
            if (string.IsNullOrWhiteSpace(status) || status.Equals("Not Submitted", StringComparison.OrdinalIgnoreCase))
                return false;

            var s = status.Trim().ToLowerInvariant();
            var t = targetCert.Trim().ToLowerInvariant();

            if (t.Contains("1st") || t.Contains("first"))
                return s.Contains("1st") || s.Contains("first");
            if (t.Contains("2nd") || t.Contains("second"))
                return s.Contains("2nd") || s.Contains("second");
            if (t.Contains("3rd") || t.Contains("third"))
                return s.Contains("3rd") || s.Contains("third");
            if (t.Contains("participat"))
                return s.Contains("participat");
            if (t.Equals("other", StringComparison.OrdinalIgnoreCase))
                return !s.Contains("1st") && !s.Contains("first") && !s.Contains("2nd") && !s.Contains("second") && !s.Contains("3rd") && !s.Contains("third") && !s.Contains("participat") && !s.Equals("not submitted", StringComparison.OrdinalIgnoreCase);

            return s.Contains(t);
        }

        // ── Real Excel (.xlsx) Export ─────────────────────────────────────────
        public async Task<byte[]> GenerateOdReportExcelAsync(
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
            string? category = null)
        {
            var data = await SearchOdReportsAsync(department, studentName, registerNumber, classYearSection, eventName, collegeName, odType, certification, startDate, endDate, year, section, competitionTypeId, category);

            using var workbook = new ClosedXML.Excel.XLWorkbook();
            var ws = workbook.Worksheets.Add("OD Report");

            // 1. Institution Letterhead Banner
            ws.Range("A1:T1").Merge();
            var titleCell = ws.Cell("A1");
            titleCell.Value = "NANDHA ARTS AND SCIENCE COLLEGE (AUTONOMOUS)";
            titleCell.Style.Font.Bold = true;
            titleCell.Style.Font.FontSize = 14;
            titleCell.Style.Font.FontColor = ClosedXML.Excel.XLColor.White;
            titleCell.Style.Fill.BackgroundColor = ClosedXML.Excel.XLColor.FromHtml("#107C41"); // Excel Green
            titleCell.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            titleCell.Style.Alignment.Vertical = ClosedXML.Excel.XLAlignmentVerticalValues.Center;
            ws.Row(1).Height = 28;

            ws.Range("A2:T2").Merge();
            var subTitleCell = ws.Cell("A2");
            subTitleCell.Value = "ON DUTY (OD) STUDENT PARTICIPATION & STATUS REPORT";
            subTitleCell.Style.Font.Bold = true;
            subTitleCell.Style.Font.FontSize = 11;
            subTitleCell.Style.Font.FontColor = ClosedXML.Excel.XLColor.FromHtml("#0F172A");
            subTitleCell.Style.Fill.BackgroundColor = ClosedXML.Excel.XLColor.FromHtml("#E8F5E9");
            subTitleCell.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            subTitleCell.Style.Alignment.Vertical = ClosedXML.Excel.XLAlignmentVerticalValues.Center;
            ws.Row(2).Height = 22;

            // 2. Metadata / Filter Summary
            ws.Range("A3:T3").Merge();
            var metaCell = ws.Cell("A3");
            var filterParts = new List<string>();
            filterParts.Add($"Department: {department ?? "All"}");
            if (year.HasValue && year.Value > 0) filterParts.Add($"Year: {year.Value}");
            if (!string.IsNullOrWhiteSpace(section)) filterParts.Add($"Section: {section.Trim().ToUpperInvariant()}");
            if (!string.IsNullOrWhiteSpace(studentName)) filterParts.Add($"Student: {studentName}");
            if (!string.IsNullOrWhiteSpace(registerNumber)) filterParts.Add($"Reg No: {registerNumber}");
            if (!string.IsNullOrWhiteSpace(classYearSection)) filterParts.Add($"Class: {classYearSection}");
            if (!string.IsNullOrWhiteSpace(eventName)) filterParts.Add($"Event: {eventName}");
            if (!string.IsNullOrWhiteSpace(collegeName)) filterParts.Add($"College: {collegeName}");
            if (!string.IsNullOrWhiteSpace(odType) && !odType.Equals("All", StringComparison.OrdinalIgnoreCase)) filterParts.Add($"OD Type: {odType}");
            if (!string.IsNullOrWhiteSpace(certification) && !certification.Equals("All", StringComparison.OrdinalIgnoreCase)) filterParts.Add($"Certification: {certification}");
            if (!string.IsNullOrWhiteSpace(startDate) || !string.IsNullOrWhiteSpace(endDate)) filterParts.Add($"Date: {startDate ?? "Start"} to {endDate ?? "End"}");
            filterParts.Add($"Total Records: {data.Count}");
            filterParts.Add($"Generated: {DateTime.Now:yyyy-MM-dd HH:mm}");

            metaCell.Value = string.Join("  |  ", filterParts);
            metaCell.Style.Font.FontSize = 9.5;
            metaCell.Style.Font.Italic = true;
            metaCell.Style.Font.FontColor = ClosedXML.Excel.XLColor.FromHtml("#475569");
            metaCell.Style.Fill.BackgroundColor = ClosedXML.Excel.XLColor.FromHtml("#F1F5F9");
            metaCell.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            metaCell.Style.Alignment.Vertical = ClosedXML.Excel.XLAlignmentVerticalValues.Center;
            ws.Row(3).Height = 20;

            ws.Row(4).Height = 8; // Spacer

            // 3. Table Headers (Row 5)
            string[] headers = new[]
            {
                "#", "Student Name", "Register No", "Department / Class", "Year", "Section",
                "Event Name", "Competition Type", "College / Industry", "OD Type", "Group Name / Members",
                "From Date", "To Date", "Time", "Days", "Applied Date",
                "Staff Status", "HOD Status", "Overall Status", "Certification Status"
            };

            for (int c = 0; c < headers.Length; c++)
            {
                var cell = ws.Cell(5, c + 1);
                cell.Value = headers[c];
                cell.Style.Font.Bold = true;
                cell.Style.Font.FontSize = 10;
                cell.Style.Font.FontColor = ClosedXML.Excel.XLColor.White;
                cell.Style.Fill.BackgroundColor = ClosedXML.Excel.XLColor.FromHtml("#107C41");
                cell.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
                cell.Style.Alignment.Vertical = ClosedXML.Excel.XLAlignmentVerticalValues.Center;
                cell.Style.Border.OutsideBorder = ClosedXML.Excel.XLBorderStyleValues.Thin;
                cell.Style.Border.OutsideBorderColor = ClosedXML.Excel.XLColor.FromHtml("#0B5C30");
            }
            ws.Row(5).Height = 26;

            // 4. Data Rows
            int currentRow = 6;
            for (int i = 0; i < data.Count; i++)
            {
                var item = data[i];
                var isEven = (i % 2 == 1);
                var rowBg = isEven ? ClosedXML.Excel.XLColor.FromHtml("#F8FAFC") : ClosedXML.Excel.XLColor.White;

                string timeSpan = !string.IsNullOrWhiteSpace(item.StartTime)
                    ? $"{item.StartTime}{(!string.IsNullOrWhiteSpace(item.EndTime) ? " - " + item.EndTime : "")}"
                    : "Full Day";

                string membersSummary = "";
                if (item.IsGroupOd && item.Members.Count > 0)
                {
                    membersSummary = $"{item.GroupName ?? "Group"} ({item.Members.Count} members: {string.Join(", ", item.Members.Select(m => $"{m.RegisterNumber} - {m.StudentName}"))})";
                }

                ws.Cell(currentRow, 1).Value = i + 1;
                ws.Cell(currentRow, 2).Value = item.StudentName;
                ws.Cell(currentRow, 3).Value = item.RegisterNumber;
                ws.Cell(currentRow, 4).Value = item.ClassName;
                ws.Cell(currentRow, 5).Value = item.Year?.ToString() ?? "-";
                ws.Cell(currentRow, 6).Value = item.Section;
                ws.Cell(currentRow, 7).Value = item.EventName;
                ws.Cell(currentRow, 8).Value = item.CompetitionType ?? "-";
                ws.Cell(currentRow, 9).Value = item.CollegeName;
                ws.Cell(currentRow, 10).Value = item.OdType;
                ws.Cell(currentRow, 11).Value = membersSummary;
                ws.Cell(currentRow, 12).Value = item.FromDate;
                ws.Cell(currentRow, 13).Value = item.ToDate;
                ws.Cell(currentRow, 14).Value = timeSpan;
                ws.Cell(currentRow, 15).Value = item.NumberOfDays;
                ws.Cell(currentRow, 16).Value = item.AppliedDate.ToString("yyyy-MM-dd HH:mm");
                ws.Cell(currentRow, 17).Value = item.FacultyStatus;
                ws.Cell(currentRow, 18).Value = item.HodStatus;
                ws.Cell(currentRow, 19).Value = item.OverallStatus;
                ws.Cell(currentRow, 20).Value = item.CertificationStatus;

                // Center align specific columns
                int[] centerCols = new[] { 1, 3, 5, 6, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20 };
                foreach (var colIdx in centerCols)
                {
                    ws.Cell(currentRow, colIdx).Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
                }

                for (int c = 1; c <= 20; c++)
                {
                    var cell = ws.Cell(currentRow, c);
                    cell.Style.Fill.BackgroundColor = rowBg;
                    cell.Style.Font.FontSize = 9.5;
                    cell.Style.Border.OutsideBorder = ClosedXML.Excel.XLBorderStyleValues.Thin;
                    cell.Style.Border.OutsideBorderColor = ClosedXML.Excel.XLColor.FromHtml("#E2E8F0");
                    cell.Style.Alignment.Vertical = ClosedXML.Excel.XLAlignmentVerticalValues.Center;
                }

                ws.Row(currentRow).Height = 22;
                currentRow++;
            }

            // Freeze header row
            ws.SheetView.FreezeRows(5);

            // Set AutoFilter if data present
            if (data.Count > 0)
            {
                ws.Range(5, 1, currentRow - 1, 20).SetAutoFilter();
            }

            // Adjust Column Widths
            ws.Columns(1, 20).AdjustToContents();
            foreach (var col in ws.Columns(1, 20))
            {
                if (col.Width < 12) col.Width = 12;
                if (col.Width > 45) col.Width = 45;
            }

            // Signature block at bottom
            int sigRow = currentRow + 3;
            ws.Range(sigRow, 2, sigRow, 4).Merge();
            var sig1 = ws.Cell(sigRow, 2);
            sig1.Value = "Class In-Charge / Staff Advisor";
            sig1.Style.Font.Bold = true;
            sig1.Style.Font.FontSize = 10;
            sig1.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            sig1.Style.Border.TopBorder = ClosedXML.Excel.XLBorderStyleValues.Dashed;

            ws.Range(sigRow, 9, sigRow, 11).Merge();
            var sig2 = ws.Cell(sigRow, 9);
            sig2.Value = "Head of Department (HOD)";
            sig2.Style.Font.Bold = true;
            sig2.Style.Font.FontSize = 10;
            sig2.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            sig2.Style.Border.TopBorder = ClosedXML.Excel.XLBorderStyleValues.Dashed;

            ws.Range(sigRow, 16, sigRow, 18).Merge();
            var sig3 = ws.Cell(sigRow, 16);
            sig3.Value = "Principal / Authority";
            sig3.Style.Font.Bold = true;
            sig3.Style.Font.FontSize = 10;
            sig3.Style.Alignment.Horizontal = ClosedXML.Excel.XLAlignmentHorizontalValues.Center;
            sig3.Style.Border.TopBorder = ClosedXML.Excel.XLBorderStyleValues.Dashed;

            using var ms = new MemoryStream();
            workbook.SaveAs(ms);
            return ms.ToArray();
        }

        private static string NormalizeSectionString(string? sec)
        {
            if (string.IsNullOrWhiteSpace(sec)) return "";
            var s = sec.Trim().ToLower();
            if (s.StartsWith("section ")) s = s.Substring(8).Trim();
            else if (s.StartsWith("class ")) s = s.Substring(6).Trim();
            else if (s.StartsWith("sec ")) s = s.Substring(4).Trim();
            return s;
        }
    }
}