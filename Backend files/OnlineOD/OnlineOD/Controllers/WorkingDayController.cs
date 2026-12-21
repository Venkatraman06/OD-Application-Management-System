using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Data;
using OnlineOD.Models;
using OnlineOD.Service;
using System.Security.Claims;

namespace OnlineOD.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class WorkingDayController : ControllerBase
    {
        private readonly ApplicationDbContext _context;

        public WorkingDayController(ApplicationDbContext context)
        {
            _context = context;
        }

        // GET /api/WorkingDay?dept=...&year=...&section=...&course=...&category=...
        // Returns the current effective working-days list, override rows,
        // and configured special days (Holidays / Examinations) scoped to user/role.
        [AllowAnonymous]
        [HttpGet]
        public async Task<IActionResult> GetAll([FromQuery] string? dept, [FromQuery] int? year, [FromQuery] string? section, [FromQuery] string? course, [FromQuery] string? category)
        {
            var cleanDept = string.IsNullOrWhiteSpace(dept) ? null : dept.Trim();
            var cleanSec = string.IsNullOrWhiteSpace(section) || section.Equals("All", StringComparison.OrdinalIgnoreCase) ? null : section.Trim();
            var cleanYear = (year.HasValue && year.Value > 0) ? year.Value : (int?)null;
            var cleanCourse = string.IsNullOrWhiteSpace(course) ? (string.IsNullOrWhiteSpace(category) ? null : category.Trim()) : course.Trim();

            // If user is authenticated, derive or check claims
            if (User.Identity != null && User.Identity.IsAuthenticated)
            {
                if (User.IsInRole("Staff"))
                {
                    var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    if (int.TryParse(staffIdClaim, out var staffId))
                    {
                        var staff = await _context.Staffs
                            .AsNoTracking()
                            .Where(s => s.StaffId == staffId)
                            .Select(s => new { s.Department, s.Year, s.Section, s.Category })
                            .FirstOrDefaultAsync();
                        if (staff != null)
                        {
                            cleanDept = staff.Department;
                            cleanYear = staff.Year;
                            cleanSec = staff.Section;
                            cleanCourse = staff.Category ?? "UG";
                        }
                    }
                }
                else if (User.IsInRole("HOD"))
                {
                    var hodIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    if (int.TryParse(hodIdClaim, out var hodId))
                    {
                        var hod = await _context.Hods
                            .AsNoTracking()
                            .Where(h => h.HodId == hodId)
                            .Select(h => new { h.Department })
                            .FirstOrDefaultAsync();
                        if (hod != null)
                        {
                            cleanDept = hod.Department;
                        }
                    }
                }
                else if (User.IsInRole("Student"))
                {
                    var studentIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    if (int.TryParse(studentIdClaim, out var studentId))
                    {
                        var student = await _context.Students
                            .AsNoTracking()
                            .Where(s => s.StudentId == studentId)
                            .Select(s => new { s.Department, s.Year, s.Section, s.Category })
                            .FirstOrDefaultAsync();
                        if (student != null)
                        {
                            cleanDept = student.Department;
                            cleanYear = student.Year;
                            cleanSec = student.Section;
                            cleanCourse = student.Category ?? "UG";
                        }
                    }
                }
            }

            var overridesQuery = _context.WorkingDayOverrides.AsNoTracking();

            if (!string.IsNullOrEmpty(cleanDept))
            {
                overridesQuery = overridesQuery.Where(o => o.Department == null || o.Department == "" || o.Department.ToLower() == cleanDept.ToLower() || cleanDept.ToLower().Contains(o.Department.ToLower()));
            }
            else
            {
                // Unauthenticated request with no department specified: only return global/institution-wide overrides
                overridesQuery = overridesQuery.Where(o => o.Department == null || o.Department == "");
            }

            if (cleanYear.HasValue)
            {
                overridesQuery = overridesQuery.Where(o => o.Year == null || o.Year == 0 || o.Year == cleanYear.Value);
            }
            if (!string.IsNullOrEmpty(cleanSec))
            {
                overridesQuery = overridesQuery.Where(o => o.Section == null || o.Section == "" || o.Section.ToLower() == "all" || o.Section.ToLower() == cleanSec.ToLower());
            }
            if (!string.IsNullOrEmpty(cleanCourse))
            {
                overridesQuery = overridesQuery.Where(o => o.Course == null || o.Course == "" || o.Course.ToLower() == cleanCourse.ToLower() || cleanCourse.ToLower().Contains(o.Course.ToLower()));
            }

            var overrides = await overridesQuery
                .OrderBy(o => o.Date)
                .ToListAsync();

            var nameLookup = await BuildActorNameLookupAsync(overrides);
            var specialDays = overrides
                .Where(o => !string.IsNullOrEmpty(o.DayType) || !string.IsNullOrEmpty(o.Name) || !o.IsWorking)
                .Select(o => MapSpecialDayItem(o, nameLookup))
                .ToList();

            return Ok(new
            {
                workingDays = WorkingDaysCalendar.WorkingDays.OrderBy(d => d).ToList(),
                minDate = WorkingDaysCalendar.MinDate,
                maxDate = WorkingDaysCalendar.MaxDate,
                overrides,
                specialDays
            });
        }

        // GET /api/WorkingDay/CheckSpecialDays?fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD&dept=...&year=...&section=...&category=...
        [AllowAnonymous]
        [HttpGet("CheckSpecialDays")]
        public async Task<IActionResult> CheckSpecialDays([FromQuery] string? fromDate, [FromQuery] string? toDate,
            [FromQuery] string? dept, [FromQuery] int? year, [FromQuery] string? section, [FromQuery] string? category, [FromQuery] string? course)
        {
            if (string.IsNullOrWhiteSpace(fromDate) || string.IsNullOrWhiteSpace(toDate))
                return BadRequest(new { message = "fromDate and toDate query parameters are required." });

            var cleanDept = string.IsNullOrWhiteSpace(dept) ? null : dept.Trim();
            var cleanSec = string.IsNullOrWhiteSpace(section) || section.Equals("All", StringComparison.OrdinalIgnoreCase) ? null : section.Trim();
            var cleanYear = (year.HasValue && year.Value > 0) ? year.Value : (int?)null;
            var cleanCourse = string.IsNullOrWhiteSpace(course) ? (string.IsNullOrWhiteSpace(category) ? null : category.Trim()) : course.Trim();

            if (User.Identity != null && User.Identity.IsAuthenticated)
            {
                if (User.IsInRole("Student"))
                {
                    var studentIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    if (int.TryParse(studentIdClaim, out var studentId))
                    {
                        var student = await _context.Students.FindAsync(studentId);
                        if (student != null)
                        {
                            cleanDept = student.Department;
                            cleanYear = student.Year;
                            cleanSec = student.Section;
                            cleanCourse = student.Category ?? "UG";
                        }
                    }
                }
                else if (User.IsInRole("Staff"))
                {
                    var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    if (int.TryParse(staffIdClaim, out var staffId))
                    {
                        var staff = await _context.Staffs.FindAsync(staffId);
                        if (staff != null)
                        {
                            cleanDept = staff.Department;
                            cleanYear = staff.Year;
                            cleanSec = staff.Section;
                            cleanCourse = staff.Category ?? "UG";
                        }
                    }
                }
            }

            var q = _context.WorkingDayOverrides.AsNoTracking()
                .Where(o => string.Compare(o.Date, fromDate) >= 0 && string.Compare(o.Date, toDate) <= 0);

            if (!string.IsNullOrEmpty(cleanDept))
            {
                q = q.Where(o => o.Department == null || o.Department == "" || o.Department.ToLower() == cleanDept.ToLower() || o.Department.ToLower().Contains(cleanDept.ToLower()) || cleanDept.ToLower().Contains(o.Department.ToLower()));
            }
            if (cleanYear.HasValue)
            {
                q = q.Where(o => o.Year == null || o.Year == 0 || o.Year == cleanYear.Value);
            }
            if (!string.IsNullOrEmpty(cleanSec))
            {
                q = q.Where(o => o.Section == null || o.Section == "" || o.Section.ToLower() == "all" || o.Section.ToLower() == cleanSec.ToLower());
            }
            if (!string.IsNullOrEmpty(cleanCourse))
            {
                q = q.Where(o => o.Course == null || o.Course == "" || o.Course.ToLower() == cleanCourse.ToLower() || cleanCourse.ToLower().Contains(o.Course.ToLower()));
            }

            var dbOverrides = await q.OrderBy(o => o.Date).ToListAsync();
            var nameLookup = await BuildActorNameLookupAsync(dbOverrides);
            var list = dbOverrides
                .Select(o => MapSpecialDayItem(o, nameLookup))
                .ToList();

            if (list.Count == 0)
            {
                list = WorkingDaysCalendar.GetSpecialDaysInRange(fromDate, toDate, cleanDept, cleanYear, cleanSec);
            }

            return Ok(new
            {
                hasSpecialDays = list.Count > 0,
                count = list.Count,
                specialDays = list
            });
        }

        private static bool IsValidActorName(string? name) =>
            !string.IsNullOrWhiteSpace(name) && !name.Trim().Equals("System", StringComparison.OrdinalIgnoreCase);

        private static bool IsSameText(string? a, string? b) =>
            string.Equals(a?.Trim(), b?.Trim(), StringComparison.OrdinalIgnoreCase);

        private async Task<Dictionary<(string Role, int Id), string>> BuildActorNameLookupAsync(IEnumerable<WorkingDayOverride> overrides)
        {
            var lookup = new Dictionary<(string Role, int Id), string>();
            var list = overrides as ICollection<WorkingDayOverride> ?? overrides.ToList();

            var staffIds = new HashSet<int>();
            var hodIds = new HashSet<int>();

            foreach (var o in list)
            {
                if (o.CreatedById.HasValue && o.CreatedById.Value > 0 && !IsValidActorName(o.CreatedByName))
                {
                    if (string.Equals(o.CreatedByRole, "Staff", StringComparison.OrdinalIgnoreCase)) staffIds.Add(o.CreatedById.Value);
                    else if (string.Equals(o.CreatedByRole, "HOD", StringComparison.OrdinalIgnoreCase)) hodIds.Add(o.CreatedById.Value);
                }
                if (o.UpdatedById.HasValue && o.UpdatedById.Value > 0 && !IsValidActorName(o.UpdatedByName))
                {
                    if (string.Equals(o.UpdatedByRole, "Staff", StringComparison.OrdinalIgnoreCase)) staffIds.Add(o.UpdatedById.Value);
                    else if (string.Equals(o.UpdatedByRole, "HOD", StringComparison.OrdinalIgnoreCase)) hodIds.Add(o.UpdatedById.Value);
                }
            }

            if (staffIds.Count > 0)
            {
                var staffNames = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => staffIds.Contains(s.StaffId))
                    .Select(s => new { s.StaffId, s.Name })
                    .ToListAsync();
                foreach (var s in staffNames)
                {
                    if (!string.IsNullOrWhiteSpace(s.Name)) lookup[("Staff", s.StaffId)] = s.Name.Trim();
                }
            }

            if (hodIds.Count > 0)
            {
                var hodNames = await _context.Hods
                    .AsNoTracking()
                    .Where(h => hodIds.Contains(h.HodId))
                    .Select(h => new { h.HodId, h.Name })
                    .ToListAsync();
                foreach (var h in hodNames)
                {
                    if (!string.IsNullOrWhiteSpace(h.Name)) lookup[("HOD", h.HodId)] = h.Name.Trim();
                }
            }

            return lookup;
        }

        private static string? ResolveActorName(string? storedName, string? role, int? id, Dictionary<(string Role, int Id), string> lookup)
        {
            if (IsValidActorName(storedName)) return storedName!.Trim();
            if (!string.IsNullOrWhiteSpace(role) && id.HasValue && id.Value > 0)
            {
                var normRole = role.Trim().Equals("HOD", StringComparison.OrdinalIgnoreCase) ? "HOD"
                    : role.Trim().Equals("Staff", StringComparison.OrdinalIgnoreCase) ? "Staff"
                    : role.Trim();
                if (lookup.TryGetValue((normRole, id.Value), out var resolved))
                    return resolved;
            }
            if (string.Equals(role, "Admin", StringComparison.OrdinalIgnoreCase)) return "Admin";
            return null;
        }

        private static SpecialDayItem MapSpecialDayItem(WorkingDayOverride o, Dictionary<(string Role, int Id), string> lookup)
        {
            var resolvedCreated = ResolveActorName(o.CreatedByName, o.CreatedByRole, o.CreatedById, lookup);
            var resolvedUpdated = ResolveActorName(o.UpdatedByName, o.UpdatedByRole, o.UpdatedById, lookup);
            var latestEditor = resolvedUpdated ?? resolvedCreated;

            return new SpecialDayItem
            {
                Id = o.Id,
                Date = o.Date,
                DayType = o.DayType ?? (o.IsWorking ? "Working" : "Holiday"),
                Name = o.Name ?? (o.IsWorking ? "Working Day" : "Holiday"),
                Department = o.Department,
                Course = o.Course,
                Year = o.Year,
                Section = o.Section,
                AddedBy = latestEditor,
                CreatedByRole = o.CreatedByRole,
                CreatedById = o.CreatedById,
                CreatedByName = resolvedCreated,
                UpdatedByRole = o.UpdatedByRole,
                UpdatedById = o.UpdatedById,
                UpdatedByName = resolvedUpdated ?? latestEditor
            };
        }

        private async Task<(IActionResult? Error, string ActorRole, int? ActorId, string ActorName, string? Department, int? Year, string? Section, string? Course)> ResolveCalendarActorAsync(
            string? fallbackDepartment, int? fallbackYear, string? fallbackSection, string? fallbackCourse, bool applyStaffScope, bool applyHodScope)
        {
            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                    return (Unauthorized(new { message = "Invalid or missing staff authentication token." }), "", null, "", null, null, null, null);

                var authStaff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == authStaffId)
                    .Select(s => new { s.StaffId, s.Name, s.Department, s.Year, s.Section, s.Category, s.IsActive })
                    .FirstOrDefaultAsync();
                if (authStaff == null || !authStaff.IsActive)
                    return (StatusCode(403, new { message = "Your staff account has been deactivated." }), "", null, "", null, null, null, null);

                var resolvedName = !string.IsNullOrWhiteSpace(authStaff.Name)
                    ? authStaff.Name.Trim()
                    : (User.FindFirst("Name")?.Value ?? User.FindFirst(ClaimTypes.Name)?.Value ?? $"Staff #{authStaff.StaffId}");

                return (
                    null,
                    "Staff",
                    authStaff.StaffId,
                    resolvedName,
                    applyStaffScope ? authStaff.Department : fallbackDepartment,
                    applyStaffScope ? authStaff.Year : fallbackYear,
                    applyStaffScope ? authStaff.Section : fallbackSection,
                    applyStaffScope ? (authStaff.Category ?? "UG") : fallbackCourse
                );
            }

            if (User.IsInRole("HOD"))
            {
                var hodIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(hodIdClaim) || !int.TryParse(hodIdClaim, out var authHodId) || authHodId <= 0)
                    return (Unauthorized(new { message = "Invalid or missing HOD authentication token." }), "", null, "", null, null, null, null);

                var authHod = await _context.Hods
                    .AsNoTracking()
                    .Where(h => h.HodId == authHodId)
                    .Select(h => new { h.HodId, h.Name, h.Department, h.Category, h.IsActive })
                    .FirstOrDefaultAsync();
                if (authHod == null || !authHod.IsActive)
                    return (StatusCode(403, new { message = "HOD account not found or deactivated." }), "", null, "", null, null, null, null);

                var resolvedName = !string.IsNullOrWhiteSpace(authHod.Name)
                    ? authHod.Name.Trim()
                    : (User.FindFirst("Name")?.Value ?? User.FindFirst(ClaimTypes.Name)?.Value ?? $"HOD #{authHod.HodId}");

                return (
                    null,
                    "HOD",
                    authHod.HodId,
                    resolvedName,
                    applyHodScope ? authHod.Department : fallbackDepartment,
                    fallbackYear,
                    fallbackSection,
                    applyHodScope ? (authHod.Category ?? "UG") : fallbackCourse
                );
            }

            var adminIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            int? adminId = int.TryParse(adminIdClaim, out var parsedAdminId) ? parsedAdminId : null;
            var adminName = User.FindFirst("Name")?.Value ?? User.FindFirst(ClaimTypes.Name)?.Value;
            if (!IsValidActorName(adminName)) adminName = "Admin";
            return (null, "Admin", adminId, adminName!.Trim(), fallbackDepartment, fallbackYear, fallbackSection, fallbackCourse);
        }

        // Helper: checks if an authenticated Staff member owns a given WorkingDayOverride record.
        private static bool StaffOwnsEntry(WorkingDayOverride o, int authStaffId) =>
            string.Equals(o.CreatedByRole, "Staff", StringComparison.OrdinalIgnoreCase) &&
            o.CreatedById.HasValue &&
            o.CreatedById.Value == authStaffId;

        // PUT /api/WorkingDay/{date}
        // Body: { "isWorking": true|false, "dayType": "Holiday"|"Examination", "name": "...", "department": "...", "year": 1, "section": "A" }
        [Authorize(Roles = "Staff,HOD,Admin")]
        [HttpPut("{date}")]
        public async Task<IActionResult> EditDay(string date, [FromBody] EditWorkingDayDto dto)
        {
            if (string.IsNullOrWhiteSpace(date))
                return BadRequest(new { message = "Date is required." });

            var actor = await ResolveCalendarActorAsync(dto.Department, dto.Year, dto.Section, dto.Course, applyStaffScope: true, applyHodScope: true);
            if (actor.Error != null) return actor.Error;

            dto.Department = actor.Department;
            dto.Year = actor.Year;
            dto.Section = actor.Section;
            dto.Course = actor.Course;
            string actorRole = actor.ActorRole;
            int? actorId = actor.ActorId;
            string actorName = actor.ActorName;

            bool isWorking = dto.IsWorking ?? (!string.Equals(dto.DayType, "Holiday", StringComparison.OrdinalIgnoreCase));
            var cleanDept = string.IsNullOrWhiteSpace(dto.Department) ? null : dto.Department.Trim();
            var cleanCourse = string.IsNullOrWhiteSpace(dto.Course) ? null : dto.Course.Trim();
            var cleanSec = string.IsNullOrWhiteSpace(dto.Section) || dto.Section.Equals("All", StringComparison.OrdinalIgnoreCase) ? null : dto.Section.Trim();
            var cleanYear = (dto.Year.HasValue && dto.Year.Value > 0) ? dto.Year.Value : (int?)null;

            if (!DateTime.TryParse(date, out var parsedDate))
                return BadRequest(new { message = "Invalid date format." });

            var normalized = parsedDate.ToString("yyyy-MM-dd");

            var sameDayCandidates = await _context.WorkingDayOverrides
                .Where(o => o.Date == normalized)
                .ToListAsync();

            var existing = sameDayCandidates.FirstOrDefault(o =>
                (cleanDept == null || IsSameText(o.Department, cleanDept)) &&
                (!cleanYear.HasValue || o.Year == cleanYear) &&
                (cleanSec == null || IsSameText(o.Section, cleanSec)) &&
                (dto.Name == null || IsSameText(o.Name, dto.Name)));

            if (existing == null)
            {
                var record = new WorkingDayOverride
                {
                    Date = normalized,
                    IsWorking = isWorking,
                    DayType = dto.DayType,
                    Name = dto.Name,
                    Department = cleanDept,
                    Course = cleanCourse,
                    Year = cleanYear,
                    Section = cleanSec,
                    CreatedByRole = actorRole,
                    CreatedById = actorId,
                    CreatedByName = actorName,
                    UpdatedByRole = actorRole,
                    UpdatedById = actorId,
                    UpdatedByName = actorName,
                    UpdatedAt = DateTime.Now
                };
                _context.WorkingDayOverrides.Add(record);
                await _context.SaveChangesAsync();
                WorkingDaysCalendar.ApplyOverride(normalized, isWorking, dto.DayType, dto.Name, cleanDept, cleanCourse, cleanYear, cleanSec, record.Id, actorName,
                    record.CreatedByRole, record.CreatedById, record.CreatedByName, record.UpdatedByRole, record.UpdatedById, record.UpdatedByName);
            }
            else
            {
                if (actorRole == "Staff" && actorId.HasValue && !StaffOwnsEntry(existing, actorId.Value))
                {
                    return StatusCode(403, new { message = "You can only edit calendar entries that you created." });
                }

                if (!IsValidActorName(existing.CreatedByName))
                {
                    existing.CreatedByRole = actorRole;
                    existing.CreatedById = actorId;
                    existing.CreatedByName = actorName;
                }
                existing.IsWorking = isWorking;
                existing.DayType = dto.DayType;
                existing.Name = dto.Name;
                existing.Department = cleanDept;
                existing.Course = cleanCourse;
                existing.Year = cleanYear;
                existing.Section = cleanSec;
                existing.UpdatedByRole = actorRole;
                existing.UpdatedById = actorId;
                existing.UpdatedByName = actorName;
                existing.UpdatedAt = DateTime.Now;
                await _context.SaveChangesAsync();
                WorkingDaysCalendar.ApplyOverride(normalized, isWorking, dto.DayType, dto.Name, cleanDept, cleanCourse, cleanYear, cleanSec, existing.Id, actorName,
                    existing.CreatedByRole, existing.CreatedById, existing.CreatedByName, existing.UpdatedByRole, existing.UpdatedById, existing.UpdatedByName);
            }

            return Ok(new { date = normalized, isWorking, dayType = dto.DayType, name = dto.Name, updatedByName = actorName, updatedByRole = actorRole });
        }

        // DELETE /api/WorkingDay/{date}
        [Authorize(Roles = "Staff,HOD,Admin")]
        [HttpDelete("{date}")]
        public async Task<IActionResult> RemoveDay(string date)
        {
            return await EditDay(date, new EditWorkingDayDto { IsWorking = false, DayType = "Holiday", Name = "Holiday" });
        }

        // POST /api/WorkingDay/EditCalendar & POST /api/WorkingDay/AddCalendar (alias)
        // Body: { "fromDate": "YYYY-MM-DD", "toDate": "YYYY-MM-DD", "dayType": "Holiday"|"Examination", "name": "Pongal", "department": "...", "year": 2, "section": "A" }
        [Authorize(Roles = "Staff,HOD,Admin")]
        [HttpPost("EditCalendar")]
        [HttpPost("AddCalendar")]
        public async Task<IActionResult> EditCalendar([FromBody] EditCalendarRangeDto dto)
        {
            if (dto == null || string.IsNullOrWhiteSpace(dto.FromDate) || string.IsNullOrWhiteSpace(dto.ToDate))
                return BadRequest(new { message = "From Date and End Date are required." });

            if (string.IsNullOrWhiteSpace(dto.DayType))
                return BadRequest(new { message = "Day Type is required (Holiday or Examination)." });

            var dayType = dto.DayType.Trim();
            if (!dayType.Equals("Holiday", StringComparison.OrdinalIgnoreCase) &&
                !dayType.Equals("Examination", StringComparison.OrdinalIgnoreCase))
            {
                return BadRequest(new { message = "Day Type must be either 'Holiday' or 'Examination'." });
            }

            dayType = dayType.Equals("Holiday", StringComparison.OrdinalIgnoreCase) ? "Holiday" : "Examination";

            if (string.IsNullOrWhiteSpace(dto.Name))
                return BadRequest(new { message = "Name is required (e.g. Pongal, Semester Examination)." });

            var name = dto.Name.Trim();

            if (!DateTime.TryParse(dto.FromDate, out var start) || !DateTime.TryParse(dto.ToDate, out var end))
                return BadRequest(new { message = "Invalid date format for From Date or End Date." });

            if (start.Date > end.Date)
                return BadRequest(new { message = "End Date must be greater than or equal to From Date." });

            var actor = await ResolveCalendarActorAsync(dto.Department, dto.Year, dto.Section, dto.Course, applyStaffScope: true, applyHodScope: true);
            if (actor.Error != null) return actor.Error;

            dto.Department = actor.Department;
            dto.Year = actor.Year;
            dto.Section = actor.Section;
            dto.Course = actor.Course;
            string actorRole = actor.ActorRole;
            int? actorId = actor.ActorId;
            string actorName = actor.ActorName;

            bool isWorking = dto.IsWorking ?? (!dayType.Equals("Holiday", StringComparison.OrdinalIgnoreCase));
            var cleanDept = string.IsNullOrWhiteSpace(dto.Department) ? null : dto.Department.Trim();
            var cleanCourse = string.IsNullOrWhiteSpace(dto.Course) ? null : dto.Course.Trim();
            var cleanSec = string.IsNullOrWhiteSpace(dto.Section) || dto.Section.Equals("All", StringComparison.OrdinalIgnoreCase) ? null : dto.Section.Trim();
            var cleanYear = (dto.Year.HasValue && dto.Year.Value > 0) ? dto.Year.Value : (int?)null;

            // Track original creator identity when HOD/Staff edits an existing range whose name/dates/scope changed
            string? preservedCreatorRole = null;
            int? preservedCreatorId = null;
            string? preservedCreatorName = null;

            WorkingDayOverride? targetById = null;
            if (dto.Id.HasValue && dto.Id.Value > 0)
            {
                targetById = await _context.WorkingDayOverrides.FirstOrDefaultAsync(o => o.Id == dto.Id.Value);
                if (targetById != null)
                {
                    if (actorRole == "Staff")
                    {
                        if (!IsSameText(cleanDept, targetById.Department) || (actorId.HasValue && !StaffOwnsEntry(targetById, actorId.Value)))
                            return StatusCode(403, new { message = "You can only edit calendar entries that you created." });
                    }
                    else if (actorRole == "HOD" && !string.IsNullOrEmpty(cleanDept) && !string.IsNullOrEmpty(targetById.Department) && !IsSameText(cleanDept, targetById.Department))
                    {
                        return StatusCode(403, new { message = "You are not authorized to edit calendar entries outside of your department." });
                    }

                    if (IsValidActorName(targetById.CreatedByName))
                    {
                        preservedCreatorRole = targetById.CreatedByRole;
                        preservedCreatorId = targetById.CreatedById;
                        preservedCreatorName = targetById.CreatedByName;
                    }
                }
            }

            var originalName = !string.IsNullOrWhiteSpace(dto.OriginalName) ? dto.OriginalName.Trim() : targetById?.Name;
            bool isRangeEdit = !string.IsNullOrWhiteSpace(originalName) && (
                !string.Equals(originalName, name, StringComparison.OrdinalIgnoreCase) ||
                (!string.IsNullOrWhiteSpace(dto.OriginalFromDate) && dto.OriginalFromDate != dto.FromDate) ||
                (!string.IsNullOrWhiteSpace(dto.OriginalToDate) && dto.OriginalToDate != dto.ToDate));

            if (isRangeEdit)
            {
                var oldQuery = _context.WorkingDayOverrides.AsQueryable();
                if (!string.IsNullOrWhiteSpace(dto.OriginalFromDate) && !string.IsNullOrWhiteSpace(dto.OriginalToDate))
                {
                    oldQuery = oldQuery.Where(o => string.Compare(o.Date, dto.OriginalFromDate) >= 0 && string.Compare(o.Date, dto.OriginalToDate) <= 0);
                }

                var oldCandidates = await oldQuery.ToListAsync();
                var oldRecords = oldCandidates.Where(o =>
                    IsSameText(o.Name, originalName) &&
                    (cleanDept == null || string.IsNullOrEmpty(o.Department) || IsSameText(o.Department, cleanDept)) &&
                    (actorRole != "Staff" || (
                        (!cleanYear.HasValue || o.Year == null || o.Year == 0 || o.Year == cleanYear) &&
                        (cleanSec == null || string.IsNullOrEmpty(o.Section) || o.Section.Equals("All", StringComparison.OrdinalIgnoreCase) || IsSameText(o.Section, cleanSec))
                    ))
                ).ToList();

                if (oldRecords.Count > 0)
                {
                    if (actorRole == "Staff" && actorId.HasValue && oldRecords.Any(o => !StaffOwnsEntry(o, actorId.Value)))
                    {
                        return StatusCode(403, new { message = "You can only edit calendar entries that you created." });
                    }

                    var firstOld = oldRecords.FirstOrDefault(o => IsValidActorName(o.CreatedByName));
                    if (firstOld != null && !IsValidActorName(preservedCreatorName))
                    {
                        preservedCreatorRole = firstOld.CreatedByRole;
                        preservedCreatorId = firstOld.CreatedById;
                        preservedCreatorName = firstOld.CreatedByName;
                    }

                    _context.WorkingDayOverrides.RemoveRange(oldRecords);
                }
            }

            // Collect dates in range once and fetch existing records in 1 query (instead of 1 query per day)
            var rangeDates = new List<string>();
            for (var curr = start.Date; curr <= end.Date; curr = curr.AddDays(1))
            {
                rangeDates.Add(curr.ToString("yyyy-MM-dd"));
            }

            var existingCandidatesInRange = await _context.WorkingDayOverrides
                .Where(o => rangeDates.Contains(o.Date))
                .ToListAsync();

            var existingInRange = existingCandidatesInRange.Where(o =>
                (cleanDept == null || string.IsNullOrEmpty(o.Department) || IsSameText(o.Department, cleanDept)) &&
                ((targetById != null && o.Id == targetById.Id) || IsSameText(o.Name, name)) &&
                (actorRole == "Staff"
                    ? ((!cleanYear.HasValue || o.Year == null || o.Year == 0 || o.Year == cleanYear) &&
                       (cleanSec == null || string.IsNullOrEmpty(o.Section) || o.Section.Equals("All", StringComparison.OrdinalIgnoreCase) || IsSameText(o.Section, cleanSec)))
                    : ((!cleanYear.HasValue || o.Year == cleanYear) &&
                       (cleanSec == null || IsSameText(o.Section, cleanSec))))
            ).ToList();

            if (actorRole == "Staff" && actorId.HasValue && existingInRange.Any(o => !StaffOwnsEntry(o, actorId.Value)))
            {
                return StatusCode(403, new { message = "You can only edit calendar entries that you created." });
            }

            var recordsToApply = new List<WorkingDayOverride>();
            foreach (var dateStr in rangeDates)
            {
                var existing = existingInRange.FirstOrDefault(o => o.Date == dateStr);

                if (existing == null)
                {
                    var record = new WorkingDayOverride
                    {
                        Date = dateStr,
                        IsWorking = isWorking,
                        DayType = dayType,
                        Name = name,
                        Department = cleanDept,
                        Course = cleanCourse,
                        Year = cleanYear,
                        Section = cleanSec,
                        CreatedByRole = preservedCreatorRole ?? actorRole,
                        CreatedById = preservedCreatorId ?? actorId,
                        CreatedByName = IsValidActorName(preservedCreatorName) ? preservedCreatorName : actorName,
                        UpdatedByRole = actorRole,
                        UpdatedById = actorId,
                        UpdatedByName = actorName,
                        UpdatedAt = DateTime.Now
                    };
                    _context.WorkingDayOverrides.Add(record);
                    recordsToApply.Add(record);
                }
                else
                {
                    if (!IsValidActorName(existing.CreatedByName))
                    {
                        existing.CreatedByRole = preservedCreatorRole ?? actorRole;
                        existing.CreatedById = preservedCreatorId ?? actorId;
                        existing.CreatedByName = IsValidActorName(preservedCreatorName) ? preservedCreatorName : actorName;
                    }
                    existing.IsWorking = isWorking;
                    existing.DayType = dayType;
                    existing.Name = name;
                    existing.Department = cleanDept;
                    existing.Course = cleanCourse;
                    existing.Year = cleanYear;
                    existing.Section = cleanSec;
                    existing.UpdatedByRole = actorRole;
                    existing.UpdatedById = actorId;
                    existing.UpdatedByName = actorName;
                    existing.UpdatedAt = DateTime.Now;
                    recordsToApply.Add(existing);
                }
            }

            await _context.SaveChangesAsync();

            if (isRangeEdit)
            {
                var allRemaining = await _context.WorkingDayOverrides.AsNoTracking().ToListAsync();
                WorkingDaysCalendar.LoadOverrides(allRemaining);
            }
            else
            {
                foreach (var rec in recordsToApply)
                {
                    WorkingDaysCalendar.ApplyOverride(rec.Date, rec.IsWorking, rec.DayType, rec.Name,
                        rec.Department, rec.Course, rec.Year, rec.Section, rec.Id, actorName,
                        rec.CreatedByRole, rec.CreatedById, rec.CreatedByName, rec.UpdatedByRole, rec.UpdatedById, rec.UpdatedByName);
                }
            }

            return Ok(new
            {
                message = "Calendar updated successfully.",
                fromDate = start.ToString("yyyy-MM-dd"),
                toDate = end.ToString("yyyy-MM-dd"),
                dayType,
                name,
                department = cleanDept,
                course = cleanCourse,
                year = cleanYear,
                section = cleanSec,
                isWorking,
                updatedByRole = actorRole,
                updatedById = actorId,
                updatedByName = actorName
            });
        }

        // POST /api/WorkingDay/DeleteCalendar
        // Deletes a configured Holiday / Examination entry (or range) and resets the dates
        [Authorize(Roles = "Staff,HOD,Admin")]
        [HttpPost("DeleteCalendar")]
        public async Task<IActionResult> DeleteCalendar([FromBody] DeleteCalendarDto dto)
        {
            if (dto == null)
                return BadRequest(new { message = "Delete payload is required." });

            bool isStaffActor = false;
            int authStaffIdForDelete = 0;

            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                    return Unauthorized(new { message = "Invalid or missing staff authentication token." });

                var authStaff = await _context.Staffs
                    .AsNoTracking()
                    .Where(s => s.StaffId == authStaffId)
                    .Select(s => new { s.StaffId, s.Department, s.Year, s.Section, s.IsActive })
                    .FirstOrDefaultAsync();
                if (authStaff == null || !authStaff.IsActive)
                    return StatusCode(403, new { message = "Your staff account has been deactivated." });

                isStaffActor = true;
                authStaffIdForDelete = authStaff.StaffId;

                if (dto.Id.HasValue && dto.Id.Value > 0)
                {
                    var target = await _context.WorkingDayOverrides.FindAsync(dto.Id.Value);
                    if (target == null)
                        return NotFound(new { message = "Calendar entry not found." });

                    var staffDept = (authStaff.Department ?? "").Trim().ToLower();
                    var targetDept = (target.Department ?? "").Trim().ToLower();
                    if (staffDept != targetDept)
                        return StatusCode(403, new { message = "You are not authorized to delete calendar entries outside of your department." });

                    if (!StaffOwnsEntry(target, authStaff.StaffId))
                        return StatusCode(403, new { message = "You can only delete calendar entries that you created." });
                }
                else
                {
                    dto.Department = authStaff.Department;
                    dto.Year = authStaff.Year;
                    dto.Section = authStaff.Section;
                }
            }
            else if (User.IsInRole("HOD"))
            {
                var hodIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(hodIdClaim) || !int.TryParse(hodIdClaim, out var authHodId) || authHodId <= 0)
                    return Unauthorized(new { message = "Invalid or missing HOD authentication token." });

                var authHod = await _context.Hods
                    .AsNoTracking()
                    .Where(h => h.HodId == authHodId)
                    .Select(h => new { h.HodId, h.Department, h.IsActive })
                    .FirstOrDefaultAsync();
                if (authHod == null || !authHod.IsActive)
                    return StatusCode(403, new { message = "HOD account not found or deactivated." });

                if (dto.Id.HasValue && dto.Id.Value > 0)
                {
                    var target = await _context.WorkingDayOverrides.FindAsync(dto.Id.Value);
                    if (target != null)
                    {
                        var hodDept = (authHod.Department ?? "").Trim().ToLower();
                        var targetDept = (target.Department ?? "").Trim().ToLower();
                        if (hodDept != targetDept)
                            return StatusCode(403, new { message = "You are not authorized to delete calendar entries outside of your department." });
                    }
                }
                else
                {
                    dto.Department = authHod.Department;
                }
            }

            var query = _context.WorkingDayOverrides.AsQueryable();

            if (dto.Id.HasValue && dto.Id.Value > 0)
            {
                query = query.Where(o => o.Id == dto.Id.Value);
            }
            else
            {
                if (!string.IsNullOrWhiteSpace(dto.FromDate) && !string.IsNullOrWhiteSpace(dto.ToDate))
                {
                    query = query.Where(o => string.Compare(o.Date, dto.FromDate) >= 0 && string.Compare(o.Date, dto.ToDate) <= 0);
                }
                else if (!string.IsNullOrWhiteSpace(dto.Date))
                {
                    query = query.Where(o => o.Date == dto.Date);
                }

                if (!string.IsNullOrWhiteSpace(dto.Name))
                {
                    var cleanName = dto.Name.Trim();
                    query = query.Where(o => o.Name == cleanName);
                }

                if (!string.IsNullOrWhiteSpace(dto.DayType))
                {
                    var cleanType = dto.DayType.Trim();
                    query = query.Where(o => o.DayType == cleanType);
                }

                if (!string.IsNullOrWhiteSpace(dto.Department))
                {
                    var cleanDept = dto.Department.Trim();
                    query = query.Where(o => o.Department == cleanDept || (isStaffActor ? false : (o.Department == null || o.Department == "")));
                }

                if (dto.Year.HasValue && dto.Year.Value > 0)
                {
                    query = query.Where(o => o.Year == dto.Year.Value || (!isStaffActor && (o.Year == null || o.Year == 0)));
                }

                if (!string.IsNullOrWhiteSpace(dto.Section) && !dto.Section.Equals("All", StringComparison.OrdinalIgnoreCase))
                {
                    var cleanSec = dto.Section.Trim();
                    query = query.Where(o => o.Section == cleanSec || (!isStaffActor && (o.Section == null || o.Section == "" || o.Section == "All")));
                }
            }

            var toRemove = await query.ToListAsync();
            if (isStaffActor && toRemove.Count > 0 && toRemove.Any(o => !StaffOwnsEntry(o, authStaffIdForDelete)))
            {
                return StatusCode(403, new { message = "You cannot delete calendar entries created by HOD or other staff members." });
            }

            if (toRemove.Count > 0)
            {
                _context.WorkingDayOverrides.RemoveRange(toRemove);
                await _context.SaveChangesAsync();

                // Reload all remaining overrides into live WorkingDaysCalendar
                var allRemaining = await _context.WorkingDayOverrides.AsNoTracking().ToListAsync();
                WorkingDaysCalendar.LoadOverrides(allRemaining);
            }

            return Ok(new
            {
                message = $"Successfully deleted {toRemove.Count} calendar record(s).",
                deletedCount = toRemove.Count
            });
        }
    }

    public class EditWorkingDayDto
    {
        public bool? IsWorking { get; set; }
        public string? DayType { get; set; }
        public string? Name { get; set; }
        public string? Department { get; set; }
        public string? Course { get; set; }
        public int? Year { get; set; }
        public string? Section { get; set; }
    }

    public class EditCalendarRangeDto
    {
        public int? Id { get; set; }
        public string FromDate { get; set; } = string.Empty;
        public string ToDate { get; set; } = string.Empty;
        public string DayType { get; set; } = "Holiday"; // "Holiday" | "Examination"
        public string Name { get; set; } = string.Empty;
        public string? Department { get; set; }
        public string? Course { get; set; }
        public int? Year { get; set; }
        public string? Section { get; set; }
        public bool? IsWorking { get; set; }
        public string? OriginalName { get; set; }
        public string? OriginalFromDate { get; set; }
        public string? OriginalToDate { get; set; }
        public string? AddedBy { get; set; }
        public string? StaffName { get; set; }
    }

    public class DeleteCalendarDto
    {
        public int? Id { get; set; }
        public string? Date { get; set; }
        public string? FromDate { get; set; }
        public string? ToDate { get; set; }
        public string? DayType { get; set; }
        public string? Name { get; set; }
        public string? Department { get; set; }
        public string? Course { get; set; }
        public int? Year { get; set; }
        public string? Section { get; set; }
    }
}
