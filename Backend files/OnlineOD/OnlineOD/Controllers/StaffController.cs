using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnlineOD.Dtos;
using OnlineOD.Models;
using OnlineOD.Service;
using OnlineOD.Services;
using System.Security.Claims;

namespace OnlineOD.Controllers
{
    [Route("api/Faculty")]
    [ApiController]
    public class StaffController : ControllerBase
    {
        private readonly IStaffService _staffService;
        private readonly IOdApplyService _odService;
        private readonly IHodService _hodService;
        private readonly EmailService _emailService;
        private readonly EmailQueue _emailQueue;
        private readonly IJwtTokenService _jwtTokenService;

        public StaffController(IStaffService staffService, IOdApplyService odService,
             IHodService hodService, EmailService emailService, EmailQueue emailQueue,
             IJwtTokenService jwtTokenService)
        {
            _staffService = staffService;
            _odService = odService;
            _hodService = hodService;
            _emailService = emailService;
            _emailQueue = emailQueue;
            _jwtTokenService = jwtTokenService;
        }

        private static object MapStaffResponse(Staff s, string? compTypeName = null)
        {
            return new
            {
                staffId = s.StaffId,
                name = s.Name,
                rollNumber = s.RollNumber,
                department = s.Department,
                section = s.Section,
                year = s.Year,
                category = s.Category ?? "UG",
                email = s.Email,
                isActive = s.IsActive,
                signatureUrl = s.DigitalSignature,
                staffRole = s.StaffRole,
                isClassCoordinator = s.HasClassCoordinatorRole,
                isEventCoordinator = s.HasEventCoordinatorRole,
                competitionTypeId = s.CompetitionTypeId,
                competitionTypeName = compTypeName ?? s.CompetitionType?.Name
            };
        }

        [Authorize(Roles = "Admin")]
        [HttpGet]
        public async Task<IActionResult> GetAll()
        {
            var staffs = await _staffService.GetAllStaffAsync();
            return Ok(staffs.Select(s => MapStaffResponse(s)));
        }

        [Authorize(Roles = "Staff,Admin")]
        [HttpGet("{id}")]
        public async Task<IActionResult> GetById(int id)
        {
            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId != id)
                    return StatusCode(403, new { message = "You are not authorized to view another staff member's profile." });
            }

            var staff = await _staffService.GetStaffByIdAsync(id);
            if (staff == null) return NotFound();
            if (User.IsInRole("Staff") && !staff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            return Ok(MapStaffResponse(staff));
        }

        [Authorize(Roles = "Admin")]
        [HttpPost]
        public async Task<IActionResult> AddStaff([FromBody] Staff staff)
        {
            if (staff == null) return BadRequest(new { message = "Staff data is required." });
            if (string.IsNullOrWhiteSpace(staff.Category)) staff.Category = "UG";

            string? compTypeName = null;
            if (!string.IsNullOrWhiteSpace(staff.StaffRole))
            {
                var role = staff.StaffRole.Trim();
                if (role == "Class Coordinator")
                {
                    if (string.IsNullOrWhiteSpace(staff.Section))
                        return BadRequest(new { message = "Section is required for Class Coordinator." });
                    if (!staff.Year.HasValue || staff.Year.Value <= 0)
                        return BadRequest(new { message = "Year is required for Class Coordinator." });

                    staff.StaffRole = "Class Coordinator";
                    staff.Section = staff.Section.Trim();
                    staff.CompetitionTypeId = null;
                }
                else if (role == "Event Coordinator")
                {
                    if (!staff.CompetitionTypeId.HasValue || staff.CompetitionTypeId.Value <= 0)
                        return BadRequest(new { message = "Competition Type is required for Event Coordinator." });

                    var compType = await _staffService.GetCompetitionTypeByIdAsync(staff.CompetitionTypeId.Value);
                    if (compType == null)
                        return BadRequest(new { message = "Selected competition type was not found." });

                    staff.StaffRole = "Event Coordinator";
                    staff.Section = null;
                    staff.Year = null;
                    compTypeName = compType.Name;
                }
                else if (role == "Class & Event Coordinator")
                {
                    if (string.IsNullOrWhiteSpace(staff.Section))
                        return BadRequest(new { message = "Section is required when Class Coordinator role is assigned." });
                    if (!staff.Year.HasValue || staff.Year.Value <= 0)
                        return BadRequest(new { message = "Year is required when Class Coordinator role is assigned." });
                    if (!staff.CompetitionTypeId.HasValue || staff.CompetitionTypeId.Value <= 0)
                        return BadRequest(new { message = "Competition Type is required when Event Coordinator role is assigned." });

                    var compType = await _staffService.GetCompetitionTypeByIdAsync(staff.CompetitionTypeId.Value);
                    if (compType == null)
                        return BadRequest(new { message = "Selected competition type was not found." });

                    staff.StaffRole = "Class & Event Coordinator";
                    staff.Section = staff.Section.Trim();
                    compTypeName = compType.Name;
                }
                else
                {
                    return BadRequest(new { message = "Role must be 'Class Coordinator', 'Event Coordinator', or 'Class & Event Coordinator'." });
                }
            }

            var added = await _staffService.AddStaffAsync(staff);
            return Ok(MapStaffResponse(added, compTypeName));
        }

        [Authorize(Roles = "Staff,Admin")]
        [HttpPut]
        public async Task<IActionResult> UpdateStaff([FromBody] UpdateStaffDto dto)
        {
            if (dto == null) return BadRequest("Staff data is required.");

            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId != dto.StaffId)
                    return StatusCode(403, new { message = "You are not authorized to update another staff member's profile." });

                // Load the existing record to lock institutional/identity fields
                var existing = await _staffService.GetStaffByIdAsync(authStaffId);
                if (existing == null) return NotFound();

                // Staff may only update personal contact fields — identity and assignment fields are locked
                var safeStaff = new Staff
                {
                    StaffId      = existing.StaffId,        // Locked
                    RollNumber   = existing.RollNumber,     // Locked
                    Department   = existing.Department,     // Locked
                    Section      = existing.Section,        // Locked
                    Year         = existing.Year,           // Locked
                    StaffRole    = existing.StaffRole,      // Locked
                    CompetitionTypeId = existing.CompetitionTypeId, // Locked
                    Category     = existing.Category,       // Locked
                    IsActive     = existing.IsActive,       // Locked
                    DigitalSignature = existing.DigitalSignature, // Preserved — only Admin can change via UploadSignature
                    Name         = !string.IsNullOrWhiteSpace(dto.Name)  ? dto.Name.Trim()  : existing.Name,
                    Email        = !string.IsNullOrWhiteSpace(dto.Email) ? dto.Email.Trim() : existing.Email,
                    Password     = !string.IsNullOrWhiteSpace(dto.Password) ? dto.Password : existing.Password
                };

                var updated = await _staffService.UpdateStaffAsync(safeStaff);
                return Ok(MapStaffResponse(updated, existing.CompetitionType?.Name));
            }
            else
            {
                // Admin — full update (blank password means "keep existing")
                var existingStaffForAdmin = await _staffService.GetStaffByIdAsync(dto.StaffId);
                if (existingStaffForAdmin == null) return NotFound();

                var targetRole = !string.IsNullOrWhiteSpace(dto.StaffRole)
                    ? dto.StaffRole.Trim()
                    : existingStaffForAdmin.StaffRole;

                string? resolvedSection = dto.Section;
                int? resolvedYear = dto.Year ?? existingStaffForAdmin.Year;
                int? resolvedCompetitionTypeId = null;
                string? compTypeName = null;

                if (!string.IsNullOrWhiteSpace(targetRole))
                {
                    if (targetRole == "Class Coordinator")
                    {
                        if (string.IsNullOrWhiteSpace(dto.Section))
                            return BadRequest(new { message = "Section is required for Class Coordinator." });
                        if (!dto.Year.HasValue || dto.Year.Value <= 0)
                            return BadRequest(new { message = "Year is required for Class Coordinator." });

                        resolvedSection = dto.Section.Trim();
                        resolvedYear = dto.Year;
                        resolvedCompetitionTypeId = null;
                    }
                    else if (targetRole == "Event Coordinator")
                    {
                        if (!dto.CompetitionTypeId.HasValue || dto.CompetitionTypeId.Value <= 0)
                            return BadRequest(new { message = "Competition Type is required for Event Coordinator." });

                        var compType = await _staffService.GetCompetitionTypeByIdAsync(dto.CompetitionTypeId.Value);
                        if (compType == null)
                            return BadRequest(new { message = "Selected competition type was not found." });

                        resolvedSection = null;
                        resolvedYear = null;
                        resolvedCompetitionTypeId = compType.Id;
                        compTypeName = compType.Name;
                    }
                    else if (targetRole == "Class & Event Coordinator")
                    {
                        if (string.IsNullOrWhiteSpace(dto.Section))
                            return BadRequest(new { message = "Section is required when Class Coordinator role is assigned." });
                        if (!dto.Year.HasValue || dto.Year.Value <= 0)
                            return BadRequest(new { message = "Year is required when Class Coordinator role is assigned." });
                        if (!dto.CompetitionTypeId.HasValue || dto.CompetitionTypeId.Value <= 0)
                            return BadRequest(new { message = "Competition Type is required when Event Coordinator role is assigned." });

                        var compType = await _staffService.GetCompetitionTypeByIdAsync(dto.CompetitionTypeId.Value);
                        if (compType == null)
                            return BadRequest(new { message = "Selected competition type was not found." });

                        resolvedSection = dto.Section.Trim();
                        resolvedYear = dto.Year;
                        resolvedCompetitionTypeId = compType.Id;
                        compTypeName = compType.Name;
                    }
                    else
                    {
                        return BadRequest(new { message = "Role must be 'Class Coordinator', 'Event Coordinator', or 'Class & Event Coordinator'." });
                    }
                }

                var staffEntity = new Staff
                {
                    StaffId = dto.StaffId,
                    Name = dto.Name,
                    RollNumber = dto.RollNumber,
                    Department = dto.Department,
                    Section = resolvedSection,
                    Year = resolvedYear,
                    StaffRole = targetRole,
                    CompetitionTypeId = resolvedCompetitionTypeId,
                    Category = string.IsNullOrWhiteSpace(dto.Category) ? (existingStaffForAdmin.Category ?? "UG") : dto.Category.Trim().ToUpper(),
                    Email = dto.Email,
                    Password = string.IsNullOrWhiteSpace(dto.Password) ? existingStaffForAdmin.Password : dto.Password,
                    IsActive = dto.IsActive ?? existingStaffForAdmin.IsActive,
                    // Preserve existing signature — signature is only changed via the dedicated UploadSignature endpoint
                    DigitalSignature = existingStaffForAdmin.DigitalSignature
                };

                var updated = await _staffService.UpdateStaffAsync(staffEntity);
                if (updated == null) return NotFound();
                return Ok(MapStaffResponse(updated, compTypeName));
            }
        }

        [Authorize(Roles = "Admin")]
        [HttpDelete("{id}")]
        public async Task<IActionResult> DeleteStaff(int id)
        {
            var result = await _staffService.DeleteStaffAsync(id);
            if (!result) return NotFound();
            return Ok(result);
        }

        // GET /api/Faculty/ByDepartmentSection?department=CS&section=B
        // Finds the class staff assigned to a specific Department + Section
        // (the same routing rule used for PendingODs). Used by the printed
        // OD report to show the actual class staff's name in the Staff
        // Signature line, instead of just the department name.
        [Authorize(Roles = "Student,Staff,HOD,Admin")]
        [HttpGet("ByDepartmentSection")]
        public async Task<IActionResult> GetByDepartmentSection([FromQuery] string department, [FromQuery] string? section = null)
        {
            if (string.IsNullOrWhiteSpace(department))
                return BadRequest("department is required");

            var allStaff = await _staffService.GetAllStaffAsync();
            var dept = department.Trim().ToLower();
            var sec = (section ?? "").Trim().ToLower();

            var eligibleClassStaff = allStaff
                .Where(s => s.IsActive && s.HasClassCoordinatorRole)
                .ToList();

            var match = eligibleClassStaff.FirstOrDefault(s =>
                (s.Department ?? "").Trim().ToLower() == dept &&
                (string.IsNullOrEmpty(sec)
                    ? string.IsNullOrEmpty(s.Section)
                    : NormalizeSection(s.Section) == NormalizeSection(sec)));

            // Fall back to any class staff in the department if no exact section match
            match ??= eligibleClassStaff.FirstOrDefault(s => (s.Department ?? "").Trim().ToLower() == dept);

            if (match == null) return NotFound();

            return Ok(new { name = match.Name, department = match.Department, section = match.Section, signatureUrl = match.DigitalSignature });
        }

        // POST /api/Faculty/{id}/UploadSignature
        // Admin-only: upload/replace the digital signature image for a specific staff member.
        [Authorize(Roles = "Admin")]
        [HttpPost("{id}/UploadSignature")]
        public async Task<IActionResult> UploadSignature(int id, IFormFile signature)
        {
            if (signature == null || signature.Length == 0)
                return BadRequest(new { message = "Signature image file is required." });

            var ext = Path.GetExtension(signature.FileName).ToLowerInvariant();
            var allowedExtensions = new[] { ".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg" };
            if (!allowedExtensions.Contains(ext))
                return BadRequest(new { message = "Invalid file type. Allowed formats: JPG, PNG, GIF, WEBP, SVG." });

            var allowedMimes = new[] { "image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml" };
            var mimeType = signature.ContentType.ToLowerInvariant();
            if (!allowedMimes.Contains(mimeType))
                return BadRequest(new { message = "Invalid file content type. Only image files are accepted." });

            if (signature.Length > 5 * 1024 * 1024)
                return BadRequest(new { message = "Signature file size must not exceed 5MB." });

            var staff = await _staffService.GetStaffByIdAsync(id);
            if (staff == null) return NotFound(new { message = "Staff member not found." });

            // Delete old signature file if it was a file path and exists
            if (!string.IsNullOrEmpty(staff.DigitalSignature) && staff.DigitalSignature.StartsWith("/"))
            {
                try
                {
                    var oldPath = Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", staff.DigitalSignature.TrimStart('/'));
                    if (System.IO.File.Exists(oldPath))
                        System.IO.File.Delete(oldPath);
                }
                catch { /* ignore file cleanup error */ }
            }

            // Encode signature image as persistent base64 Data URL stored in database
            // so it survives Render redeployments and container restarts without 404
            using var ms = new MemoryStream();
            await signature.CopyToAsync(ms);
            var bytes = ms.ToArray();
            staff.DigitalSignature = $"data:{mimeType};base64,{Convert.ToBase64String(bytes)}";
            await _staffService.UpdateStaffAsync(staff);

            return Ok(new { message = "Signature uploaded successfully.", signatureUrl = staff.DigitalSignature });
        }

        [HttpPost("Login")]
        public async Task<IActionResult> Login([FromBody] StaffLoginDto dto)
        {
            var employeeNumber = dto?.EffectiveEmployeeNumber ?? string.Empty;
            if (dto == null || string.IsNullOrWhiteSpace(employeeNumber) || string.IsNullOrEmpty(dto.Password))
                return BadRequest(new { message = "Employee Number and Password are required." });

            var staff = await _staffService.LoginAsync(employeeNumber, dto.Password);
            if (staff == null)
                return Unauthorized(new { message = "Invalid Employee Number or password." });

            if (!staff.IsActive)
                return StatusCode(403, new { message = "Your account has been deactivated. Please contact the administrator." });

            var token = _jwtTokenService.GenerateStaffToken(staff);

            return Ok(new
            {
                facultyId = staff.StaffId,
                name = staff.Name,
                rollNumber = staff.RollNumber,
                department = staff.Department,
                section = staff.Section,
                year = staff.Year,
                category = staff.Category ?? "UG",
                staffRole = staff.StaffRole,
                isClassCoordinator = staff.HasClassCoordinatorRole,
                isEventCoordinator = staff.HasEventCoordinatorRole,
                competitionTypeId = staff.CompetitionTypeId,
                competitionTypeName = staff.CompetitionType?.Name,
                token = token
            });
        }

        // GET /api/Faculty/PendingODs/{department}?section=B
        // Strictly enforces Department, Section, AND Year for Class Coordinators.
        // Pure Event Coordinators (no Class Coordinator role) fall back to their EC competition ODs.
        [Authorize(Roles = "Staff,Admin")]
        [HttpGet("PendingODs/{department}")]
        public async Task<IActionResult> GetPendingODs(string department, [FromQuery] string? section = null, [FromQuery] int? year = null, [FromQuery] string? category = null)
        {
            Staff? authStaff = null;
            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                    return Unauthorized(new { message = "Invalid or missing staff authentication token." });

                authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
                if (authStaff == null || !authStaff.IsActive)
                    return StatusCode(403, new { message = "Your staff account has been deactivated." });

                department = authStaff.Department ?? "";
                section = authStaff.Section;
                year = authStaff.Year;
                category = authStaff.Category ?? "UG";
            }

            List<OdApply> ods;
            if (authStaff != null && !authStaff.HasClassCoordinatorRole && authStaff.HasEventCoordinatorRole)
            {
                ods = await _odService.GetForEventCoordinatorAsync(authStaff.StaffId);
            }
            else
            {
                ods = await _odService.GetByDepartmentAsync(department, section, year, category);
            }

            var withCerts = await _odService.AttachCertificatesAsync(ods);
            return Ok(withCerts);
        }

        // GET /api/Faculty/EventCoordinatorODs
        // Dedicated endpoint for Event Coordinator (and Dual-Role Coordination Acknowledgement) view.
        // Strictly returns only competition ODs matching the coordinator's Department + CompetitionTypeId.
        [Authorize(Roles = "Staff")]
        [HttpGet("EventCoordinatorODs")]
        public async Task<IActionResult> GetEventCoordinatorODs()
        {
            var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                return Unauthorized(new { message = "Invalid or missing staff authentication token." });

            var authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            if (!authStaff.HasEventCoordinatorRole)
                return StatusCode(403, new { message = "You do not have an Event Coordinator assignment." });

            var ods = await _odService.GetForEventCoordinatorAsync(authStaff.StaffId);
            var withCerts = await _odService.AttachCertificatesAsync(ods);
            return Ok(withCerts);
        }

        public class EventCoordinatorAckRequest
        {
            public string Status { get; set; } = string.Empty;
            public string? Remarks { get; set; }
        }

        [Authorize(Roles = "Staff")]
        [HttpPut("EventCoordinatorAck/{odId}")]
        public async Task<IActionResult> EventCoordinatorAck(int odId, [FromBody] EventCoordinatorAckRequest? req)
        {
            var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                return Unauthorized(new { message = "Invalid or missing staff authentication token." });

            var authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            if (!authStaff.HasEventCoordinatorRole)
                return StatusCode(403, new { message = "Only an Event Coordinator can acknowledge competition OD applications." });

            var ackResult = await _odService.AcknowledgeByEventCoordinatorAsync(odId, authStaffId, req?.Status ?? "", req?.Remarks);
            if (!ackResult.Success || ackResult.Od == null)
                return StatusCode(ackResult.StatusCode, new { message = ackResult.Error ?? "Failed to acknowledge OD application." });

            var od = ackResult.Od;
            string emailStatus = "not_applicable";
            string? emailDetail = null;

            try
            {
                var involvedSections = await _odService.GetInvolvedSectionsAsync(od);
                if (involvedSections.Count == 0 && !string.IsNullOrWhiteSpace(od.Section))
                    involvedSections.Add(od.Section.Trim());

                var targetDept = (od.department ?? "").Trim().ToLower();
                var normalizedInvolved = involvedSections.Select(NormalizeSection).Where(s => !string.IsNullOrEmpty(s)).ToHashSet(StringComparer.OrdinalIgnoreCase);

                var dto = (await _odService.AttachCertificatesAsync(new List<OdApply> { od })).FirstOrDefault();
                var allStaff = await _staffService.GetAllStaffSummaryAsync();
                var matchingClassStaff = allStaff.Where(s =>
                    s.IsActive &&
                    s.HasClassCoordinatorRole &&
                    s.Department != null &&
                    s.Department.Trim().ToLower() == targetDept &&
                    !string.IsNullOrEmpty(s.Email) &&
                    (normalizedInvolved.Count == 0 || (s.Section != null && normalizedInvolved.Contains(NormalizeSection(s.Section)))) &&
                    (od.IsGroupOd || (string.IsNullOrEmpty(s.Category) || string.Equals(s.Category.Trim(), (dto?.Category ?? "UG").Trim(), StringComparison.OrdinalIgnoreCase))) &&
                    (od.IsGroupOd || !dto?.Year.HasValue == true || !s.Year.HasValue || s.Year.Value <= 0 || s.Year.Value == dto!.Year!.Value)
                ).ToList();

                if (matchingClassStaff.Count == 0)
                {
                    emailStatus = "failed";
                    emailDetail = $"No active Class Staff found for department '{od.department}' and section(s) '{string.Join(", ", involvedSections)}' with an email address.";
                }
                else
                {
                    var yearSec = dto?.Year.HasValue == true && !string.IsNullOrWhiteSpace(od.Section)
                        ? $"Year {dto.Year} - Section {od.Section}"
                        : (!string.IsNullOrWhiteSpace(od.Section) ? $"Section {od.Section}" : "");
                    var ackTime = od.EventCoordinatorActionDate?.ToString("dd MMM yyyy hh:mm tt") ?? DateTime.Now.ToString("dd MMM yyyy hh:mm tt");

                    foreach (var classStaff in matchingClassStaff)
                    {
                        _emailQueue.Enqueue(new EmailJob
                        {
                            Type = "EventCoordinatorAck",
                            ToEmail = classStaff.Email,
                            StaffName = classStaff.Name,
                            StudentName = od.StudentName ?? "",
                            RegisterNumber = od.registerNumber ?? "",
                            Department = od.department ?? "",
                            YearSection = yearSec,
                            CompetitionType = od.CompetitionType ?? "",
                            EventName = od.Event ?? "",
                            FromDate = od.FromDate ?? "",
                            ToDate = od.ToDate ?? "",
                            OdId = od.OdId,
                            IsGroup = od.IsGroupOd,
                            GroupName = od.GroupName ?? "",
                            RegisterNumbers = od.RegisterNumbers ?? "",
                            CollegeIndustry = od.CollegeIndustry ?? "",
                            StartTime = od.StartTime,
                            EndTime = od.EndTime,
                            EventCoordinatorName = od.EventCoordinatorName ?? authStaff.Name,
                            EventCoordinatorStatus = od.EventCoordinatorStatus ?? "",
                            EventCoordinatorActionDate = ackTime,
                            EventCoordinatorRemarks = od.EventCoordinatorRemarks ?? ""
                        });
                    }
                    emailStatus = "queued";
                }
            }
            catch (Exception ex)
            {
                emailStatus = "failed";
                emailDetail = ex.Message;
            }

            return Ok(new
            {
                od.OdId,
                od.EventCoordinatorStatus,
                od.EventCoordinatorId,
                od.EventCoordinatorName,
                od.EventCoordinatorActionDate,
                od.EventCoordinatorRemarks,
                od.EventCoordinatorRejectedRegisterNumbers,
                od.EventCoordinatorMemberRemarks,
                emailStatus,
                emailDetail
            });
        }

        public class EventCoordinatorMemberRejectRequest
        {
            public string RegisterNumber { get; set; } = string.Empty;
            public string Reason { get; set; } = string.Empty;
            public string? FromDate { get; set; }
            public string? ToDate { get; set; }
            public string? StartTime { get; set; }
            public string? EndTime { get; set; }
        }

        public class EventCoordinatorDateTimeRequest
        {
            public string FromDate { get; set; } = string.Empty;
            public string? ToDate { get; set; }
            public string? StartTime { get; set; }
            public string? EndTime { get; set; }
        }

        [Authorize(Roles = "Staff")]
        [HttpPut("EventCoordinatorRejectMember/{odId}")]
        public async Task<IActionResult> EventCoordinatorRejectMember(int odId, [FromBody] EventCoordinatorMemberRejectRequest? req)
        {
            var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                return Unauthorized(new { message = "Invalid or missing staff authentication token." });

            var authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            if (!authStaff.HasEventCoordinatorRole)
                return StatusCode(403, new { message = "Only an Event Coordinator can reject individual group members on competition ODs." });

            var res = await _odService.RejectMemberByEventCoordinatorAsync(
                odId,
                authStaffId,
                req?.RegisterNumber ?? "",
                req?.Reason ?? "",
                req?.FromDate,
                req?.ToDate,
                req?.StartTime,
                req?.EndTime);

            if (!res.Success || res.Od == null)
                return StatusCode(res.StatusCode, new { message = res.Error ?? "Failed to reject group member." });

            var od = res.Od;
            string emailStatus = "not_applicable";
            string? emailDetail = null;

            try
            {
                var dto = (await _odService.AttachCertificatesAsync(new List<OdApply> { od })).FirstOrDefault();
                var memberDto = dto?.GroupMembers?.FirstOrDefault(m =>
                    string.Equals((m.RegisterNumber ?? "").Trim(), (req?.RegisterNumber ?? "").Trim(), StringComparison.OrdinalIgnoreCase));

                var allStaff = await _staffService.GetAllStaffSummaryAsync();
                var targetDept = (od.department ?? "").Trim().ToLower();
                var memberSec = NormalizeSection(memberDto?.Section ?? od.Section);
                var memberCat = (memberDto?.Category ?? dto?.Category ?? "UG").Trim().ToLower();
                var memberYr = memberDto?.Year ?? dto?.Year;

                // Notify the rejected member's Class Staff; if dates were edited, also notify all involved Class Staff
                var involvedSections = od.IsDateEdited
                    ? (await _odService.GetInvolvedSectionsAsync(od)).Select(NormalizeSection).Where(s => !string.IsNullOrEmpty(s)).ToHashSet(StringComparer.OrdinalIgnoreCase)
                    : new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                var recipientStaff = allStaff.Where(s =>
                    s.IsActive &&
                    s.HasClassCoordinatorRole &&
                    !string.IsNullOrEmpty(s.Email) &&
                    s.Department != null &&
                    s.Department.Trim().ToLower() == targetDept &&
                    (
                        ((string.IsNullOrEmpty(memberSec) || (s.Section != null && NormalizeSection(s.Section) == memberSec)) &&
                         (string.IsNullOrEmpty(s.Category) || s.Category.Trim().ToLower() == memberCat) &&
                         (!memberYr.HasValue || memberYr.Value <= 0 || !s.Year.HasValue || s.Year.Value <= 0 || s.Year.Value == memberYr.Value))
                        || (od.IsDateEdited && involvedSections.Count > 0 && s.Section != null && involvedSections.Contains(NormalizeSection(s.Section)))
                    )
                ).ToList();

                if (recipientStaff.Count > 0)
                {
                    var ackTime = DateTime.Now.ToString("dd MMM yyyy hh:mm tt");
                    var yearSec = memberYr.HasValue && !string.IsNullOrWhiteSpace(memberDto?.Section ?? od.Section)
                        ? $"Year {memberYr} - Section {memberDto?.Section ?? od.Section}"
                        : (!string.IsNullOrWhiteSpace(od.Section) ? $"Section {od.Section}" : "");

                    foreach (var cs in recipientStaff)
                    {
                        _emailQueue.Enqueue(new EmailJob
                        {
                            Type = "EventCoordinatorAck",
                            ToEmail = cs.Email!,
                            StaffName = cs.Name,
                            StudentName = od.StudentName ?? "",
                            RegisterNumber = od.registerNumber ?? "",
                            Department = od.department ?? "",
                            YearSection = yearSec,
                            CompetitionType = od.CompetitionType ?? "",
                            EventName = od.Event ?? "",
                            FromDate = od.FromDate ?? "",
                            ToDate = od.ToDate ?? "",
                            OdId = od.OdId,
                            IsGroup = od.IsGroupOd,
                            GroupName = od.GroupName ?? "",
                            RegisterNumbers = od.RegisterNumbers ?? "",
                            CollegeIndustry = od.CollegeIndustry ?? "",
                            StartTime = od.StartTime,
                            EndTime = od.EndTime,
                            EventCoordinatorName = authStaff.Name,
                            EventCoordinatorStatus = "Member Rejected",
                            EventCoordinatorActionDate = ackTime,
                            EventCoordinatorRemarks = (req?.Reason ?? "").Trim(),
                            MemberName = memberDto?.Name ?? req?.RegisterNumber,
                            MemberRegisterNumber = req?.RegisterNumber?.Trim(),
                            IsDateEdited = od.IsDateEdited,
                            OriginalFromDate = od.OriginalFromDate,
                            OriginalToDate = od.OriginalToDate,
                            OriginalStartTime = od.OriginalStartTime,
                            OriginalEndTime = od.OriginalEndTime
                        });
                    }
                    emailStatus = "queued";
                }
            }
            catch (Exception ex)
            {
                emailStatus = "failed";
                emailDetail = ex.Message;
            }

            return Ok(new
            {
                od.OdId,
                od.EventCoordinatorStatus,
                od.EventCoordinatorRejectedRegisterNumbers,
                od.EventCoordinatorMemberRemarks,
                od.FromDate,
                od.ToDate,
                od.StartTime,
                od.EndTime,
                od.NumberOfDays,
                od.IsDateEdited,
                od.DateEditedBy,
                od.OriginalFromDate,
                od.OriginalToDate,
                od.OriginalStartTime,
                od.OriginalEndTime,
                emailStatus,
                emailDetail
            });
        }

        [Authorize(Roles = "Staff")]
        [HttpPut("EventCoordinatorUpdateDateTime/{odId}")]
        public async Task<IActionResult> EventCoordinatorUpdateDateTime(int odId, [FromBody] EventCoordinatorDateTimeRequest? req)
        {
            var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                return Unauthorized(new { message = "Invalid or missing staff authentication token." });

            var authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            if (!authStaff.HasEventCoordinatorRole)
                return StatusCode(403, new { message = "Only an Event Coordinator can update competition OD dates/times." });

            var res = await _odService.UpdateEventCoordinatorDateTimeAsync(
                odId,
                authStaffId,
                req?.FromDate ?? "",
                req?.ToDate ?? req?.FromDate ?? "",
                req?.StartTime,
                req?.EndTime);

            if (!res.Success || res.Od == null)
                return StatusCode(res.StatusCode, new { message = res.Error ?? "Failed to update OD date/time." });

            var od = res.Od;
            string emailStatus = "not_applicable";
            try
            {
                var involvedSections = await _odService.GetInvolvedSectionsAsync(od);
                var targetDept = (od.department ?? "").Trim().ToLower();
                var normalizedInvolved = involvedSections.Select(NormalizeSection).Where(s => !string.IsNullOrEmpty(s)).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var allStaff = await _staffService.GetAllStaffSummaryAsync();
                var recipientStaff = allStaff.Where(s =>
                    s.IsActive && s.HasClassCoordinatorRole && !string.IsNullOrEmpty(s.Email) &&
                    s.Department != null && s.Department.Trim().ToLower() == targetDept &&
                    (normalizedInvolved.Count == 0 || (s.Section != null && normalizedInvolved.Contains(NormalizeSection(s.Section))))
                ).ToList();

                if (recipientStaff.Count > 0)
                {
                    var ackTime = DateTime.Now.ToString("dd MMM yyyy hh:mm tt");
                    foreach (var cs in recipientStaff)
                    {
                        _emailQueue.Enqueue(new EmailJob
                        {
                            Type = "EventCoordinatorAck",
                            ToEmail = cs.Email!,
                            StaffName = cs.Name,
                            StudentName = od.StudentName ?? "",
                            RegisterNumber = od.registerNumber ?? "",
                            Department = od.department ?? "",
                            CompetitionType = od.CompetitionType ?? "",
                            EventName = od.Event ?? "",
                            FromDate = od.FromDate ?? "",
                            ToDate = od.ToDate ?? "",
                            OdId = od.OdId,
                            IsGroup = od.IsGroupOd,
                            GroupName = od.GroupName ?? "",
                            RegisterNumbers = od.RegisterNumbers ?? "",
                            CollegeIndustry = od.CollegeIndustry ?? "",
                            StartTime = od.StartTime,
                            EndTime = od.EndTime,
                            EventCoordinatorName = authStaff.Name,
                            EventCoordinatorStatus = od.EventCoordinatorStatus ?? "Approved",
                            EventCoordinatorActionDate = ackTime,
                            EventCoordinatorRemarks = "Event Coordinator updated OD date/time",
                            IsDateEdited = od.IsDateEdited,
                            OriginalFromDate = od.OriginalFromDate,
                            OriginalToDate = od.OriginalToDate,
                            OriginalStartTime = od.OriginalStartTime,
                            OriginalEndTime = od.OriginalEndTime
                        });
                    }
                    emailStatus = "queued";
                }
            }
            catch { emailStatus = "failed"; }

            return Ok(new
            {
                od.OdId,
                od.FromDate,
                od.ToDate,
                od.StartTime,
                od.EndTime,
                od.NumberOfDays,
                od.IsDateEdited,
                od.DateEditedBy,
                od.OriginalFromDate,
                od.OriginalToDate,
                od.OriginalStartTime,
                od.OriginalEndTime,
                emailStatus
            });
        }

        // Approve/Reject by faculty — then email HOD with clickable buttons.
        // Authenticated Staff ID extracted from JWT ClaimTypes.NameIdentifier.
        [Authorize(Roles = "Staff")]
        [HttpPut("Approve/{odId}")]
        public async Task<IActionResult> Approve(
            int odId,
            [FromQuery] string status,
            [FromQuery] int? staffId = null,
            [FromQuery] bool overrideAck = false,
            [FromQuery] string? overrideReason = null)
        {
            if (string.IsNullOrEmpty(status))
                return BadRequest("Status is required");

            if (status != "Approved" && status != "Rejected")
                return BadRequest("Status must be Approved or Rejected");

            var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
            {
                return Unauthorized(new { message = "Invalid or missing staff authentication token." });
            }

            // Per-request active check — blocks deactivated Staff who still hold a valid JWT
            var authStaff = await _staffService.GetStaffAuthInfoAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            if (!authStaff.HasClassCoordinatorRole)
                return StatusCode(403, new { message = "Event Coordinators cannot approve or reject Class Staff OD decisions. Use Event Coordinator acknowledgement instead." });

            // Block approve/reject once the OD is already ongoing (today falls
            // within its From/To range) — the decision window is meant to
            // close once the OD has actually started, not just once it ends.
            var existing = await _odService.GetOdApplyByIdAsync(odId);
            if (existing == null) return NotFound("OD request not found");
            if (IsOdOngoing(existing.FromDate, existing.ToDate))
                return BadRequest("This OD is already ongoing and can no longer be approved or rejected.");

            StaffApprovalResult approvalResult;
            try
            {
                approvalResult = await _odService.ApproveByStaffWithOverrideAsync(odId, status, authStaffId, overrideAck, overrideReason);
            }
            catch (UnauthorizedAccessException ex)
            {
                return StatusCode(403, new { message = ex.Message });
            }
            catch (InvalidOperationException ex)
            {
                // Thrown when this staff has no students from their own
                // section on this OD — nothing for them to decide.
                return BadRequest(ex.Message);
            }
            if (approvalResult.Od == null) return NotFound("OD request not found");

            if (approvalResult.RequiresOverride)
            {
                return Conflict(new
                {
                    requiresOverride = true,
                    eventCoordinatorStatus = approvalResult.EventCoordinatorStatus,
                    message = approvalResult.Message
                });
            }

            var od = approvalResult.Od;

            // Tracks whether the HOD notification email actually went out, and
            // why not if it didn't — this used to be swallowed silently, so
            // staff had no way of knowing the HOD was never notified.
            string emailStatus = "not_applicable";
            string emailDetail = null;

            // Only notify HOD once the OD's OVERALL FacultyStatus has actually
            // become "Approved" (and not already emailed) — for a multi-section group OD, that only
            // happens after EVERY involved section has made its own decision,
            // not just this one staff's own section.
            if (approvalResult.ShouldEmailHod)
            {
                try
                {
                    var hods = await _hodService.GetAllHodSummaryAsync();
                    var hod = hods.FirstOrDefault(h =>
                        h.Department != null &&
                        h.Department.Trim().ToLower() == (od.department ?? "").Trim().ToLower());

                    if (hod == null)
                    {
                        emailStatus = "failed";
                        emailDetail = $"No HOD record found for department '{od.department}'. " +
                                      "Check that a HOD exists with this exact department name.";
                        Console.WriteLine($"[Email] HOD notify skipped — {emailDetail}");
                    }
                    else if (string.IsNullOrWhiteSpace(hod.Email))
                    {
                        emailStatus = "failed";
                        emailDetail = $"HOD '{hod.Name}' (department '{hod.Department}') has no Email set on their account.";
                        Console.WriteLine($"[Email] HOD notify skipped — {emailDetail}");
                    }
                    else
                    {
                        var dto = (await _odService.AttachCertificatesAsync(new List<OdApply> { od })).FirstOrDefault();
                        var yearSec = dto?.Year.HasValue == true && !string.IsNullOrWhiteSpace(od.Section)
                            ? $"Year {dto.Year} - Section {od.Section}"
                            : (!string.IsNullOrWhiteSpace(od.Section) ? $"Section {od.Section}" : "");

                        _emailQueue.Enqueue(new EmailJob
                        {
                            Type = "Approval",
                            ToEmail = hod.Email,
                            HodName = hod.Name,
                            StudentName = od.StudentName ?? "",
                            RegisterNumber = od.registerNumber ?? "",
                            EventName = od.Event ?? "",
                            Department = od.department ?? "",
                            YearSection = yearSec,
                            CompetitionType = od.CompetitionType ?? "",
                            FromDate = od.FromDate ?? "",
                            ToDate = od.ToDate ?? "",
                            OdId = od.OdId,
                            IsGroup = od.IsGroupOd,
                            GroupName = od.GroupName ?? "",
                            RegisterNumbers = od.RegisterNumbers ?? "",
                            CollegeIndustry = od.CollegeIndustry ?? "",
                            StartTime = od.StartTime,
                            EndTime = od.EndTime,
                            EventCoordinatorStatus = od.RequiresEventCoordinatorAck ? od.EventCoordinatorStatus : null,
                            EventCoordinatorName = od.EventCoordinatorName,
                            StaffOverrideUsed = od.StaffOverrideUsed,
                            StaffOverrideByName = od.StaffOverrideByName,
                            StaffOverrideReason = od.StaffOverrideReason
                        });
                        emailStatus = "queued";
                    }
                }
                catch (Exception ex)
                {
                    emailStatus = "failed";
                    // Include the inner exception too — SMTP auth/connection
                    // failures (e.g. a revoked Gmail app password) usually put
                    // the real reason there, not in ex.Message.
                    emailDetail = ex.InnerException != null
                        ? $"{ex.Message} | Inner: {ex.InnerException.Message}"
                        : ex.Message;
                    Console.WriteLine($"[Email] HOD notify FAILED — {emailDetail}");
                }
            }

            return Ok(new
            {
                od.OdId,
                od.FacultyStatus,
                od.HodStatus,
                od.StaffOverrideUsed,
                od.StaffOverrideByName,
                od.StaffOverrideReason,
                emailStatus,
                emailDetail
            });
        }

        // True while today falls within the OD's own From/To date range —
        // used to lock out approve/reject once the OD has actually started.
        // True once today is on/after the OD's own FromDate — covers an OD
        // currently in progress AND one whose dates are already fully over.
        private static bool IsOdOngoing(string? fromDateRaw, string? toDateRaw)
        {
            if (!DateTime.TryParse(fromDateRaw, out var from))
                return false;
            var today = DateTime.Today;
            return today >= from.Date;
        }

        // Helper to normalize section strings ("Section A", "Class A", "Sec A", "A" -> "a")
        private static string NormalizeSection(string? sec)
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