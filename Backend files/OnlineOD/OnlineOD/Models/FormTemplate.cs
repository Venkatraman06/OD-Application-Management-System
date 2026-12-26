using System.ComponentModel.DataAnnotations;

namespace OnlineOD.Models
{
    public class FormTemplate
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(150)]
        public string TemplateName { get; set; } = string.Empty;

        [Required]
        [MaxLength(250)]
        public string CollegeName { get; set; } = string.Empty;

        [MaxLength(600)]
        public string CollegeAddress { get; set; } = string.Empty;

        public bool IsDefault { get; set; } = false;

        public bool IsActive { get; set; } = false;

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        public DateTime? UpdatedAt { get; set; }

        public ICollection<FormTemplateLogo> Logos { get; set; } = new List<FormTemplateLogo>();
    }
}
