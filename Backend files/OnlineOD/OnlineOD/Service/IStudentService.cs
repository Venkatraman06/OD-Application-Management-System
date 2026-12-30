using OnlineOD.Dtos;
using OnlineOD.Models;

namespace OnlineOD.Service
{
    public interface IStudentService
    {
        Task<List<Student>> GetAllStudentsAsync();
        Task<Student> GetStudentByIdAsync(int id);
        Task<Student> AddStudentAsync(Student student);
        Task<Student> UpdateStudentAsync(Student student);
        Task<bool> DeleteStudentAsync(int id);
        Task<Student> LoginAsync(string registerNumber, string password);
        Task<Student> GetByRegisterNumberAsync(string registerNumber);
        Task<List<Student>> GetStudentsBySectionAsync(string department, string? section, int? year = null, string? category = null);
        Task<Student?> ToggleStudentStatusAsync(int studentId, int staffId);
        Task<List<StudentOdHistoryDto>> GetStudentsOdHistoryAsync(string? department = null, string? section = null, int? year = null, string? category = null);
        Task<StudentBulkImportPreviewResultDto> PreviewBulkStudentImportAsync(string csvContent, CancellationToken cancellationToken = default);
        Task<(bool Success, string? ErrorMessage, StudentBulkImportPreviewResultDto Result)> PreviewBulkStudentImportAsync(StudentBulkImportSourceDto source, CancellationToken cancellationToken = default);
        Task<(bool Success, string? ErrorMessage, StudentBulkImportConfirmResultDto Result)> ConfirmBulkStudentImportAsync(string csvContent, bool confirmImport, CancellationToken cancellationToken = default);
        Task<(bool Success, string? ErrorMessage, StudentBulkImportConfirmResultDto Result)> ConfirmBulkStudentImportAsync(StudentBulkImportSourceDto source, bool confirmImport, CancellationToken cancellationToken = default);
    }
}