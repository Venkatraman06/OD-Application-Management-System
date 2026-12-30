using ClosedXML.Excel;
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
            ApplyNewStudentDefaultsAndHashPassword(student, student.Password);
            _context.Students.Add(student);
            await _context.SaveChangesAsync();
            return student;
        }

        private void ApplyNewStudentDefaultsAndHashPassword(Student student, string? rawPassword)
        {
            student.Name = (student.Name ?? string.Empty).Trim();
            student.RegisterNumber = (student.RegisterNumber ?? string.Empty).Trim();
            student.Department = (student.Department ?? string.Empty).Trim();
            student.Section = string.IsNullOrWhiteSpace(student.Section) ? null : student.Section.Trim();
            student.Category = string.IsNullOrWhiteSpace(student.Category) ? "UG" : student.Category.Trim().ToUpperInvariant();
            student.Email = string.IsNullOrWhiteSpace(student.Email) ? null : student.Email.Trim();

            if (!string.IsNullOrWhiteSpace(rawPassword))
            {
                student.Password = _passwordHasher.HashPassword(student, rawPassword);
            }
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

        private sealed class ParsedBulkStudentRow
        {
            public int RowNumber { get; init; }
            public string Name { get; init; } = string.Empty;
            public string RegisterNumber { get; init; } = string.Empty;
            public string Category { get; init; } = "UG";
            public string Department { get; init; } = string.Empty;
            public string Section { get; init; } = string.Empty;
            public int Year { get; init; }
            public int Semester { get; init; }
            public string? Email { get; init; }
            public DateTime? Dob { get; init; }
            public string Password { get; init; } = string.Empty;
        }

        private const int MaxBulkImportDataRows = 2000;
        private const int MaxBulkImportColumns = 50;

        private sealed class BulkTabularParseOutcome
        {
            public bool FatalFileError { get; init; }
            public string? FatalErrorMessage { get; init; }
            public int TotalRecords { get; init; }
            public List<ParsedBulkStudentRow> ValidParsedRows { get; init; } = new();
            public List<StudentBulkImportDuplicateRowDto> InFileDuplicates { get; init; } = new();
            public List<StudentBulkImportInvalidRowDto> InvalidRows { get; init; } = new();
            public List<string> Warnings { get; init; } = new();
        }

        public async Task<StudentBulkImportPreviewResultDto> PreviewBulkStudentImportAsync(
            string csvContent,
            CancellationToken cancellationToken = default)
        {
            var (_, _, result) = await PreviewBulkStudentImportAsync(
                new StudentBulkImportSourceDto { Format = "CSV", CsvContent = csvContent },
                cancellationToken);
            return result;
        }

        public async Task<(bool Success, string? ErrorMessage, StudentBulkImportPreviewResultDto Result)> PreviewBulkStudentImportAsync(
            StudentBulkImportSourceDto source,
            CancellationToken cancellationToken = default)
        {
            var parsed = ParseBulkStudentSource(source);
            if (parsed.FatalFileError)
            {
                return (false, parsed.FatalErrorMessage, new StudentBulkImportPreviewResultDto
                {
                    SourceFormat = source.Format,
                    FileName = source.FileName,
                    TotalRecords = parsed.TotalRecords,
                    Warnings = parsed.Warnings
                });
            }

            var analysis = await AnalyzeBulkImportAsync(parsed, cancellationToken);
            return (true, null, new StudentBulkImportPreviewResultDto
            {
                SourceFormat = source.Format,
                FileName = source.FileName,
                TotalRecords = analysis.TotalRecords,
                ValidNewCount = analysis.NewRows.Count,
                DuplicateCount = analysis.Duplicates.Count,
                InvalidCount = analysis.InvalidRows.Count,
                DepartmentCheckPassed = analysis.DepartmentCheckPassed,
                ExistingDepartmentsInDb = analysis.ExistingDepartmentsInDb,
                ClassMappings = analysis.ClassMappings,
                NewRecords = analysis.NewRows.Select(r => new StudentBulkImportPreviewRowDto
                {
                    RowNumber = r.RowNumber,
                    Name = r.Name,
                    RegisterNumber = r.RegisterNumber,
                    Category = r.Category,
                    Department = r.Department,
                    Section = r.Section,
                    Year = r.Year,
                    Semester = r.Semester,
                    Email = r.Email,
                    Dob = r.Dob,
                    PasswordProvided = !string.IsNullOrWhiteSpace(r.Password)
                }).ToList(),
                DuplicateRecords = analysis.Duplicates,
                InvalidRecords = analysis.InvalidRows,
                Warnings = analysis.Warnings
            });
        }

        public Task<(bool Success, string? ErrorMessage, StudentBulkImportConfirmResultDto Result)> ConfirmBulkStudentImportAsync(
            string csvContent,
            bool confirmImport,
            CancellationToken cancellationToken = default)
        {
            return ConfirmBulkStudentImportAsync(
                new StudentBulkImportSourceDto { Format = "CSV", CsvContent = csvContent },
                confirmImport,
                cancellationToken);
        }

        public async Task<(bool Success, string? ErrorMessage, StudentBulkImportConfirmResultDto Result)> ConfirmBulkStudentImportAsync(
            StudentBulkImportSourceDto source,
            bool confirmImport,
            CancellationToken cancellationToken = default)
        {
            if (!confirmImport)
            {
                return (false, "Explicit confirmation (confirmImport = true) is required before inserting students.", new StudentBulkImportConfirmResultDto
                {
                    SourceFormat = source.Format,
                    FileName = source.FileName,
                    Message = "Import cancelled: explicit confirmation is required."
                });
            }

            var preCheck = ParseBulkStudentSource(source);
            if (preCheck.FatalFileError || preCheck.TotalRecords == 0)
            {
                var errMsg = preCheck.FatalErrorMessage
                    ?? preCheck.Warnings.FirstOrDefault()
                    ?? "Uploaded file contains no student rows to import.";
                var emptyResult = new StudentBulkImportConfirmResultDto
                {
                    SourceFormat = source.Format,
                    FileName = source.FileName,
                    Message = errMsg,
                    Warnings = preCheck.Warnings
                };
                return (false, errMsg, emptyResult);
            }

            var strategy = _context.Database.CreateExecutionStrategy();
            return await strategy.ExecuteAsync<(bool Success, string? ErrorMessage, StudentBulkImportConfirmResultDto Result)>(async () =>
            {
                _context.ChangeTracker.Clear();
                using var tx = await _context.Database.BeginTransactionAsync(cancellationToken);
                try
                {
                    var txParsed = ParseBulkStudentSource(source);
                    var analysis = await AnalyzeBulkImportAsync(txParsed, cancellationToken);

                    if (analysis.NewRows.Count == 0)
                    {
                        await tx.RollbackAsync(cancellationToken);
                        var noNewMsg = analysis.Duplicates.Count > 0 && analysis.InvalidRows.Count == 0
                            ? $"No new students to insert. All {analysis.Duplicates.Count} record(s) already exist or are duplicates and were safely skipped."
                            : "No valid new students found to insert.";
                        return (true, null, new StudentBulkImportConfirmResultDto
                        {
                            SourceFormat = source.Format,
                            FileName = source.FileName,
                            Message = noNewMsg,
                            TotalRecords = analysis.TotalRecords,
                            InsertedCount = 0,
                            SkippedDuplicateCount = analysis.Duplicates.Count,
                            FailedCount = analysis.InvalidRows.Count,
                            DepartmentCheckPassed = analysis.DepartmentCheckPassed,
                            ClassMappings = analysis.ClassMappings,
                            ImportedRows = new List<StudentBulkImportImportedRowDto>(),
                            SkippedDuplicates = analysis.Duplicates,
                            FailedRows = analysis.InvalidRows,
                            Warnings = analysis.Warnings
                        });
                    }

                    if (!analysis.DepartmentCheckPassed)
                    {
                        await tx.RollbackAsync(cancellationToken);
                        var deptIssues = analysis.ClassMappings
                            .SelectMany(m => m.Warnings)
                            .Concat(analysis.Warnings)
                            .Distinct()
                            .ToList();
                        var msg = deptIssues.Count > 0
                            ? string.Join(" ", deptIssues)
                            : "Department / Class Staff / HOD mapping verification failed. No records were inserted.";

                        return (false, msg, new StudentBulkImportConfirmResultDto
                        {
                            SourceFormat = source.Format,
                            FileName = source.FileName,
                            Message = msg,
                            TotalRecords = analysis.TotalRecords,
                            InsertedCount = 0,
                            SkippedDuplicateCount = analysis.Duplicates.Count,
                            FailedCount = analysis.InvalidRows.Count,
                            DepartmentCheckPassed = false,
                            ClassMappings = analysis.ClassMappings,
                            ImportedRows = new List<StudentBulkImportImportedRowDto>(),
                            SkippedDuplicates = analysis.Duplicates,
                            FailedRows = analysis.InvalidRows,
                            Warnings = analysis.Warnings
                        });
                    }

                    var entitiesToInsert = new List<(int RowNumber, Student Entity)>(analysis.NewRows.Count);
                    foreach (var row in analysis.NewRows)
                    {
                        var entity = new Student
                        {
                            Name = row.Name,
                            RegisterNumber = row.RegisterNumber,
                            Category = row.Category,
                            Department = row.Department,
                            Section = string.IsNullOrWhiteSpace(row.Section) ? null : row.Section,
                            Year = row.Year,
                            semester = row.Semester,
                            DOB = row.Dob,
                            Email = row.Email,
                            IsActive = true
                        };
                        ApplyNewStudentDefaultsAndHashPassword(entity, row.Password);
                        entitiesToInsert.Add((row.RowNumber, entity));
                    }

                    _context.Students.AddRange(entitiesToInsert.Select(x => x.Entity));
                    await _context.SaveChangesAsync(cancellationToken);
                    await tx.CommitAsync(cancellationToken);

                    var importedRows = entitiesToInsert.Select(x => new StudentBulkImportImportedRowDto
                    {
                        RowNumber = x.RowNumber,
                        StudentId = x.Entity.StudentId,
                        Name = x.Entity.Name,
                        RegisterNumber = x.Entity.RegisterNumber,
                        Category = x.Entity.Category,
                        Department = x.Entity.Department,
                        Section = x.Entity.Section ?? string.Empty,
                        Year = x.Entity.Year,
                        Semester = x.Entity.semester
                    }).ToList();

                    return (true, null, new StudentBulkImportConfirmResultDto
                    {
                        SourceFormat = source.Format,
                        FileName = source.FileName,
                        Message = $"Successfully imported {importedRows.Count} new student(s). Skipped {analysis.Duplicates.Count} duplicate(s); {analysis.InvalidRows.Count} invalid row(s).",
                        TotalRecords = analysis.TotalRecords,
                        InsertedCount = importedRows.Count,
                        SkippedDuplicateCount = analysis.Duplicates.Count,
                        FailedCount = analysis.InvalidRows.Count,
                        DepartmentCheckPassed = analysis.DepartmentCheckPassed,
                        ClassMappings = analysis.ClassMappings,
                        ImportedRows = importedRows,
                        SkippedDuplicates = analysis.Duplicates,
                        FailedRows = analysis.InvalidRows,
                        Warnings = analysis.Warnings
                    });
                }
                catch
                {
                    await tx.RollbackAsync(cancellationToken);
                    throw;
                }
            });
        }

        private async Task<(
            int TotalRecords,
            List<ParsedBulkStudentRow> NewRows,
            List<StudentBulkImportDuplicateRowDto> Duplicates,
            List<StudentBulkImportInvalidRowDto> InvalidRows,
            bool DepartmentCheckPassed,
            List<string> ExistingDepartmentsInDb,
            List<StudentBulkImportClassMappingDto> ClassMappings,
            List<string> Warnings)> AnalyzeBulkImportAsync(BulkTabularParseOutcome parsed, CancellationToken cancellationToken)
        {

            var existingStudents = await _context.Students
                .AsNoTracking()
                .Select(s => new
                {
                    s.StudentId,
                    s.Name,
                    s.RegisterNumber,
                    s.Department,
                    s.Category,
                    s.Year,
                    s.Section
                })
                .ToListAsync(cancellationToken);

            var existingByReg = new Dictionary<string, (int StudentId, string Name, string Department, string Category, int Year, string? Section)>(StringComparer.OrdinalIgnoreCase);
            foreach (var s in existingStudents)
            {
                var key = (s.RegisterNumber ?? string.Empty).Trim();
                if (!string.IsNullOrEmpty(key) && !existingByReg.ContainsKey(key))
                {
                    existingByReg[key] = (s.StudentId, s.Name, s.Department, s.Category ?? "UG", s.Year, s.Section);
                }
            }

            var newRows = new List<ParsedBulkStudentRow>();
            var duplicates = new List<StudentBulkImportDuplicateRowDto>(parsed.InFileDuplicates);

            foreach (var row in parsed.ValidParsedRows)
            {
                if (existingByReg.TryGetValue(row.RegisterNumber, out var existing))
                {
                    duplicates.Add(new StudentBulkImportDuplicateRowDto
                    {
                        RowNumber = row.RowNumber,
                        Name = row.Name,
                        RegisterNumber = row.RegisterNumber,
                        Reason = "Register number already exists in the database.",
                        ExistingStudentId = existing.StudentId,
                        ExistingName = existing.Name,
                        ExistingDepartment = existing.Department,
                        ExistingCategory = existing.Category,
                        ExistingYear = existing.Year,
                        ExistingSection = existing.Section
                    });
                }
                else
                {
                    newRows.Add(row);
                }
            }

            duplicates = duplicates.OrderBy(d => d.RowNumber).ToList();

            var activeHods = await _context.Hods
                .AsNoTracking()
                .Where(h => h.IsActive)
                .Select(h => new { h.HodId, h.Name, h.Department, h.Category })
                .ToListAsync(cancellationToken);

            var activeStaffs = await _context.Staffs
                .AsNoTracking()
                .Where(s => s.IsActive)
                .Select(s => new { s.StaffId, s.Name, s.Department, s.Category, s.Year, s.Section, s.StaffRole })
                .ToListAsync(cancellationToken);

            var existingDepartmentsInDb = existingStudents.Select(s => s.Department)
                .Concat(activeHods.Select(h => h.Department))
                .Concat(activeStaffs.Select(s => s.Department))
                .Where(d => !string.IsNullOrWhiteSpace(d))
                .Select(d => d.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(d => d, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var rowsForMapping = newRows.Count > 0 ? newRows : parsed.ValidParsedRows;
            var classGroups = rowsForMapping
                .GroupBy(r => (
                    Department: r.Department.Trim(),
                    Category: r.Category.Trim().ToUpperInvariant(),
                    r.Year,
                    Section: r.Section.Trim()))
                .ToList();

            var mappings = new List<StudentBulkImportClassMappingDto>();
            var overallWarnings = new List<string>(parsed.Warnings);
            bool allMappingsOk = classGroups.Count > 0;

            foreach (var grp in classGroups)
            {
                var dept = grp.Key.Department;
                var cat = grp.Key.Category;
                var year = grp.Key.Year;
                var sec = grp.Key.Section;

                var matchedHods = activeHods
                    .Where(h => string.Equals((h.Department ?? string.Empty).Trim(), dept, StringComparison.OrdinalIgnoreCase))
                    .Select(h => new StudentBulkImportMatchedHodDto
                    {
                        HodId = h.HodId,
                        Name = h.Name,
                        Department = h.Department ?? string.Empty,
                        Category = h.Category ?? "UG"
                    })
                    .ToList();

                var matchedStaff = activeStaffs
                    .Where(s =>
                    {
                        var roleTrim = (s.StaffRole ?? string.Empty).Trim();
                        bool isClassCoord = string.IsNullOrEmpty(roleTrim)
                            || string.Equals(roleTrim, "Class Coordinator", StringComparison.OrdinalIgnoreCase)
                            || string.Equals(roleTrim, "Class & Event Coordinator", StringComparison.OrdinalIgnoreCase);
                        if (!isClassCoord) return false;

                        bool deptOk = string.Equals((s.Department ?? string.Empty).Trim(), dept, StringComparison.OrdinalIgnoreCase);
                        bool catOk = string.Equals((s.Category ?? "UG").Trim(), cat, StringComparison.OrdinalIgnoreCase);
                        bool yearOk = !s.Year.HasValue || s.Year.Value <= 0 || s.Year.Value == year;
                        bool secOk = string.IsNullOrWhiteSpace(s.Section) || string.Equals(s.Section.Trim(), sec, StringComparison.OrdinalIgnoreCase);
                        return deptOk && catOk && yearOk && secOk;
                    })
                    .Select(s => new StudentBulkImportMatchedStaffDto
                    {
                        StaffId = s.StaffId,
                        Name = s.Name,
                        Department = s.Department ?? string.Empty,
                        Category = s.Category ?? "UG",
                        Year = s.Year,
                        Section = s.Section,
                        StaffRole = string.IsNullOrWhiteSpace(s.StaffRole) ? "Class Coordinator" : s.StaffRole
                    })
                    .ToList();

                var classWarnings = new List<string>();
                bool hodExact = matchedHods.Any(h => string.Equals(h.Department.Trim(), dept, StringComparison.Ordinal));
                bool staffExact = matchedStaff.Any(s => string.Equals(s.Department.Trim(), dept, StringComparison.Ordinal));

                if (matchedHods.Count == 0)
                {
                    classWarnings.Add($"No active HOD found with Department '{dept}'. Existing DB departments: [{string.Join(", ", existingDepartmentsInDb)}].");
                }
                else if (!hodExact)
                {
                    classWarnings.Add($"HOD Department case differs from CSV '{dept}' (found: '{string.Join("', '", matchedHods.Select(h => h.Department).Distinct())}').");
                }

                if (matchedStaff.Count == 0)
                {
                    classWarnings.Add($"No active Class Coordinator Staff found for Department '{dept}', Category '{cat}', Year {year}, Section '{sec}'.");
                }
                else if (!staffExact)
                {
                    classWarnings.Add($"Class Staff Department case differs from CSV '{dept}' (found: '{string.Join("', '", matchedStaff.Select(s => s.Department).Distinct())}').");
                }

                bool mappingVerified = matchedHods.Count > 0 && hodExact && matchedStaff.Count > 0 && staffExact;
                if (!mappingVerified)
                    allMappingsOk = false;

                mappings.Add(new StudentBulkImportClassMappingDto
                {
                    Department = dept,
                    Category = cat,
                    Year = year,
                    Section = sec,
                    RecordCount = grp.Count(),
                    HodMatched = matchedHods.Count > 0,
                    HodDepartmentExactCaseMatch = hodExact,
                    MatchedHods = matchedHods,
                    ClassStaffMatched = matchedStaff.Count > 0,
                    ClassStaffExactCaseMatch = staffExact,
                    MatchedClassStaff = matchedStaff,
                    MappingVerified = mappingVerified,
                    Warnings = classWarnings
                });
            }

            if (classGroups.Count == 0 && newRows.Count == 0 && parsed.ValidParsedRows.Count == 0)
            {
                allMappingsOk = false;
            }

            return (
                parsed.TotalRecords,
                newRows,
                duplicates,
                parsed.InvalidRows,
                allMappingsOk,
                existingDepartmentsInDb,
                mappings,
                overallWarnings
            );
        }

        private static BulkTabularParseOutcome ParseBulkStudentSource(StudentBulkImportSourceDto source)
        {
            if (string.Equals(source.Format, "XLSX", StringComparison.OrdinalIgnoreCase))
            {
                return ParseBulkStudentExcel(source.FileBytes);
            }

            return ParseBulkStudentCsv(source.CsvContent ?? string.Empty);
        }

        private static BulkTabularParseOutcome ParseBulkStudentExcel(byte[]? fileBytes)
        {
            if (fileBytes == null || fileBytes.Length < 4)
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "The uploaded Excel (.xlsx) file is empty or corrupted."
                };
            }

            // Encrypted/password-protected OOXML (.xlsx) and legacy .xls files use the OLE2 Compound File header (D0 CF 11 E0).
            if (fileBytes.Length >= 8
                && fileBytes[0] == 0xD0 && fileBytes[1] == 0xCF && fileBytes[2] == 0x11 && fileBytes[3] == 0xE0
                && fileBytes[4] == 0xA1 && fileBytes[5] == 0xB1 && fileBytes[6] == 0x1A && fileBytes[7] == 0xE1)
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "Password-protected, encrypted, or legacy .xls Excel files are not supported. Please save an unencrypted .xlsx workbook and re-upload."
                };
            }

            // Valid .xlsx files are ZIP archives starting with PK\x03\x04
            if (!(fileBytes[0] == 0x50 && fileBytes[1] == 0x4B && fileBytes[2] == 0x03 && fileBytes[3] == 0x04))
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "The uploaded .xlsx file is corrupted or not a valid Excel workbook."
                };
            }

            try
            {
                using var ms = new MemoryStream(fileBytes, writable: false);
                using var workbook = new XLWorkbook(ms);
                var ws = workbook.Worksheets.FirstOrDefault();
                if (ws == null)
                {
                    return new BulkTabularParseOutcome
                    {
                        FatalFileError = true,
                        FatalErrorMessage = "The Excel workbook does not contain any worksheets."
                    };
                }

                var lastRowCell = ws.LastRowUsed(XLCellsUsedOptions.Contents);
                var lastColCell = ws.LastColumnUsed(XLCellsUsedOptions.Contents);
                if (lastRowCell == null || lastColCell == null)
                {
                    return new BulkTabularParseOutcome
                    {
                        FatalFileError = true,
                        FatalErrorMessage = "The first worksheet in the Excel file is empty."
                    };
                }

                int lastRow = lastRowCell.RowNumber();
                int lastCol = lastColCell.ColumnNumber();

                if (lastRow < 2)
                {
                    return new BulkTabularParseOutcome
                    {
                        FatalFileError = true,
                        FatalErrorMessage = "Excel worksheet must include a header row (row 1) and at least one student data row."
                    };
                }

                if (lastCol > MaxBulkImportColumns)
                {
                    return new BulkTabularParseOutcome
                    {
                        FatalFileError = true,
                        FatalErrorMessage = $"Excel worksheet has too many columns ({lastCol}). Maximum supported is {MaxBulkImportColumns}."
                    };
                }

                if (lastRow - 1 > MaxBulkImportDataRows * 2)
                {
                    // Guard before scanning huge sparse ranges while still allowing trailing blanks
                    int nonEmptyCount = 0;
                    foreach (var rowUsed in ws.RowsUsed(XLCellsUsedOptions.Contents))
                    {
                        if (rowUsed.RowNumber() > 1) nonEmptyCount++;
                        if (nonEmptyCount > MaxBulkImportDataRows)
                        {
                            return new BulkTabularParseOutcome
                            {
                                FatalFileError = true,
                                FatalErrorMessage = $"Excel file exceeds the maximum limit of {MaxBulkImportDataRows} student rows per import."
                            };
                        }
                    }
                }

                var headerCols = new List<string>(lastCol);
                for (int c = 1; c <= lastCol; c++)
                {
                    var (valText, cellErr) = ReadExcelCellSafe(ws.Cell(1, c));
                    if (!string.IsNullOrEmpty(cellErr))
                    {
                        return new BulkTabularParseOutcome
                        {
                            FatalFileError = true,
                            FatalErrorMessage = $"Header row (row 1, column {c}) {cellErr}."
                        };
                    }
                    headerCols.Add(valText);
                }

                var rawRows = new List<(int RowNumber, List<string> Cols, List<string> CellErrors)>();
                for (int r = 2; r <= lastRow; r++)
                {
                    var cols = new List<string>(lastCol);
                    var cellErrors = new List<string>();
                    bool rowHasAnyContent = false;

                    for (int c = 1; c <= lastCol; c++)
                    {
                        var (valText, cellErr) = ReadExcelCellSafe(ws.Cell(r, c));
                        if (!string.IsNullOrEmpty(cellErr))
                        {
                            var hLabel = string.IsNullOrWhiteSpace(headerCols[c - 1]) ? $"Column {c}" : headerCols[c - 1];
                            cellErrors.Add($"Column '{hLabel}' {cellErr}.");
                            rowHasAnyContent = true;
                        }
                        else if (!string.IsNullOrWhiteSpace(valText))
                        {
                            rowHasAnyContent = true;
                        }
                        cols.Add(valText);
                    }

                    if (!rowHasAnyContent)
                        continue; // Skip completely empty Excel rows while keeping exact Excel RowNumber

                    rawRows.Add((r, cols, cellErrors));
                    if (rawRows.Count > MaxBulkImportDataRows)
                    {
                        return new BulkTabularParseOutcome
                        {
                            FatalFileError = true,
                            FatalErrorMessage = $"Excel file exceeds the maximum limit of {MaxBulkImportDataRows} student rows per import."
                        };
                    }
                }

                return ParseTabularStudentRows(headerCols, rawRows, isExcel: true);
            }
            catch (Exception ex) when (ex is InvalidDataException or FileFormatException or FormatException or ArgumentException or IOException)
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "Unable to read Excel (.xlsx) file: the workbook may be corrupted, password-protected, or malformed."
                };
            }
            catch (Exception)
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "Unable to read Excel (.xlsx) file: ensure it is a valid, unencrypted Microsoft Excel (.xlsx) workbook."
                };
            }
        }

        private static (string Value, string? Error) ReadExcelCellSafe(IXLCell cell)
        {
            XLCellValue val;
            try
            {
                val = cell.Value;
            }
            catch
            {
                return (string.Empty, "contains an invalid or unreadable formula");
            }

            if (val.IsError)
            {
                var errCode = val.GetError();
                return (string.Empty, cell.HasFormula
                    ? $"contains a formula error ({errCode})"
                    : $"contains an Excel error value ({errCode})");
            }

            return val.Type switch
            {
                XLDataType.Blank => (string.Empty, null),
                XLDataType.Text => (val.GetText().Trim(), null),
                XLDataType.Number => (FormatExcelNumericCell(cell, val.GetNumber()), null),
                XLDataType.DateTime => (val.GetDateTime().ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture), null),
                XLDataType.Boolean => (val.GetBoolean() ? "TRUE" : "FALSE", null),
                XLDataType.TimeSpan => (val.GetTimeSpan().ToString("c", System.Globalization.CultureInfo.InvariantCulture), null),
                _ => (val.ToString(System.Globalization.CultureInfo.InvariantCulture).Trim(), null)
            };
        }

        private static string FormatExcelNumericCell(IXLCell cell, double numericValue)
        {
            // Preserve leading zeros only when the Excel cell uses an explicit zero-padding integer format (e.g., "00000").
            var numFmt = (cell.Style.NumberFormat.Format ?? string.Empty).Trim();
            if (!string.IsNullOrEmpty(numFmt)
                && numFmt.Length >= 2
                && numFmt.All(ch => ch == '0')
                && numericValue >= 0
                && Math.Abs(numericValue - Math.Truncate(numericValue)) < 1e-9)
            {
                return cell.GetFormattedString().Trim();
            }

            return numericValue.ToString(System.Globalization.CultureInfo.InvariantCulture).Trim();
        }

        private static BulkTabularParseOutcome ParseBulkStudentCsv(string csvContent)
        {
            if (string.IsNullOrWhiteSpace(csvContent))
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "CSV content is empty.",
                    Warnings = new List<string> { "CSV content is empty." }
                };
            }

            var cleaned = csvContent.TrimStart('\uFEFF');
            var rawLines = cleaned
                .Split(new[] { "\r\n", "\n" }, StringSplitOptions.None)
                .ToList();

            while (rawLines.Count > 0 && string.IsNullOrWhiteSpace(rawLines[^1]))
                rawLines.RemoveAt(rawLines.Count - 1);

            if (rawLines.Count < 2)
            {
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = "CSV must include a header row and at least one student data row.",
                    Warnings = new List<string> { "CSV must include a header row and at least one student data row." }
                };
            }

            var headerCols = SplitCsvLine(rawLines[0]);
            var rawRows = new List<(int RowNumber, List<string> Cols, List<string> CellErrors)>();
            for (int lineIdx = 1; lineIdx < rawLines.Count; lineIdx++)
            {
                var line = rawLines[lineIdx];
                if (string.IsNullOrWhiteSpace(line)) continue;
                rawRows.Add((lineIdx + 1, SplitCsvLine(line), new List<string>()));
                if (rawRows.Count > MaxBulkImportDataRows)
                {
                    return new BulkTabularParseOutcome
                    {
                        FatalFileError = true,
                        FatalErrorMessage = $"CSV file exceeds the maximum limit of {MaxBulkImportDataRows} student rows per import."
                    };
                }
            }

            return ParseTabularStudentRows(headerCols, rawRows, isExcel: false);
        }

        private static BulkTabularParseOutcome ParseTabularStudentRows(
            List<string> headerCols,
            IReadOnlyList<(int RowNumber, List<string> Cols, List<string> CellErrors)> rawRows,
            bool isExcel)
        {
            var formatLabel = isExcel ? "Excel (.xlsx)" : "CSV";
            if (rawRows.Count == 0)
            {
                var msg = $"{formatLabel} file contains no student data rows.";
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = msg,
                    Warnings = new List<string> { msg }
                };
            }

            static string NormalizeHeader(string h)
            {
                var sb = new System.Text.StringBuilder(h.Length);
                foreach (var ch in h.Trim().ToLowerInvariant())
                {
                    if (char.IsLetterOrDigit(ch)) sb.Append(ch);
                }
                return sb.ToString();
            }

            var colIndex = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < headerCols.Count; i++)
            {
                var norm = NormalizeHeader(headerCols[i]);
                if (!string.IsNullOrEmpty(norm) && !colIndex.ContainsKey(norm))
                    colIndex[norm] = i;
            }

            int FindCol(params string[] aliases)
            {
                foreach (var a in aliases)
                {
                    if (colIndex.TryGetValue(a, out var idx))
                        return idx;
                }
                return -1;
            }

            int idxName = FindCol("name", "studentname");
            int idxReg = FindCol("registernumber", "regno", "register");
            int idxCat = FindCol("categoryugpg", "category");
            int idxDept = FindCol("department", "dept");
            int idxSec = FindCol("section", "sec");
            int idxYear = FindCol("year");
            int idxSem = FindCol("semester", "sem");
            int idxEmail = FindCol("email", "emailid");
            int idxPass = FindCol("password");
            int idxDob = FindCol("dob", "dateofbirth");

            var warnings = new List<string>();
            if (idxName < 0 || idxReg < 0 || idxDept < 0 || idxYear < 0 || idxSem < 0 || idxPass < 0)
            {
                var missingColsMsg = $"{formatLabel} header row is missing one or more required columns (NAME, REGISTER NUMBER, DEPARTMENT, YEAR, SEMESTER, PASSWORD).";
                warnings.Add(missingColsMsg);
                return new BulkTabularParseOutcome
                {
                    FatalFileError = true,
                    FatalErrorMessage = missingColsMsg,
                    TotalRecords = rawRows.Count,
                    Warnings = warnings
                };
            }

            var validRows = new List<ParsedBulkStudentRow>();
            var inFileDuplicates = new List<StudentBulkImportDuplicateRowDto>();
            var invalidRows = new List<StudentBulkImportInvalidRowDto>();
            var firstSeenRowByReg = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

            foreach (var rawRow in rawRows)
            {
                int rowNum = rawRow.RowNumber;
                var cols = rawRow.Cols;
                string GetVal(int idx) => (idx >= 0 && idx < cols.Count) ? cols[idx].Trim() : string.Empty;

                var name = GetVal(idxName);
                var reg = GetVal(idxReg);
                var catRaw = GetVal(idxCat);
                var dept = GetVal(idxDept);
                var sec = GetVal(idxSec);
                var yearRaw = GetVal(idxYear);
                var semRaw = GetVal(idxSem);
                var email = GetVal(idxEmail);
                var password = GetVal(idxPass);
                var dobRaw = GetVal(idxDob);

                var rowErrors = new List<string>(rawRow.CellErrors);
                if (string.IsNullOrWhiteSpace(name)) rowErrors.Add("NAME is required.");
                if (string.IsNullOrWhiteSpace(reg)) rowErrors.Add("REGISTER NUMBER is required.");

                var cat = string.IsNullOrWhiteSpace(catRaw) ? "UG" : catRaw.Trim().ToUpperInvariant();
                if (cat != "UG" && cat != "PG") rowErrors.Add($"Invalid CATEGORY '{catRaw}' (expected UG or PG).");

                if (string.IsNullOrWhiteSpace(dept)) rowErrors.Add("DEPARTMENT is required.");

                if (!int.TryParse(yearRaw, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out int year) || year < 1 || year > 5)
                    rowErrors.Add($"Invalid YEAR '{yearRaw}' (expected whole number 1-5).");

                if (!int.TryParse(semRaw, System.Globalization.NumberStyles.Integer, System.Globalization.CultureInfo.InvariantCulture, out int semester) || semester < 1 || semester > 10)
                    rowErrors.Add($"Invalid SEMESTER '{semRaw}' (expected whole number 1-10).");

                if (!string.IsNullOrWhiteSpace(email))
                {
                    try
                    {
                        var mail = new System.Net.Mail.MailAddress(email);
                        if (!string.Equals(mail.Address, email, StringComparison.OrdinalIgnoreCase) || !email.Contains('.'))
                            rowErrors.Add($"Invalid EMAIL '{email}'.");
                    }
                    catch
                    {
                        rowErrors.Add($"Invalid EMAIL '{email}'.");
                    }
                }

                DateTime? parsedDob = null;
                if (!string.IsNullOrWhiteSpace(dobRaw))
                {
                    if (DateTime.TryParse(dobRaw, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var dt))
                        parsedDob = dt;
                    else
                        rowErrors.Add($"Invalid DOB '{dobRaw}'.");
                }

                if (string.IsNullOrWhiteSpace(password))
                    rowErrors.Add("PASSWORD is required for new students.");

                if (rowErrors.Count > 0)
                {
                    invalidRows.Add(new StudentBulkImportInvalidRowDto
                    {
                        RowNumber = rowNum,
                        Name = name,
                        RegisterNumber = reg,
                        Errors = rowErrors.Distinct().ToList()
                    });
                    continue;
                }

                if (firstSeenRowByReg.TryGetValue(reg, out var firstRow))
                {
                    inFileDuplicates.Add(new StudentBulkImportDuplicateRowDto
                    {
                        RowNumber = rowNum,
                        Name = name,
                        RegisterNumber = reg,
                        Reason = $"Duplicate register number within file (first seen at row {firstRow})."
                    });
                    continue;
                }

                firstSeenRowByReg[reg] = rowNum;
                validRows.Add(new ParsedBulkStudentRow
                {
                    RowNumber = rowNum,
                    Name = name,
                    RegisterNumber = reg,
                    Category = cat,
                    Department = dept,
                    Section = sec,
                    Year = year,
                    Semester = semester,
                    Email = string.IsNullOrWhiteSpace(email) ? null : email,
                    Dob = parsedDob,
                    Password = password
                });
            }

            return new BulkTabularParseOutcome
            {
                TotalRecords = rawRows.Count,
                ValidParsedRows = validRows,
                InFileDuplicates = inFileDuplicates,
                InvalidRows = invalidRows,
                Warnings = warnings
            };
        }

        private static List<string> SplitCsvLine(string line)
        {
            var fields = new List<string>();
            var current = new System.Text.StringBuilder();
            bool inQuotes = false;

            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (inQuotes)
                {
                    if (c == '"')
                    {
                        if (i + 1 < line.Length && line[i + 1] == '"')
                        {
                            current.Append('"');
                            i++;
                        }
                        else
                        {
                            inQuotes = false;
                        }
                    }
                    else
                    {
                        current.Append(c);
                    }
                }
                else if (c == '"')
                {
                    inQuotes = true;
                }
                else if (c == ',')
                {
                    fields.Add(current.ToString());
                    current.Clear();
                }
                else
                {
                    current.Append(c);
                }
            }

            fields.Add(current.ToString());
            return fields;
        }
    }
}