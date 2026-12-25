using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using OnlineOD.Data;
using OnlineOD.Dtos;
using OnlineOD.Models;

namespace OnlineOD.Service
{
    public class StudentService : IStudentService
    {
        private readonly ApplicationDbContext _context;
        private readonly PasswordHasher<Student> _passwordHasher = new();

        public StudentService(ApplicationDbContext context)
        {
            _context = context;
        }

        // get all students

        public async Task<List<Student>> GetAllStudentsAsync()
        {
            return await _context.Students
                .AsNoTracking()
                .Select(s => new Student
                {
                    StudentId = s.StudentId,
                    Name = s.Name,
                    RegisterNumber = s.RegisterNumber,
                    Department = s.Department,
                    Section = s.Section,
                    Year = s.Year,
                    semester = s.semester,
                    Category = s.Category,
                    DOB = s.DOB,
                    Email = s.Email,
                    IsActive = s.IsActive
                })
                .ToListAsync();
        }

        // Get student by ID
        public async Task<Student> GetStudentByIdAsync(int id)
        {
            return await _context.Students.FindAsync(id);
        }

        // Add new student
        public async Task<Student> AddStudentAsync(Student student)
        {
            if (!string.IsNullOrWhiteSpace(student.Password))
            {
                student.Password = _passwordHasher.HashPassword(student, student.Password);
            }
            _context.Students.Add(student);
            await _context.SaveChangesAsync();
            return student;
        }

        // Update existing student
        public async Task<Student> UpdateStudentAsync(Student student)
        {
            var existing = await _context.Students.FindAsync(student.StudentId);
            if (existing == null) return null;

            existing.Name = student.Name;
            existing.RegisterNumber = student.RegisterNumber;
            existing.Department = student.Department;
            existing.Section = student.Section;
            existing.Year = student.Year;
            existing.Category = string.IsNullOrWhiteSpace(student.Category)
                ? (existing.Category ?? "UG")
                : student.Category.Trim().ToUpper();
            existing.DOB = student.DOB;
            existing.semester = student.semester;
            if (!string.IsNullOrWhiteSpace(student.Password) && student.Password != existing.Password)
            {
                existing.Password = _passwordHasher.HashPassword(existing, student.Password);
            }
            existing.Email = student.Email;
            existing.IsActive = student.IsActive;

            await _context.SaveChangesAsync();
            return existing;
        }

        // Delete student by ID
        public async Task<bool> DeleteStudentAsync(int id)
        {
            var student = await _context.Students.FindAsync(id);
            if (student == null) return false;

            _context.Students.Remove(student);
            await _context.SaveChangesAsync();
            return true;
        }

        // Student login with case-insensitive RegisterNumber lookup and transparent migration for legacy plaintext passwords
        public async Task<Student?> LoginAsync(string registerNumber, string password)
        {
            if (string.IsNullOrWhiteSpace(registerNumber) || string.IsNullOrWhiteSpace(password))
                return null;

            var normalizedReg = registerNumber.Trim().ToLower();
            var student = await _context.Students
                .FirstOrDefaultAsync(s => s.RegisterNumber != null && s.RegisterNumber.Trim().ToLower() == normalizedReg);
            if (student == null || string.IsNullOrEmpty(student.Password))
                return null;

            bool isMatch = false;
            bool needsRehash = false;

            try
            {
                var result = _passwordHasher.VerifyHashedPassword(student, student.Password, password);
                if (result == PasswordVerificationResult.Success)
                {
                    isMatch = true;
                }
                else if (result == PasswordVerificationResult.SuccessRehashNeeded)
                {
                    isMatch = true;
                    needsRehash = true;
                }
            }
            catch
            {
                // Format exception if stored password is not in ASP.NET Core hash format
            }

            if (!isMatch)
            {
                // Fallback: Check if stored password is an existing plaintext password
                if (student.Password == password)
                {
                    isMatch = true;
                    needsRehash = true;
                }
            }

            if (isMatch)
            {
                if (needsRehash)
                {
                    student.Password = _passwordHasher.HashPassword(student, password);
                    await _context.SaveChangesAsync();
                }
                return student;
            }

            return null;
        }

        // Look up a student by register number only (case-insensitive — used to validate group
        // members before they're added to a Group OD — no password needed).
        public async Task<Student> GetByRegisterNumberAsync(string registerNumber)
        {
            if (string.IsNullOrWhiteSpace(registerNumber)) return null;
            var normalizedReg = registerNumber.Trim().ToLower();
            return await _context.Students
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.RegisterNumber != null && s.RegisterNumber.Trim().ToLower() == normalizedReg);
        }

        // Get students filtered by department, section, year, and category (strict scope for Staff 'My Students' view)
        public async Task<List<Student>> GetStudentsBySectionAsync(string department, string? section, int? year = null, string? category = null)
        {
            var dept = (department ?? "").Trim().ToLower();
            var sec = (section ?? "").Trim().ToLower();
            var cat = (category ?? "").Trim().ToLower();

            var query = _context.Students.AsNoTracking().AsQueryable();

            if (!string.IsNullOrEmpty(dept))
            {
                query = query.Where(s => (s.Department ?? "").Trim().ToLower() == dept);
            }

            if (!string.IsNullOrEmpty(sec))
            {
                query = query.Where(s => (s.Section ?? "").Trim().ToLower() == sec);
            }

            if (year.HasValue && year.Value > 0)
            {
                query = query.Where(s => s.Year == year.Value);
            }

            if (!string.IsNullOrEmpty(cat) && cat != "all")
            {
                query = query.Where(s => (s.Category ?? "UG").Trim().ToLower() == cat);
            }

            return await query
                .OrderBy(s => s.RegisterNumber)
                .Select(s => new Student
                {
                    StudentId = s.StudentId,
                    Name = s.Name,
                    RegisterNumber = s.RegisterNumber,
                    Department = s.Department,
                    Section = s.Section,
                    Year = s.Year,
                    semester = s.semester,
                    Category = s.Category,
                    DOB = s.DOB,
                    Email = s.Email,
                    IsActive = s.IsActive
                })
                .ToListAsync();
        }

        // Toggle student active/deactive status with strict Class Coordinator (Department + Year + Section) authorization
        public async Task<Student?> ToggleStudentStatusAsync(int studentId, int staffId)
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
            if (staff == null)
                throw new UnauthorizedAccessException("Staff member not found.");

            if (!staff.HasClassCoordinatorRole)
                throw new UnauthorizedAccessException("Only a Class Coordinator can activate or deactivate class students.");

            var student = await _context.Students.FindAsync(studentId);
            if (student == null)
                return null;

            var staffDept = (staff.Department ?? "").Trim().ToLower();
            var studentDept = (student.Department ?? "").Trim().ToLower();
            var staffSec = (staff.Section ?? "").Trim().ToLower();
            var studentSec = (student.Section ?? "").Trim().ToLower();
            var staffCat = (staff.Category ?? "UG").Trim().ToLower();
            var studentCat = (student.Category ?? "UG").Trim().ToLower();

            if (staffDept != studentDept ||
                staffCat != studentCat ||
                (!string.IsNullOrEmpty(staffSec) && staffSec != studentSec) ||
                (staff.Year.HasValue && staff.Year.Value > 0 && staff.Year.Value != student.Year))
            {
                throw new UnauthorizedAccessException("You are only authorized to activate or deactivate students in your assigned department, category, year, and section.");
            }

            student.IsActive = !student.IsActive;
            await _context.SaveChangesAsync();
            return student;
        }

        // Get all students (or strictly filtered by department/section/year/category) with calculated OD counts (Total, Approved, Rejected)
        public async Task<List<StudentOdHistoryDto>> GetStudentsOdHistoryAsync(string? department = null, string? section = null, int? year = null, string? category = null)
        {
            var query = _context.Students.AsNoTracking().AsQueryable();
            var dept = (department ?? "").Trim().ToLower();
            var sec = (section ?? "").Trim().ToLower();
            var cat = (category ?? "").Trim().ToLower();

            if (!string.IsNullOrEmpty(dept))
            {
                query = query.Where(s => (s.Department ?? "").Trim().ToLower() == dept);
            }

            if (!string.IsNullOrEmpty(sec))
            {
                query = query.Where(s => (s.Section ?? "").Trim().ToLower() == sec);
            }

            if (year.HasValue && year.Value > 0)
            {
                query = query.Where(s => s.Year == year.Value);
            }

            if (!string.IsNullOrEmpty(cat) && cat != "all")
            {
                query = query.Where(s => (s.Category ?? "UG").Trim().ToLower() == cat);
            }

            var students = await query
                .OrderBy(s => s.RegisterNumber)
                .Select(s => new
                {
                    s.StudentId,
                    s.Name,
                    s.RegisterNumber,
                    s.Department,
                    s.Category,
                    s.Section,
                    s.Year
                })
                .ToListAsync();

            if (students.Count == 0)
                return new List<StudentOdHistoryDto>();

            var studentIds = students.Select(s => s.StudentId).ToList();
            var relevantOds = await _context.OdApplies
                .AsNoTracking()
                .Where(o => studentIds.Contains(o.StudentId) || o.IsGroupOd)
                .Select(o => new
                {
                    o.StudentId,
                    o.registerNumber,
                    o.IsGroupOd,
                    o.RegisterNumbers,
                    o.FacultyRejectedRegisterNumbers,
                    o.HodApprovedRegisterNumbers,
                    o.FacultyStatus,
                    o.HodStatus
                })
                .ToListAsync();

            // Index ODs by StudentId and by RegisterNumber once (O(N) instead of O(N*M))
            var odsByStudentId = relevantOds.GroupBy(o => o.StudentId).ToDictionary(g => g.Key, g => g.ToList());
            var odsByReg = new Dictionary<string, List<int>>(StringComparer.OrdinalIgnoreCase);
            for (int idx = 0; idx < relevantOds.Count; idx++)
            {
                var o = relevantOds[idx];
                if (!string.IsNullOrWhiteSpace(o.registerNumber))
                {
                    var key = o.registerNumber.Trim();
                    if (!odsByReg.TryGetValue(key, out var list)) { list = new List<int>(); odsByReg[key] = list; }
                    list.Add(idx);
                }
                if (o.IsGroupOd && !string.IsNullOrWhiteSpace(o.RegisterNumbers))
                {
                    var members = o.RegisterNumbers.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                    foreach (var m in members)
                    {
                        if (!odsByReg.TryGetValue(m, out var list)) { list = new List<int>(); odsByReg[m] = list; }
                        list.Add(idx);
                    }
                }
            }

            var result = new List<StudentOdHistoryDto>(students.Count);

            foreach (var s in students)
            {
                var reg = (s.RegisterNumber ?? "").Trim().ToLower();
                var matchedIdx = new HashSet<int>();

                if (odsByStudentId.ContainsKey(s.StudentId))
                {
                    for (int i = 0; i < relevantOds.Count; i++)
                    {
                        if (relevantOds[i].StudentId == s.StudentId)
                            matchedIdx.Add(i);
                    }
                }
                if (!string.IsNullOrEmpty(reg) && odsByReg.TryGetValue(reg, out var idxList))
                {
                    foreach (var idx in idxList)
                    {
                        matchedIdx.Add(idx);
                    }
                }

                int totalCount = matchedIdx.Count;
                int approvedCount = 0;
                int rejectedCount = 0;

                foreach (var idx in matchedIdx)
                {
                    var od = relevantOds[idx];
                    bool isIndividualRejected = false;
                    bool isIndividualOverridden = false;

                    if (od.IsGroupOd)
                    {
                        var rejectedList = (od.FacultyRejectedRegisterNumbers ?? "")
                            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                            .Select(r => r.ToLower()).ToList();
                        var overriddenList = (od.HodApprovedRegisterNumbers ?? "")
                            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                            .Select(r => r.ToLower()).ToList();

                        isIndividualRejected = rejectedList.Contains(reg);
                        isIndividualOverridden = overriddenList.Contains(reg);
                    }

                    if (od.HodStatus == "Approved")
                    {
                        if (isIndividualRejected && !isIndividualOverridden)
                        {
                            rejectedCount++;
                        }
                        else
                        {
                            approvedCount++;
                        }
                    }
                    else if (od.HodStatus == "Rejected" || od.FacultyStatus == "Rejected")
                    {
                        rejectedCount++;
                    }
                    else if (isIndividualRejected && !isIndividualOverridden)
                    {
                        rejectedCount++;
                    }
                }

                result.Add(new StudentOdHistoryDto
                {
                    StudentId = s.StudentId,
                    StudentName = s.Name,
                    RegisterNumber = s.RegisterNumber,
                    Class = s.Department,
                    Department = s.Department,
                    Category = s.Category ?? "UG",
                    Section = s.Section,
                    Year = s.Year,
                    TotalOdCount = totalCount,
                    ApprovedCount = approvedCount,
                    RejectedCount = rejectedCount
                });
            }

            return result;
        }
    }
}