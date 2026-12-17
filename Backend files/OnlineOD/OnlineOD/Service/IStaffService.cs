using OnlineOD.Models;

namespace OnlineOD.Service
{
    public interface IStaffService
    {
        Task<List<Staff>> GetAllStaffAsync();
        Task<List<Staff>> GetAllStaffSummaryAsync();
        Task<Staff?> GetStaffByIdAsync(int id);
        Task<Staff?> GetStaffAuthInfoAsync(int id);
        Task<Staff> AddStaffAsync(Staff staff);
        Task<Staff> UpdateStaffAsync(Staff staff);
        Task<bool> DeleteStaffAsync(int id);
        Task<Staff> LoginAsync(string username, string password);
        Task<CompetitionType?> GetCompetitionTypeByIdAsync(int id);
        //Task LoginAsync(object username, object password);
        //Task LoginAsync(string username, object password);
    }
}