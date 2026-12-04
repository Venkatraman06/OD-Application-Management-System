using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Data;
using OnlineOD.Models;
using System;

namespace OnlineOD.Controllers
{
    [Route("api/[controller]")]
    [ApiController]
    public class EventsController : ControllerBase
    {
        private readonly ApplicationDbContext _context;

        public EventsController(ApplicationDbContext context)
        {
            _context = context;
        }

        private string GetTodayDateString()
        {
            // IST is UTC+5:30
            var istTime = DateTime.UtcNow.AddHours(5).AddMinutes(30);
            return istTime.ToString("yyyy-MM-dd");
        }

        // GET /api/Events/Active
        // Returns only currently active events where IsActive is true and deadline has not passed.
        // Used by the Student OD Apply form (intentionally public).
        [AllowAnonymous]
        [HttpGet("Active")]
        public async Task<IActionResult> GetActiveEvents()
        {
            var today = GetTodayDateString();

            // Auto-deactivate any events whose deadline has passed
            var pastDeadlineEvents = await _context.Events
                .Where(e => e.IsActive && !string.IsNullOrEmpty(e.DeadlineDate) && string.Compare(today, e.DeadlineDate) > 0)
                .ToListAsync();

            if (pastDeadlineEvents.Count > 0)
            {
                foreach (var evt in pastDeadlineEvents)
                {
                    evt.IsActive = false;
                }
                await _context.SaveChangesAsync();
            }

            var activeEvents = await _context.Events
                .Include(e => e.CompetitionType)
                .Where(e => e.IsActive)
                .OrderBy(e => e.EventName)
                .Select(e => new
                {
                    id = e.Id,
                    eventName = e.EventName,
                    collegeName = e.CollegeName,
                    startingDate = e.StartingDate,
                    deadlineDate = e.DeadlineDate,
                    competitionTypeId = e.CompetitionTypeId,
                    competitionTypeName = e.CompetitionType != null ? e.CompetitionType.Name : null
                })
                .ToListAsync();

            return Ok(activeEvents);
        }

        // GET /api/Events
        // Returns all events for the Admin Events tab.
        [Authorize(Roles = "Admin")]
        [HttpGet]
        public async Task<IActionResult> GetAllEvents()
        {
            var today = GetTodayDateString();

            // Auto-deactivate any events whose deadline has passed
            var pastDeadlineEvents = await _context.Events
                .Where(e => e.IsActive && !string.IsNullOrEmpty(e.DeadlineDate) && string.Compare(today, e.DeadlineDate) > 0)
                .ToListAsync();

            if (pastDeadlineEvents.Count > 0)
            {
                foreach (var evt in pastDeadlineEvents)
                {
                    evt.IsActive = false;
                }
                await _context.SaveChangesAsync();
            }

            var events = await _context.Events
                .Include(e => e.CompetitionType)
                .OrderByDescending(e => e.CreatedAt)
                .ToListAsync();

            var result = events.Select(e =>
            {
                string status = "Going on";
                if (!string.IsNullOrEmpty(e.StartingDate) && string.Compare(today, e.StartingDate, StringComparison.Ordinal) < 0)
                {
                    status = "Upcoming";
                }
                else if (!string.IsNullOrEmpty(e.DeadlineDate) && string.Compare(today, e.DeadlineDate, StringComparison.Ordinal) > 0)
                {
                    status = "Expired";
                }

                return new
                {
                    id = e.Id,
                    eventName = e.EventName,
                    collegeName = e.CollegeName,
                    startingDate = e.StartingDate,
                    deadlineDate = e.DeadlineDate,
                    createdAt = e.CreatedAt,
                    isActive = e.IsActive,
                    status = status,
                    competitionTypeId = e.CompetitionTypeId,
                    competitionTypeName = e.CompetitionType != null ? e.CompetitionType.Name : null
                };
            }).ToList();

            return Ok(result);
        }

        // GET /api/Events/{id}
        [Authorize(Roles = "Admin")]
        [HttpGet("{id}")]
        public async Task<IActionResult> GetEventById(int id)
        {
            var evt = await _context.Events
                .Include(e => e.CompetitionType)
                .FirstOrDefaultAsync(e => e.Id == id);
            if (evt == null) return NotFound(new { message = "Event not found." });

            return Ok(new
            {
                id = evt.Id,
                eventName = evt.EventName,
                collegeName = evt.CollegeName,
                startingDate = evt.StartingDate,
                deadlineDate = evt.DeadlineDate,
                createdAt = evt.CreatedAt,
                isActive = evt.IsActive,
                competitionTypeId = evt.CompetitionTypeId,
                competitionTypeName = evt.CompetitionType != null ? evt.CompetitionType.Name : null
            });
        }

        // POST /api/Events
        [Authorize(Roles = "Admin")]
        [HttpPost]
        public async Task<IActionResult> CreateEvent([FromBody] EventDto dto)
        {
            if (dto == null)
                return BadRequest(new { message = "Event data is required." });

            if (string.IsNullOrWhiteSpace(dto.EventName))
                return BadRequest(new { message = "Event name is required." });

            if (string.IsNullOrWhiteSpace(dto.CollegeName))
                return BadRequest(new { message = "College name is required." });

            if (string.IsNullOrWhiteSpace(dto.StartingDate))
                return BadRequest(new { message = "Starting date is required." });

            if (string.IsNullOrWhiteSpace(dto.DeadlineDate))
                return BadRequest(new { message = "Deadline date is required." });

            if (!dto.CompetitionTypeId.HasValue || dto.CompetitionTypeId.Value <= 0)
                return BadRequest(new { message = "Competition type is required." });

            var compType = await _context.CompetitionTypes.FindAsync(dto.CompetitionTypeId.Value);
            if (compType == null)
                return BadRequest(new { message = "Selected competition type was not found." });

            if (string.Compare(dto.DeadlineDate.Trim(), dto.StartingDate.Trim(), StringComparison.Ordinal) < 0)
                return BadRequest(new { message = "Deadline date cannot be before starting date." });

            var evt = new Event
            {
                EventName = dto.EventName.Trim(),
                CollegeName = dto.CollegeName.Trim(),
                StartingDate = dto.StartingDate.Trim(),
                DeadlineDate = dto.DeadlineDate.Trim(),
                CompetitionTypeId = compType.Id,
                CreatedAt = DateTime.UtcNow,
                IsActive = true
            };

            _context.Events.Add(evt);
            await _context.SaveChangesAsync();

            return Ok(new
            {
                message = "Event created successfully.",
                eventObj = new
                {
                    id = evt.Id,
                    eventName = evt.EventName,
                    collegeName = evt.CollegeName,
                    startingDate = evt.StartingDate,
                    deadlineDate = evt.DeadlineDate,
                    createdAt = evt.CreatedAt,
                    isActive = evt.IsActive,
                    competitionTypeId = evt.CompetitionTypeId,
                    competitionTypeName = compType.Name
                }
            });
        }

        // PUT /api/Events/{id}
        [Authorize(Roles = "Admin")]
        [HttpPut("{id}")]
        public async Task<IActionResult> UpdateEvent(int id, [FromBody] EventDto dto)
        {
            if (dto == null)
                return BadRequest(new { message = "Event data is required." });

            var evt = await _context.Events
                .Include(e => e.CompetitionType)
                .FirstOrDefaultAsync(e => e.Id == id);
            if (evt == null) return NotFound(new { message = "Event not found." });

            if (!string.IsNullOrWhiteSpace(dto.EventName)) evt.EventName = dto.EventName.Trim();
            if (!string.IsNullOrWhiteSpace(dto.CollegeName)) evt.CollegeName = dto.CollegeName.Trim();
            if (!string.IsNullOrWhiteSpace(dto.StartingDate)) evt.StartingDate = dto.StartingDate.Trim();
            if (!string.IsNullOrWhiteSpace(dto.DeadlineDate)) evt.DeadlineDate = dto.DeadlineDate.Trim();

            if (string.Compare(evt.DeadlineDate, evt.StartingDate, StringComparison.Ordinal) < 0)
                return BadRequest(new { message = "Deadline date cannot be before starting date." });

            if (dto.CompetitionTypeId.HasValue)
            {
                if (dto.CompetitionTypeId.Value <= 0)
                    return BadRequest(new { message = "Please select a valid competition type." });

                var compType = await _context.CompetitionTypes.FindAsync(dto.CompetitionTypeId.Value);
                if (compType == null)
                    return BadRequest(new { message = "Selected competition type was not found." });

                evt.CompetitionTypeId = compType.Id;
                evt.CompetitionType = compType;
            }

            if (dto.IsActive.HasValue) evt.IsActive = dto.IsActive.Value;

            await _context.SaveChangesAsync();

            return Ok(new
            {
                message = "Event updated successfully.",
                eventObj = new
                {
                    id = evt.Id,
                    eventName = evt.EventName,
                    collegeName = evt.CollegeName,
                    startingDate = evt.StartingDate,
                    deadlineDate = evt.DeadlineDate,
                    createdAt = evt.CreatedAt,
                    isActive = evt.IsActive,
                    competitionTypeId = evt.CompetitionTypeId,
                    competitionTypeName = evt.CompetitionType?.Name
                }
            });
        }

        // DELETE /api/Events/{id}
        [Authorize(Roles = "Admin")]
        [HttpDelete("{id}")]
        public async Task<IActionResult> DeleteEvent(int id)
        {
            var evt = await _context.Events.FindAsync(id);
            if (evt == null) return NotFound(new { message = "Event not found." });

            _context.Events.Remove(evt);
            await _context.SaveChangesAsync();

            return Ok(new { message = "Event deleted successfully." });
        }

        // PUT /api/Events/{id}/ToggleStatus
        [Authorize(Roles = "Admin")]
        [HttpPut("{id}/ToggleStatus")]
        public async Task<IActionResult> ToggleEventStatus(int id)
        {
            var evt = await _context.Events.FindAsync(id);
            if (evt == null) return NotFound(new { message = "Event not found." });

            evt.IsActive = !evt.IsActive;
            await _context.SaveChangesAsync();

            return Ok(new
            {
                message = evt.IsActive ? "Event activated." : "Event deactivated.",
                isActive = evt.IsActive
            });
        }
    }

    public class EventDto
    {
        public string? EventName { get; set; }
        public string? CollegeName { get; set; }
        public string? StartingDate { get; set; }
        public string? DeadlineDate { get; set; }
        public int? CompetitionTypeId { get; set; }
        public bool? IsActive { get; set; }
    }
}
