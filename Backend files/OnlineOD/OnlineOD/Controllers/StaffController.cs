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
                else
                {
                    return BadRequest(new { message = "Role must be either 'Class Coordinator' or 'Event Coordinator'." });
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
                    else
                    {
                        return BadRequest(new { message = "Role must be either 'Class Coordinator' or 'Event Coordinator'." });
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

            var match = allStaff.FirstOrDefault(s =>
                (s.Department ?? "").Trim().ToLower() == dept &&
                (string.IsNullOrEmpty(sec)
                    ? string.IsNullOrEmpty(s.Section)
                    : NormalizeSection(s.Section) == NormalizeSection(sec)));

            // Fall back to any staff in the department if no exact section match
            match ??= allStaff.FirstOrDefault(s => (s.Department ?? "").Trim().ToLower() == dept);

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
            if (dto == null || string.IsNullOrEmpty(dto.Name) || string.IsNullOrEmpty(dto.Password))
                return BadRequest("Username and Password are required");

            var staff = await _staffService.LoginAsync(dto.Name, dto.Password);
            if (staff == null)
                return Unauthorized("Invalid username or password");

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
                token = token
            });
        }

        // GET /api/Faculty/PendingODs/{department}?section=B
        // The optional section filter restricts results to only the OD
        // requests from students in that exact class section — this is what
        // makes a Section-B student's request visible only to Section-B
        // staff instead of every staff member in the department.
        [Authorize(Roles = "Staff,Admin")]
        [HttpGet("PendingODs/{department}")]
        public async Task<IActionResult> GetPendingODs(string department, [FromQuery] string? section = null)
        {
            if (User.IsInRole("Staff"))
            {
                var staffIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                if (string.IsNullOrEmpty(staffIdClaim) || !int.TryParse(staffIdClaim, out var authStaffId) || authStaffId <= 0)
                    return Unauthorized(new { message = "Invalid or missing staff authentication token." });

                var authStaff = await _staffService.GetStaffByIdAsync(authStaffId);
                if (authStaff == null || !authStaff.IsActive)
                    return StatusCode(403, new { message = "Your staff account has been deactivated." });

                // Strictly enforce staff member's actual assigned department and section
                department = authStaff.Department ?? "";
                section = authStaff.Section;
            }

            var ods = await _odService.GetByDepartmentAsync(department, section);
            var withCerts = await _odService.AttachCertificatesAsync(ods);
            return Ok(withCerts);
        }

        // Approve/Reject by faculty — then email HOD with clickable buttons.
        // Authenticated Staff ID extracted from JWT ClaimTypes.NameIdentifier.
        [Authorize(Roles = "Staff")]
        [HttpPut("Approve/{odId}")]
        public async Task<IActionResult> Approve(int odId, [FromQuery] string status, [FromQuery] int? staffId = null)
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
            var authStaff = await _staffService.GetStaffByIdAsync(authStaffId);
            if (authStaff == null || !authStaff.IsActive)
                return StatusCode(403, new { message = "Your staff account has been deactivated." });

            // Block approve/reject once the OD is already ongoing (today falls
            // within its From/To range) — the decision window is meant to
            // close once the OD has actually started, not just once it ends.
            var existing = await _odService.GetOdApplyByIdAsync(odId);
            if (existing == null) return NotFound("OD request not found");
            if (IsOdOngoing(existing.FromDate, existing.ToDate))
                return BadRequest("This OD is already ongoing and can no longer be approved or rejected.");

            OdApply? od;
            try
            {
                od = await _odService.ApproveByStaffAsync(odId, status, authStaffId);
            }
            catch (InvalidOperationException ex)
            {
                // Thrown when this staff has no students from their own
                // section on this OD — nothing for them to decide.
                return BadRequest(ex.Message);
            }
            if (od == null) return NotFound("OD request not found");

            // Tracks whether the HOD notification email actually went out, and
            // why not if it didn't — this used to be swallowed silently, so
            // staff had no way of knowing the HOD was never notified.
            string emailStatus = "not_applicable";
            string emailDetail = null;

            // Only notify HOD once the OD's OVERALL FacultyStatus has actually
            // become "Approved" — for a multi-section group OD, that only
            // happens after EVERY involved section has made its own decision,
            // not just this one staff's own section.
            if (od.FacultyStatus == "Approved")
            {
                try
                {
                    var hods = await _hodService.GetAllHodAsync();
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
                        _emailQueue.Enqueue(new EmailJob
                        {
                            Type = "Approval",
                            ToEmail = hod.Email,
                            HodName = hod.Name,
                            StudentName = od.StudentName ?? "",
                            RegisterNumber = od.registerNumber ?? "",
                            EventName = od.Event ?? "",
                            Department = od.department ?? "",
                            FromDate = od.FromDate ?? "",
                            ToDate = od.ToDate ?? "",
                            OdId = od.OdId,
                            IsGroup = od.IsGroupOd,
                            GroupName = od.GroupName ?? "",
                            RegisterNumbers = od.RegisterNumbers ?? "",
                            CollegeIndustry = od.CollegeIndustry ?? "",
                            StartTime = od.StartTime,
                            EndTime = od.EndTime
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