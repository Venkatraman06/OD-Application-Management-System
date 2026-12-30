namespace OnlineOD.Dtos
{
    public class StudentBulkImportSourceDto
    {
        public string Format { get; set; } = "CSV"; // "CSV" or "XLSX"
        public string? FileName { get; set; }
        public string? CsvContent { get; set; }
        public byte[]? FileBytes { get; set; }
    }

    public class StudentBulkImportRequestDto
    {
        public IFormFile? File { get; set; }
        public string? CsvContent { get; set; }
        public bool ConfirmImport { get; set; } = false;
    }

    public class StudentBulkImportJsonRequestDto
    {
        public string? CsvContent { get; set; }
        public bool ConfirmImport { get; set; } = false;
    }

    public class StudentBulkImportPreviewRowDto
    {
        public int RowNumber { get; set; }
        public string Name { get; set; } = string.Empty;
        public string RegisterNumber { get; set; } = string.Empty;
        public string Category { get; set; } = "UG";
        public string Department { get; set; } = string.Empty;
        public string Section { get; set; } = string.Empty;
        public int Year { get; set; }
        public int Semester { get; set; }
        public string? Email { get; set; }
        public DateTime? Dob { get; set; }
        public bool PasswordProvided { get; set; }
    }

    public class StudentBulkImportDuplicateRowDto
    {
        public int RowNumber { get; set; }
        public string Name { get; set; } = string.Empty;
        public string RegisterNumber { get; set; } = string.Empty;
        public string Reason { get; set; } = string.Empty;
        public int? ExistingStudentId { get; set; }
        public string? ExistingName { get; set; }
        public string? ExistingDepartment { get; set; }
        public string? ExistingCategory { get; set; }
        public int? ExistingYear { get; set; }
        public string? ExistingSection { get; set; }
    }

    public class StudentBulkImportInvalidRowDto
    {
        public int RowNumber { get; set; }
        public string Name { get; set; } = string.Empty;
        public string RegisterNumber { get; set; } = string.Empty;
        public List<string> Errors { get; set; } = new();
    }

    public class StudentBulkImportMatchedStaffDto
    {
        public int StaffId { get; set; }
        public string Name { get; set; } = string.Empty;
        public string Department { get; set; } = string.Empty;
        public string Category { get; set; } = "UG";
        public int? Year { get; set; }
        public string? Section { get; set; }
        public string StaffRole { get; set; } = string.Empty;
    }

    public class StudentBulkImportMatchedHodDto
    {
        public int HodId { get; set; }
        public string Name { get; set; } = string.Empty;
        public string Department { get; set; } = string.Empty;
        public string Category { get; set; } = "UG";
    }

    public class StudentBulkImportClassMappingDto
    {
        public string Department { get; set; } = string.Empty;
        public string Category { get; set; } = "UG";
        public int Year { get; set; }
        public string Section { get; set; } = string.Empty;
        public int RecordCount { get; set; }
        public bool HodMatched { get; set; }
        public bool HodDepartmentExactCaseMatch { get; set; }
        public bool ClassStaffMatched { get; set; }
        public bool ClassStaffExactCaseMatch { get; set; }
        public bool MappingVerified { get; set; }
        public List<StudentBulkImportMatchedHodDto> MatchedHods { get; set; } = new();
        public List<StudentBulkImportMatchedStaffDto> MatchedClassStaff { get; set; } = new();
        public List<string> Warnings { get; set; } = new();
    }

    public class StudentBulkImportPreviewResultDto
    {
        public string SourceFormat { get; set; } = "CSV";
        public string? FileName { get; set; }
        public int TotalRecords { get; set; }
        public int ValidNewCount { get; set; }
        public int DuplicateCount { get; set; }
        public int InvalidCount { get; set; }
        public bool DepartmentCheckPassed { get; set; }
        public List<string> ExistingDepartmentsInDb { get; set; } = new();
        public List<StudentBulkImportClassMappingDto> ClassMappings { get; set; } = new();
        public List<StudentBulkImportPreviewRowDto> NewRecords { get; set; } = new();
        public List<StudentBulkImportDuplicateRowDto> DuplicateRecords { get; set; } = new();
        public List<StudentBulkImportInvalidRowDto> InvalidRecords { get; set; } = new();
        public List<string> Warnings { get; set; } = new();
    }

    public class StudentBulkImportImportedRowDto
    {
        public int RowNumber { get; set; }
        public int StudentId { get; set; }
        public string Name { get; set; } = string.Empty;
        public string RegisterNumber { get; set; } = string.Empty;
        public string Category { get; set; } = "UG";
        public string Department { get; set; } = string.Empty;
        public string Section { get; set; } = string.Empty;
        public int Year { get; set; }
        public int Semester { get; set; }
    }

    public class StudentBulkImportConfirmResultDto
    {
        public string SourceFormat { get; set; } = "CSV";
        public string? FileName { get; set; }
        public string Message { get; set; } = string.Empty;
        public int TotalRecords { get; set; }
        public int InsertedCount { get; set; }
        public int SkippedDuplicateCount { get; set; }
        public int FailedCount { get; set; }
        public bool DepartmentCheckPassed { get; set; }
        public List<StudentBulkImportClassMappingDto> ClassMappings { get; set; } = new();
        public List<StudentBulkImportImportedRowDto> ImportedRows { get; set; } = new();
        public List<StudentBulkImportDuplicateRowDto> SkippedDuplicates { get; set; } = new();
        public List<StudentBulkImportInvalidRowDto> FailedRows { get; set; } = new();
        public List<string> Warnings { get; set; } = new();
    }
}
