using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Data;
using OnlineOD.Models;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace OnlineOD.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class SettingsController : ControllerBase
    {
        private readonly ApplicationDbContext _context;

        public SettingsController(ApplicationDbContext context)
        {
            _context = context;
        }

        // GET /api/Settings
        // Returns all system settings (OD prefix, calendar colors, etc.)
        [AllowAnonymous]
        [HttpGet]
        public async Task<IActionResult> GetSettings()
        {
            var settings = await _context.SystemSettings.AsNoTracking().ToListAsync();
            var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            // Defaults
            map["odIdPrefix"] = "OD";
            map["calendarWeekendColor"] = "#ef4444";
            map["calendarHolidayColor"] = "#dc2626";
            map["calendarExamColor"] = "#f59e0b";
            map["calendarTodayColor"] = "#6366f1";
            map["calendarWorkingDayColor"] = "#10b981";

            foreach (var s in settings)
            {
                if (!string.IsNullOrWhiteSpace(s.Key))
                {
                    map[s.Key] = s.Value ?? string.Empty;
                }
            }

            return Ok(map);
        }

        // PUT /api/Settings
        // Updates system settings (Admin only)
        [Authorize(Roles = "Admin")]
        [HttpPut]
        public async Task<IActionResult> UpdateSettings([FromBody] Dictionary<string, string> updates)
        {
            if (updates == null || updates.Count == 0)
                return BadRequest("No settings provided.");

            foreach (var kvp in updates)
            {
                var key = kvp.Key?.Trim();
                if (string.IsNullOrEmpty(key)) continue;

                var val = kvp.Value?.Trim() ?? string.Empty;

                // Validate prefix (alphanumeric and dashes/underscores only, max 10 chars)
                if (key.Equals("odIdPrefix", StringComparison.OrdinalIgnoreCase))
                {
                    if (val.Length > 10 || System.Text.RegularExpressions.Regex.IsMatch(val, @"[^a-zA-Z0-9_\-]"))
                    {
                        return BadRequest("OD ID Prefix must be alphanumeric (up to 10 characters, optional - or _).");
                    }
                }

                // Validate colors (hex format #RGB or #RRGGBB)
                if (key.StartsWith("calendar", StringComparison.OrdinalIgnoreCase) && key.EndsWith("Color", StringComparison.OrdinalIgnoreCase))
                {
                    if (!string.IsNullOrEmpty(val) && !System.Text.RegularExpressions.Regex.IsMatch(val, @"^#(?:[0-9a-fA-F]{3}){1,2}$"))
                    {
                        return BadRequest($"Invalid color format for {key}. Use hex format e.g. #ef4444");
                    }
                }

                var existing = await _context.SystemSettings.FirstOrDefaultAsync(s => s.Key.ToLower() == key.ToLower());
                if (existing != null)
                {
                    existing.Value = val;
                    existing.UpdatedAt = DateTime.UtcNow;
                }
                else
                {
                    _context.SystemSettings.Add(new SystemSetting
                    {
                        Key = key,
                        Value = val,
                        UpdatedAt = DateTime.UtcNow
                    });
                }
            }

            await _context.SaveChangesAsync();
            return Ok(new { message = "Settings updated successfully." });
        }

        // GET /api/Settings/Academic
        [Authorize(Roles = "Student,Staff,HOD,Admin")]
        [HttpGet("Academic")]
        public async Task<IActionResult> GetAcademicSemesters([FromQuery] string? category = null, [FromQuery] int? year = null)
        {
            var query = _context.AcademicSemesters.AsNoTracking().AsQueryable();

            if (!string.IsNullOrWhiteSpace(category))
            {
                var cat = category.Trim().ToUpper();
                query = query.Where(a => a.Category.ToUpper() == cat);
            }

            if (year.HasValue && year.Value > 0)
            {
                query = query.Where(a => a.Year == year.Value);
            }

            var list = await query
                .OrderBy(a => a.Category)
                .ThenBy(a => a.Year)
                .ThenBy(a => a.Semester)
                .ToListAsync();

            return Ok(list);
        }

        public class AcademicSemesterDto
        {
            public int? Id { get; set; }
            public string Category { get; set; } = "UG";
            public int Year { get; set; }
            public int Semester { get; set; }
            public string StartDate { get; set; }
            public string EndDate { get; set; }
        }

        // POST /api/Settings/Academic
        [Authorize(Roles = "Admin")]
        [HttpPost("Academic")]
        public async Task<IActionResult> SaveAcademicSemester([FromBody] AcademicSemesterDto dto)
        {
            if (dto == null) return BadRequest("Data is required.");

            var cat = (dto.Category ?? "UG").Trim().ToUpper();
            if (cat != "UG" && cat != "PG")
                return BadRequest("Category must be either 'UG' or 'PG'.");

            if (dto.Year < 1 || dto.Year > 5)
                return BadRequest("Year must be between 1 and 5.");

            if (dto.Semester < 1 || dto.Semester > 10)
                return BadRequest("Semester must be between 1 and 10.");

            if (string.IsNullOrWhiteSpace(dto.StartDate) || string.IsNullOrWhiteSpace(dto.EndDate))
                return BadRequest("Start Date and End Date are required.");

            if (!DateTime.TryParse(dto.StartDate, out var start) || !DateTime.TryParse(dto.EndDate, out var end))
                return BadRequest("Invalid date format. Use YYYY-MM-DD.");

            if (start > end)
                return BadRequest("Start Date must be earlier than or equal to End Date.");

            var startStr = start.ToString("yyyy-MM-dd");
            var endStr = end.ToString("yyyy-MM-dd");

            // Overlap check for same category + year + semester (excluding current item if edit)
            var sameScopeSemesters = await _context.AcademicSemesters
                .Where(a => a.Category.ToUpper() == cat && a.Year == dto.Year && a.Semester == dto.Semester && (!dto.Id.HasValue || a.Id != dto.Id.Value))
                .ToListAsync();

            var overlaps = sameScopeSemesters
                .Any(a => string.Compare(a.StartDate, endStr, StringComparison.OrdinalIgnoreCase) <= 0 && string.Compare(a.EndDate, startStr, StringComparison.OrdinalIgnoreCase) >= 0);

            if (overlaps)
                return BadRequest($"An academic semester period for {cat} Year {dto.Year} Semester {dto.Semester} already overlaps with the selected date range.");

            if (dto.Id.HasValue && dto.Id.Value > 0)
            {
                var existing = await _context.AcademicSemesters.FindAsync(dto.Id.Value);
                if (existing == null) return NotFound("Academic semester not found.");

                existing.Category = cat;
                existing.Year = dto.Year;
                existing.Semester = dto.Semester;
                existing.StartDate = startStr;
                existing.EndDate = endStr;
            }
            else
            {
                var entity = new AcademicSemester
                {
                    Category = cat,
                    Year = dto.Year,
                    Semester = dto.Semester,
                    StartDate = startStr,
                    EndDate = endStr,
                    CreatedAt = DateTime.UtcNow
                };
                _context.AcademicSemesters.Add(entity);
            }

            await _context.SaveChangesAsync();
            return Ok(new { message = "Academic semester saved successfully." });
        }

        // DELETE /api/Settings/Academic/{id}
        [Authorize(Roles = "Admin")]
        [HttpDelete("Academic/{id}")]
        public async Task<IActionResult> DeleteAcademicSemester(int id)
        {
            var existing = await _context.AcademicSemesters.FindAsync(id);
            if (existing == null) return NotFound();

            _context.AcademicSemesters.Remove(existing);
            await _context.SaveChangesAsync();
            return NoContent();
        }

        public class CompetitionTypeDto
        {
            public string? Name { get; set; }
        }

        // GET /api/Settings/CompetitionTypes
        [Authorize(Roles = "Student,Staff,HOD,Admin")]
        [HttpGet("CompetitionTypes")]
        public async Task<IActionResult> GetCompetitionTypes()
        {
            var types = await _context.CompetitionTypes
                .AsNoTracking()
                .OrderBy(c => c.Name)
                .ToListAsync();

            var eventCounts = await _context.Events
                .Where(e => e.CompetitionTypeId != null)
                .GroupBy(e => e.CompetitionTypeId!.Value)
                .Select(g => new { TypeId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TypeId, x => x.Count);

            var staffCounts = await _context.Staffs
                .Where(s => s.CompetitionTypeId != null)
                .GroupBy(s => s.CompetitionTypeId!.Value)
                .Select(g => new { TypeId = g.Key, Count = g.Count() })
                .ToDictionaryAsync(x => x.TypeId, x => x.Count);

            var result = types.Select(t => new
            {
                id = t.Id,
                name = t.Name,
                createdAt = t.CreatedAt,
                updatedAt = t.UpdatedAt,
                eventCount = eventCounts.GetValueOrDefault(t.Id, 0),
                staffCount = staffCounts.GetValueOrDefault(t.Id, 0)
            }).ToList();

            return Ok(result);
        }

        // POST /api/Settings/CompetitionTypes
        [Authorize(Roles = "Admin")]
        [HttpPost("CompetitionTypes")]
        public async Task<IActionResult> CreateCompetitionType([FromBody] CompetitionTypeDto dto)
        {
            if (dto == null || string.IsNullOrWhiteSpace(dto.Name))
                return BadRequest(new { message = "Competition type name is required." });

            var cleanName = dto.Name.Trim();
            if (cleanName.Length > 150)
                return BadRequest(new { message = "Competition type name cannot exceed 150 characters." });

            var duplicateExists = await _context.CompetitionTypes
                .AnyAsync(c => c.Name.ToLower() == cleanName.ToLower());
            if (duplicateExists)
                return Conflict(new { message = $"Competition type '{cleanName}' already exists." });

            var entity = new CompetitionType
            {
                Name = cleanName,
                CreatedAt = DateTime.UtcNow
            };

            _context.CompetitionTypes.Add(entity);
            await _context.SaveChangesAsync();

            return Ok(new
            {
                message = "Competition type added successfully.",
                competitionType = new
                {
                    id = entity.Id,
                    name = entity.Name,
                    createdAt = entity.CreatedAt,
                    updatedAt = entity.UpdatedAt,
                    eventCount = 0,
                    staffCount = 0
                }
            });
        }

        // PUT /api/Settings/CompetitionTypes/{id}
        [Authorize(Roles = "Admin")]
        [HttpPut("CompetitionTypes/{id}")]
        public async Task<IActionResult> UpdateCompetitionType(int id, [FromBody] CompetitionTypeDto dto)
        {
            if (dto == null || string.IsNullOrWhiteSpace(dto.Name))
                return BadRequest(new { message = "Competition type name is required." });

            var cleanName = dto.Name.Trim();
            if (cleanName.Length > 150)
                return BadRequest(new { message = "Competition type name cannot exceed 150 characters." });

            var existing = await _context.CompetitionTypes.FindAsync(id);
            if (existing == null)
                return NotFound(new { message = "Competition type not found." });

            var duplicateExists = await _context.CompetitionTypes
                .AnyAsync(c => c.Id != id && c.Name.ToLower() == cleanName.ToLower());
            if (duplicateExists)
                return Conflict(new { message = $"Competition type '{cleanName}' already exists." });

            existing.Name = cleanName;
            existing.UpdatedAt = DateTime.UtcNow;
            await _context.SaveChangesAsync();

            var eventCount = await _context.Events.CountAsync(e => e.CompetitionTypeId == id);
            var staffCount = await _context.Staffs.CountAsync(s => s.CompetitionTypeId == id);

            return Ok(new
            {
                message = "Competition type updated successfully.",
                competitionType = new
                {
                    id = existing.Id,
                    name = existing.Name,
                    createdAt = existing.CreatedAt,
                    updatedAt = existing.UpdatedAt,
                    eventCount,
                    staffCount
                }
            });
        }

        // DELETE /api/Settings/CompetitionTypes/{id}
        [Authorize(Roles = "Admin")]
        [HttpDelete("CompetitionTypes/{id}")]
        public async Task<IActionResult> DeleteCompetitionType(int id)
        {
            var existing = await _context.CompetitionTypes.FindAsync(id);
            if (existing == null)
                return NotFound(new { message = "Competition type not found." });

            var eventCount = await _context.Events.CountAsync(e => e.CompetitionTypeId == id);
            var staffCount = await _context.Staffs.CountAsync(s => s.CompetitionTypeId == id);
            var odCount = await _context.OdApplies.CountAsync(o => o.CompetitionTypeId == id);

            if (eventCount > 0 || staffCount > 0 || odCount > 0)
            {
                var refs = new List<string>();
                if (eventCount > 0) refs.Add($"{eventCount} event{(eventCount == 1 ? "" : "s")}");
                if (staffCount > 0) refs.Add($"{staffCount} staff assignment{(staffCount == 1 ? "" : "s")}");
                if (odCount > 0) refs.Add($"{odCount} OD application{(odCount == 1 ? "" : "s")}");

                return Conflict(new
                {
                    message = $"Cannot delete '{existing.Name}' because it is currently used by {string.Join(" and ", refs)}. Please reassign or remove those references first.",
                    eventCount,
                    staffCount,
                    odCount
                });
            }

            _context.CompetitionTypes.Remove(existing);
            await _context.SaveChangesAsync();

            return Ok(new { message = "Competition type deleted successfully." });
        }

        // ============================================================
        // FORM TEMPLATE MANAGEMENT (Admin Settings -> Form Template)
        // ============================================================

        private static readonly HashSet<string> AllowedLogoExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"
        };

        private static readonly HashSet<string> AllowedLogoMimes = new(StringComparer.OrdinalIgnoreCase)
        {
            "image/png", "image/jpeg", "image/jpg", "image/pjpeg", "image/gif", "image/webp", "image/svg+xml"
        };

        private const long MaxLogoBytes = 2 * 1024 * 1024; // 2 MB per logo
        private const int MaxLogosPerSide = 6;

        private async Task<FormTemplate> EnsureDefaultTemplateExistsAsync()
        {
            var existingDefault = await _context.FormTemplates
                .Include(t => t.Logos)
                .OrderBy(t => t.Id)
                .FirstOrDefaultAsync(t => t.IsDefault);

            if (existingDefault != null)
                return existingDefault;

            bool anyActive = await _context.FormTemplates.AnyAsync(t => t.IsActive);
            var def = new FormTemplate
            {
                TemplateName = "Default Template",
                CollegeName = "Nandha Arts and Science College (Autonomous)",
                CollegeAddress = "(Affiliated to Bharathiar University, Coimbatore)\nRecognized under section 2(f) and 12(B) of the UGC Act 1956,\nApproved by AICTE, New Delhi & Re-Accredited by NAAC with 'B+' Grade",
                IsDefault = true,
                IsActive = !anyActive,
                CreatedAt = DateTime.UtcNow
            };
            _context.FormTemplates.Add(def);
            await _context.SaveChangesAsync();
            return def;
        }

        private static object MapFormTemplateDto(FormTemplate t)
        {
            var orderedLogos = (t.Logos ?? Enumerable.Empty<FormTemplateLogo>())
                .OrderBy(l => l.DisplayOrder)
                .ThenBy(l => l.Id)
                .ToList();

            return new
            {
                id = t.Id,
                templateName = t.TemplateName,
                collegeName = t.CollegeName,
                collegeAddress = t.CollegeAddress ?? "",
                isDefault = t.IsDefault,
                isActive = t.IsActive,
                createdAt = t.CreatedAt,
                updatedAt = t.UpdatedAt,
                leftLogos = orderedLogos
                    .Where(l => string.Equals(l.Side, "Left", StringComparison.OrdinalIgnoreCase))
                    .Select(l => new
                    {
                        id = l.Id,
                        side = "Left",
                        displayOrder = l.DisplayOrder,
                        fileName = l.FileName,
                        contentType = l.ContentType,
                        imageData = l.ImageData
                    }).ToList(),
                rightLogos = orderedLogos
                    .Where(l => string.Equals(l.Side, "Right", StringComparison.OrdinalIgnoreCase))
                    .Select(l => new
                    {
                        id = l.Id,
                        side = "Right",
                        displayOrder = l.DisplayOrder,
                        fileName = l.FileName,
                        contentType = l.ContentType,
                        imageData = l.ImageData
                    }).ToList()
            };
        }

        private static async Task<(bool Ok, string Error, FormTemplateLogo? Logo)> ValidateAndBuildLogoAsync(
            IFormFile file, string side, int displayOrder)
        {
            if (file == null || file.Length == 0)
                return (false, $"{side} logo file cannot be empty.", null);

            if (file.Length > MaxLogoBytes)
                return (false, $"{side} logo '{file.FileName}' exceeds the maximum allowed size of 2 MB.", null);

            var ext = Path.GetExtension(file.FileName ?? string.Empty).ToLowerInvariant();
            if (!AllowedLogoExtensions.Contains(ext))
                return (false, $"Invalid logo file extension '{ext}'. Allowed: PNG, JPG, JPEG, GIF, WEBP, SVG.", null);

            var mime = (file.ContentType ?? string.Empty).Trim().ToLowerInvariant();
            if (!AllowedLogoMimes.Contains(mime))
                return (false, $"Invalid logo content type '{mime}'. Only image files are allowed.", null);

            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            var bytes = ms.ToArray();

            // Basic header/signature verification matching declared image type
            if (ext == ".svg" || mime == "image/svg+xml")
            {
                var svgText = Encoding.UTF8.GetString(bytes);
                if (!svgText.Contains("<svg", StringComparison.OrdinalIgnoreCase))
                    return (false, $"'{file.FileName}' is not a valid SVG image.", null);
                if (Regex.IsMatch(svgText, @"<\s*script|\bon[a-z]+\s*=|javascript:", RegexOptions.IgnoreCase))
                    return (false, $"'{file.FileName}' contains disallowed scripting content.", null);
                mime = "image/svg+xml";
            }
            else if (ext == ".png")
            {
                if (bytes.Length < 8 || bytes[0] != 0x89 || bytes[1] != 0x50 || bytes[2] != 0x4E || bytes[3] != 0x47)
                    return (false, $"'{file.FileName}' is not a valid PNG file.", null);
                mime = "image/png";
            }
            else if (ext == ".jpg" || ext == ".jpeg")
            {
                if (bytes.Length < 3 || bytes[0] != 0xFF || bytes[1] != 0xD8 || bytes[2] != 0xFF)
                    return (false, $"'{file.FileName}' is not a valid JPEG file.", null);
                mime = "image/jpeg";
            }
            else if (ext == ".gif")
            {
                if (bytes.Length < 6 || !(Encoding.ASCII.GetString(bytes, 0, 6).StartsWith("GIF8")))
                    return (false, $"'{file.FileName}' is not a valid GIF file.", null);
                mime = "image/gif";
            }
            else if (ext == ".webp")
            {
                if (bytes.Length < 12 || Encoding.ASCII.GetString(bytes, 0, 4) != "RIFF" || Encoding.ASCII.GetString(bytes, 8, 4) != "WEBP")
                    return (false, $"'{file.FileName}' is not a valid WEBP file.", null);
                mime = "image/webp";
            }

            var cleanFileName = Path.GetFileName(file.FileName ?? $"{side.ToLower()}_logo{ext}");
            if (cleanFileName.Length > 250) cleanFileName = cleanFileName[..250];

            return (true, string.Empty, new FormTemplateLogo
            {
                Side = side,
                DisplayOrder = displayOrder,
                FileName = cleanFileName,
                ContentType = mime,
                ImageData = $"data:{mime};base64,{Convert.ToBase64String(bytes)}",
                CreatedAt = DateTime.UtcNow
            });
        }

        public class LogoOrderSlotDto
        {
            public int? ExistingId { get; set; }
            public int? NewIndex { get; set; }
        }

        public class FormTemplateSaveRequest
        {
            public string? TemplateName { get; set; }
            public string? CollegeName { get; set; }
            public string? CollegeAddress { get; set; }
            public bool ActivateNow { get; set; }
            public string? LeftLogoOrderJson { get; set; }
            public string? RightLogoOrderJson { get; set; }
            public List<IFormFile>? LeftLogos { get; set; }
            public List<IFormFile>? RightLogos { get; set; }
        }

        // GET /api/Settings/FormTemplates/Active
        // Read-only active template endpoint for authenticated print form consumers.
        [Authorize(Roles = "Student,Staff,HOD,Admin")]
        [HttpGet("FormTemplates/Active")]
        public async Task<IActionResult> GetActiveFormTemplate()
        {
            var active = await _context.FormTemplates
                .AsNoTracking()
                .Include(t => t.Logos)
                .FirstOrDefaultAsync(t => t.IsActive);

            if (active == null)
            {
                active = await EnsureDefaultTemplateExistsAsync();
                if (!active.IsActive)
                {
                    active.IsActive = true;
                    await _context.SaveChangesAsync();
                }
            }

            return Ok(MapFormTemplateDto(active));
        }

        // GET /api/Settings/FormTemplates
        [Authorize(Roles = "Admin")]
        [HttpGet("FormTemplates")]
        public async Task<IActionResult> GetAllFormTemplates()
        {
            await EnsureDefaultTemplateExistsAsync();

            var list = await _context.FormTemplates
                .AsNoTracking()
                .Include(t => t.Logos)
                .OrderByDescending(t => t.IsDefault)
                .ThenByDescending(t => t.IsActive)
                .ThenByDescending(t => t.Id)
                .ToListAsync();

            // Guarantee invariant: if somehow none is active, repair Default active
            if (list.Count > 0 && !list.Any(t => t.IsActive))
            {
                var def = await _context.FormTemplates.Include(t => t.Logos).FirstOrDefaultAsync(t => t.IsDefault)
                       ?? await _context.FormTemplates.Include(t => t.Logos).FirstAsync();
                def.IsActive = true;
                await _context.SaveChangesAsync();
                var inList = list.First(x => x.Id == def.Id);
                inList.IsActive = true;
            }

            return Ok(list.Select(MapFormTemplateDto).ToList());
        }

        // POST /api/Settings/FormTemplates
        [Authorize(Roles = "Admin")]
        [HttpPost("FormTemplates")]
        [RequestSizeLimit(30 * 1024 * 1024)]
        public async Task<IActionResult> CreateFormTemplate([FromForm] FormTemplateSaveRequest req)
        {
            if (req == null)
                return BadRequest(new { message = "Template data is required." });

            var cleanCollegeName = (req.CollegeName ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(cleanCollegeName))
                return BadRequest(new { message = "College name is required." });
            if (cleanCollegeName.Length > 250)
                return BadRequest(new { message = "College name cannot exceed 250 characters." });

            var cleanTemplateName = string.IsNullOrWhiteSpace(req.TemplateName)
                ? cleanCollegeName
                : req.TemplateName.Trim();
            if (cleanTemplateName.Length > 150)
                return BadRequest(new { message = "Template name cannot exceed 150 characters." });
            if (cleanTemplateName.Equals("Default Template", StringComparison.OrdinalIgnoreCase))
                return BadRequest(new { message = "'Default Template' is reserved for the built-in template." });

            var cleanAddress = (req.CollegeAddress ?? string.Empty).Trim();
            if (cleanAddress.Length > 600)
                return BadRequest(new { message = "College address cannot exceed 600 characters." });

            var dup = await _context.FormTemplates
                .AnyAsync(t => t.TemplateName.ToLower() == cleanTemplateName.ToLower());
            if (dup)
                return Conflict(new { message = $"A template named '{cleanTemplateName}' already exists." });

            var leftFiles = req.LeftLogos ?? new List<IFormFile>();
            var rightFiles = req.RightLogos ?? new List<IFormFile>();
            if (leftFiles.Count > MaxLogosPerSide || rightFiles.Count > MaxLogosPerSide)
                return BadRequest(new { message = $"You can upload up to {MaxLogosPerSide} logos per side." });

            var builtLogos = new List<FormTemplateLogo>();
            for (int i = 0; i < leftFiles.Count; i++)
            {
                var res = await ValidateAndBuildLogoAsync(leftFiles[i], "Left", i);
                if (!res.Ok) return BadRequest(new { message = res.Error });
                builtLogos.Add(res.Logo!);
            }
            for (int i = 0; i < rightFiles.Count; i++)
            {
                var res = await ValidateAndBuildLogoAsync(rightFiles[i], "Right", i);
                if (!res.Ok) return BadRequest(new { message = res.Error });
                builtLogos.Add(res.Logo!);
            }

            await EnsureDefaultTemplateExistsAsync();

            return await ExecuteInTransactionAsync(async () =>
            {
                if (req.ActivateNow)
                {
                    var currentActive = await _context.FormTemplates.Where(t => t.IsActive).ToListAsync();
                    foreach (var cur in currentActive)
                    {
                        cur.IsActive = false;
                        cur.UpdatedAt = DateTime.UtcNow;
                    }
                    await _context.SaveChangesAsync();
                }

                var freshLogos = builtLogos.Select(l => new FormTemplateLogo
                {
                    Side = l.Side,
                    DisplayOrder = l.DisplayOrder,
                    FileName = l.FileName,
                    ContentType = l.ContentType,
                    ImageData = l.ImageData,
                    CreatedAt = l.CreatedAt
                }).ToList();

                var entity = new FormTemplate
                {
                    TemplateName = cleanTemplateName,
                    CollegeName = cleanCollegeName,
                    CollegeAddress = cleanAddress,
                    IsDefault = false,
                    IsActive = req.ActivateNow,
                    CreatedAt = DateTime.UtcNow,
                    Logos = freshLogos
                };

                _context.FormTemplates.Add(entity);
                await _context.SaveChangesAsync();

                return (Ok(new
                {
                    message = "Form template created successfully.",
                    template = MapFormTemplateDto(entity)
                }), true);
            });
        }

        // PUT /api/Settings/FormTemplates/{id}
        [Authorize(Roles = "Admin")]
        [HttpPut("FormTemplates/{id:int}")]
        [RequestSizeLimit(30 * 1024 * 1024)]
        public async Task<IActionResult> UpdateFormTemplate(int id, [FromForm] FormTemplateSaveRequest req)
        {
            if (req == null)
                return BadRequest(new { message = "Template data is required." });

            var existing = await _context.FormTemplates
                .AsNoTracking()
                .Include(t => t.Logos)
                .FirstOrDefaultAsync(t => t.Id == id);
            if (existing == null)
                return NotFound(new { message = "Form template not found." });

            if (existing.IsDefault)
                return BadRequest(new { message = "The built-in Default Template cannot be edited." });

            var cleanCollegeName = (req.CollegeName ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(cleanCollegeName))
                return BadRequest(new { message = "College name is required." });
            if (cleanCollegeName.Length > 250)
                return BadRequest(new { message = "College name cannot exceed 250 characters." });

            var cleanTemplateName = string.IsNullOrWhiteSpace(req.TemplateName)
                ? cleanCollegeName
                : req.TemplateName.Trim();
            if (cleanTemplateName.Length > 150)
                return BadRequest(new { message = "Template name cannot exceed 150 characters." });
            if (cleanTemplateName.Equals("Default Template", StringComparison.OrdinalIgnoreCase))
                return BadRequest(new { message = "'Default Template' is reserved for the built-in template." });

            var cleanAddress = (req.CollegeAddress ?? string.Empty).Trim();
            if (cleanAddress.Length > 600)
                return BadRequest(new { message = "College address cannot exceed 600 characters." });

            var dup = await _context.FormTemplates
                .AnyAsync(t => t.Id != id && t.TemplateName.ToLower() == cleanTemplateName.ToLower());
            if (dup)
                return Conflict(new { message = $"Another template named '{cleanTemplateName}' already exists." });

            var leftFiles = req.LeftLogos ?? new List<IFormFile>();
            var rightFiles = req.RightLogos ?? new List<IFormFile>();

            async Task<(bool Ok, string Error, List<FormTemplateLogo> Logos)> BuildSideLogosAsync(
                string side, string? orderJson, List<IFormFile> newFiles)
            {
                var existingSide = existing.Logos
                    .Where(l => string.Equals(l.Side, side, StringComparison.OrdinalIgnoreCase))
                    .ToDictionary(l => l.Id);

                var resultLogos = new List<FormTemplateLogo>();

                if (!string.IsNullOrWhiteSpace(orderJson))
                {
                    List<LogoOrderSlotDto>? slots;
                    try
                    {
                        slots = JsonSerializer.Deserialize<List<LogoOrderSlotDto>>(orderJson, new JsonSerializerOptions
                        {
                            PropertyNameCaseInsensitive = true
                        });
                    }
                    catch
                    {
                        return (false, $"Invalid {side.ToLower()} logo order payload.", resultLogos);
                    }

                    slots ??= new List<LogoOrderSlotDto>();
                    if (slots.Count > MaxLogosPerSide)
                        return (false, $"You can configure up to {MaxLogosPerSide} {side.ToLower()}-side logos.", resultLogos);

                    for (int idx = 0; idx < slots.Count; idx++)
                    {
                        var slot = slots[idx];
                        if (slot.ExistingId.HasValue)
                        {
                            if (!existingSide.TryGetValue(slot.ExistingId.Value, out var kept))
                                return (false, $"Referenced {side.ToLower()} logo ID {slot.ExistingId.Value} was not found.", resultLogos);

                            resultLogos.Add(new FormTemplateLogo
                            {
                                FormTemplateId = existing.Id,
                                Side = side,
                                DisplayOrder = idx,
                                FileName = kept.FileName,
                                ContentType = kept.ContentType,
                                ImageData = kept.ImageData,
                                CreatedAt = kept.CreatedAt
                            });
                        }
                        else if (slot.NewIndex.HasValue)
                        {
                            int fIdx = slot.NewIndex.Value;
                            if (fIdx < 0 || fIdx >= newFiles.Count)
                                return (false, $"Missing uploaded {side.ToLower()} logo file at index {fIdx}.", resultLogos);

                            var built = await ValidateAndBuildLogoAsync(newFiles[fIdx], side, idx);
                            if (!built.Ok) return (false, built.Error, resultLogos);
                            built.Logo!.FormTemplateId = existing.Id;
                            resultLogos.Add(built.Logo!);
                        }
                    }
                }
                else
                {
                    if (existingSide.Count + newFiles.Count > MaxLogosPerSide)
                        return (false, $"You can configure up to {MaxLogosPerSide} {side.ToLower()}-side logos.", resultLogos);

                    int order = 0;
                    foreach (var kept in existingSide.Values.OrderBy(l => l.DisplayOrder).ThenBy(l => l.Id))
                    {
                        resultLogos.Add(new FormTemplateLogo
                        {
                            FormTemplateId = existing.Id,
                            Side = side,
                            DisplayOrder = order++,
                            FileName = kept.FileName,
                            ContentType = kept.ContentType,
                            ImageData = kept.ImageData,
                            CreatedAt = kept.CreatedAt
                        });
                    }
                    foreach (var nf in newFiles)
                    {
                        var built = await ValidateAndBuildLogoAsync(nf, side, order++);
                        if (!built.Ok) return (false, built.Error, resultLogos);
                        built.Logo!.FormTemplateId = existing.Id;
                        resultLogos.Add(built.Logo!);
                    }
                }

                return (true, string.Empty, resultLogos);
            }

            var leftBuild = await BuildSideLogosAsync("Left", req.LeftLogoOrderJson, leftFiles);
            if (!leftBuild.Ok) return BadRequest(new { message = leftBuild.Error });

            var rightBuild = await BuildSideLogosAsync("Right", req.RightLogoOrderJson, rightFiles);
            if (!rightBuild.Ok) return BadRequest(new { message = rightBuild.Error });

            var replacementLogoSnapshots = leftBuild.Logos.Concat(rightBuild.Logos).ToList();

            return await ExecuteInTransactionAsync(async () =>
            {
                var txExisting = await _context.FormTemplates
                    .Include(t => t.Logos)
                    .FirstOrDefaultAsync(t => t.Id == id);
                if (txExisting == null)
                    return (NotFound(new { message = "Form template not found." }), false);

                txExisting.TemplateName = cleanTemplateName;
                txExisting.CollegeName = cleanCollegeName;
                txExisting.CollegeAddress = cleanAddress;
                txExisting.UpdatedAt = DateTime.UtcNow;

                if (req.ActivateNow && !txExisting.IsActive)
                {
                    var currentActive = await _context.FormTemplates.Where(t => t.IsActive && t.Id != id).ToListAsync();
                    foreach (var cur in currentActive)
                    {
                        cur.IsActive = false;
                        cur.UpdatedAt = DateTime.UtcNow;
                    }
                    await _context.SaveChangesAsync();
                    txExisting.IsActive = true;
                }

                _context.FormTemplateLogos.RemoveRange(txExisting.Logos);
                await _context.SaveChangesAsync();

                if (replacementLogoSnapshots.Count > 0)
                {
                    var freshReplacement = replacementLogoSnapshots.Select(l => new FormTemplateLogo
                    {
                        FormTemplateId = id,
                        Side = l.Side,
                        DisplayOrder = l.DisplayOrder,
                        FileName = l.FileName,
                        ContentType = l.ContentType,
                        ImageData = l.ImageData,
                        CreatedAt = l.CreatedAt
                    }).ToList();
                    _context.FormTemplateLogos.AddRange(freshReplacement);
                    await _context.SaveChangesAsync();
                }

                var refreshed = await _context.FormTemplates
                    .AsNoTracking()
                    .Include(t => t.Logos)
                    .FirstAsync(t => t.Id == id);

                return (Ok(new
                {
                    message = "Form template updated successfully.",
                    template = MapFormTemplateDto(refreshed)
                }), true);
            });
        }

        // PUT /api/Settings/FormTemplates/{id}/Activate
        [Authorize(Roles = "Admin")]
        [HttpPut("FormTemplates/{id:int}/Activate")]
        public async Task<IActionResult> ActivateFormTemplate(int id)
        {
            await EnsureDefaultTemplateExistsAsync();

            return await ExecuteInTransactionAsync(async () =>
            {
                var target = await _context.FormTemplates.Include(t => t.Logos).FirstOrDefaultAsync(t => t.Id == id);
                if (target == null)
                    return (NotFound(new { message = "Form template not found." }), false);

                var currentActive = await _context.FormTemplates.Where(t => t.IsActive && t.Id != id).ToListAsync();
                foreach (var cur in currentActive)
                {
                    cur.IsActive = false;
                    cur.UpdatedAt = DateTime.UtcNow;
                }
                if (currentActive.Count > 0)
                    await _context.SaveChangesAsync();

                if (!target.IsActive)
                {
                    target.IsActive = true;
                    target.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                }

                return (Ok(new
                {
                    message = $"'{target.TemplateName}' is now the active OD print template.",
                    template = MapFormTemplateDto(target)
                }), true);
            });
        }

        // PUT /api/Settings/FormTemplates/{id}/Deactivate
        [Authorize(Roles = "Admin")]
        [HttpPut("FormTemplates/{id:int}/Deactivate")]
        public async Task<IActionResult> DeactivateFormTemplate(int id)
        {
            var defaultTpl = await EnsureDefaultTemplateExistsAsync();

            return await ExecuteInTransactionAsync(async () =>
            {
                var target = await _context.FormTemplates.Include(t => t.Logos).FirstOrDefaultAsync(t => t.Id == id);
                if (target == null)
                    return (NotFound(new { message = "Form template not found." }), false);

                if (target.IsDefault)
                {
                    // Check if another custom template is active; if none, Default remains active as the built-in fallback.
                    var otherActive = await _context.FormTemplates.AnyAsync(t => t.IsActive && t.Id != id);
                    if (!otherActive)
                    {
                        if (!target.IsActive)
                        {
                            target.IsActive = true;
                            target.UpdatedAt = DateTime.UtcNow;
                            await _context.SaveChangesAsync();
                        }
                        return (Ok(new
                        {
                            message = "Default Template remains active as the system fallback when no custom template is activated.",
                            fallbackApplied = true,
                            template = MapFormTemplateDto(target)
                        }), true);
                    }

                    target.IsActive = false;
                    target.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    return (Ok(new
                    {
                        message = "Default Template deactivated.",
                        fallbackApplied = false,
                        template = MapFormTemplateDto(target)
                    }), true);
                }

                bool wasActive = target.IsActive;
                if (target.IsActive)
                {
                    target.IsActive = false;
                    target.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                }

                bool fallbackApplied = false;
                if (wasActive || !await _context.FormTemplates.AnyAsync(t => t.IsActive))
                {
                    var defEntity = await _context.FormTemplates.FirstAsync(t => t.Id == defaultTpl.Id);
                    defEntity.IsActive = true;
                    defEntity.UpdatedAt = DateTime.UtcNow;
                    await _context.SaveChangesAsync();
                    fallbackApplied = true;
                }

                return (Ok(new
                {
                    message = fallbackApplied
                        ? $"'{target.TemplateName}' deactivated. Reverted automatically to Default Template."
                        : $"'{target.TemplateName}' is inactive.",
                    fallbackApplied,
                    template = MapFormTemplateDto(target)
                }), true);
            });
        }

        private Task<IActionResult> ExecuteInTransactionAsync(Func<Task<(IActionResult Result, bool ShouldCommit)>> work)
        {
            var strategy = _context.Database.CreateExecutionStrategy();
            return strategy.ExecuteAsync<IActionResult>(async () =>
            {
                _context.ChangeTracker.Clear();
                using var tx = await _context.Database.BeginTransactionAsync();
                try
                {
                    var (result, shouldCommit) = await work();
                    if (shouldCommit)
                        await tx.CommitAsync();
                    else
                        await tx.RollbackAsync();
                    return result;
                }
                catch
                {
                    await tx.RollbackAsync();
                    throw;
                }
            });
        }

        // DELETE /api/Settings/FormTemplates/{id}
        [Authorize(Roles = "Admin")]
        [HttpDelete("FormTemplates/{id:int}")]
        public async Task<IActionResult> DeleteFormTemplate(int id)
        {
            var existing = await _context.FormTemplates
                .AsNoTracking()
                .Include(t => t.Logos)
                .FirstOrDefaultAsync(t => t.Id == id);
            if (existing == null)
                return NotFound(new { message = "Form template not found." });

            if (existing.IsDefault)
                return BadRequest(new { message = "The built-in Default Template cannot be deleted." });

            if (existing.IsActive)
                return Conflict(new { message = "Cannot delete the currently active template. Please activate another template or the Default Template first." });

            _context.FormTemplates.Remove(existing);
            await _context.SaveChangesAsync();
            return Ok(new { message = "Form template deleted successfully." });
        }
    }
}
