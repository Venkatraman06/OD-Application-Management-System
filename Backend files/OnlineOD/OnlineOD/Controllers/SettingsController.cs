using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Data;
using OnlineOD.Models;
using System;
using System.Collections.Generic;
using System.Linq;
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
    }
}
