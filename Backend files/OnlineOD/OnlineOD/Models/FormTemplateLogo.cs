using System.ComponentModel.DataAnnotations;

namespace OnlineOD.Models
{
    public class FormTemplateLogo
    {
        [Key]
        public int Id { get; set; }

        public int FormTemplateId { get; set; }

        public FormTemplate? FormTemplate { get; set; }

        [Required]
        [MaxLength(10)]
        public string Side { get; set; } = "Left"; // "Left" or "Right"

        public int DisplayOrder { get; set; }

        [MaxLength(255)]
        public string FileName { get; set; } = string.Empty;

        [MaxLength(100)]
        public string ContentType { get; set; } = string.Empty;

        [Required]
        public string ImageData { get; set; } = string.Empty; // Persistent data URL

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
