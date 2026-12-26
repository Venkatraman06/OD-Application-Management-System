using Microsoft.EntityFrameworkCore;
using OnlineOD.Models;

namespace OnlineOD.Data
{
    public class ApplicationDbContext : DbContext
    {
        public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
            : base(options)
        {
        }

        protected ApplicationDbContext(DbContextOptions options)
            : base(options)
        {
        }

        public DbSet<Student> Students { get; set; }
        public DbSet<Staff> Staffs { get; set; }
        public DbSet<Hod> Hods { get; set; }
        public DbSet<OdApply> OdApplies { get; set; }
        public DbSet<OdCertificate> OdCertificates { get; set; }
        public DbSet<ContactAdminRequest> ContactAdminRequests { get; set; }
        public DbSet<WorkingDayOverride> WorkingDayOverrides { get; set; }
        public DbSet<PasswordResetCode> PasswordResetCodes { get; set; }
        public DbSet<Event> Events { get; set; }
        public DbSet<Admin> Admins { get; set; }
        public DbSet<SystemSetting> SystemSettings { get; set; }
        public DbSet<AcademicSemester> AcademicSemesters { get; set; }
        public DbSet<CompetitionType> CompetitionTypes { get; set; }
        public DbSet<FormTemplate> FormTemplates { get; set; }
        public DbSet<FormTemplateLogo> FormTemplateLogos { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);

            modelBuilder.Entity<Student>()
                .Property(s => s.IsActive)
                .HasDefaultValue(true);

            modelBuilder.Entity<Staff>()
                .Property(s => s.IsActive)
                .HasDefaultValue(true);

            modelBuilder.Entity<Hod>()
                .Property(h => h.IsActive)
                .HasDefaultValue(true);

            modelBuilder.Entity<Event>()
                .Property(e => e.IsActive)
                .HasDefaultValue(true);

            modelBuilder.Entity<Admin>()
                .Property(a => a.IsActive)
                .HasDefaultValue(true);

            modelBuilder.Entity<Admin>()
                .HasIndex(a => a.AdminId)
                .IsUnique();

            modelBuilder.Entity<CompetitionType>()
                .HasIndex(c => c.Name);

            modelBuilder.Entity<Event>()
                .HasOne(e => e.CompetitionType)
                .WithMany()
                .HasForeignKey(e => e.CompetitionTypeId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<Staff>()
                .HasOne(s => s.CompetitionType)
                .WithMany()
                .HasForeignKey(s => s.CompetitionTypeId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<OdApply>()
                .HasOne(o => o.CompetitionTypeNavigation)
                .WithMany()
                .HasForeignKey(o => o.CompetitionTypeId)
                .OnDelete(DeleteBehavior.Restrict);

            modelBuilder.Entity<OdApply>()
                .HasIndex(o => o.CompetitionTypeId);

            modelBuilder.Entity<OdApply>()
                .HasIndex(o => o.EventCoordinatorStatus);

            modelBuilder.Entity<OdApply>()
                .HasIndex(o => o.StudentId);

            modelBuilder.Entity<OdApply>()
                .HasIndex(o => o.AppliedDate);

            modelBuilder.Entity<OdApply>()
                .HasIndex(o => o.EventCoordinatorId);

            modelBuilder.Entity<OdCertificate>()
                .HasIndex(c => c.OdId);

            modelBuilder.Entity<Student>()
                .HasIndex(s => s.Year);

            modelBuilder.Entity<WorkingDayOverride>()
                .HasIndex(w => w.CreatedById);

            modelBuilder.Entity<WorkingDayOverride>()
                .HasIndex(w => w.Year);

            modelBuilder.Entity<FormTemplate>()
                .HasMany(t => t.Logos)
                .WithOne(l => l.FormTemplate)
                .HasForeignKey(l => l.FormTemplateId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<FormTemplateLogo>()
                .HasIndex(l => new { l.FormTemplateId, l.Side, l.DisplayOrder });
        }
    }
}