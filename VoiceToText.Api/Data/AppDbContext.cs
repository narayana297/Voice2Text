using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using VoiceToText.Api.Entities;

namespace VoiceToText.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : IdentityDbContext<AppUser>(options)
{
    public DbSet<RecordingSession> Sessions => Set<RecordingSession>();
    public DbSet<TranscriptLine> TranscriptLines => Set<TranscriptLine>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<RecordingSession>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.MeetingTitle).HasMaxLength(200);
            entity.Property(x => x.AudioSourceType).HasMaxLength(32).IsRequired();
            entity.Property(x => x.ParticipantsJson).HasMaxLength(4000).IsRequired();
            entity.Property(x => x.SpeakerMapJson).HasMaxLength(4000).IsRequired();
            entity.Property(x => x.Status).HasMaxLength(32).IsRequired();
            entity.Property(x => x.RecordingPath).HasMaxLength(512);
            entity.Property(x => x.UserId).HasMaxLength(450).IsRequired();
            entity.HasIndex(x => x.UserId);
            entity.HasMany(x => x.TranscriptLines)
                .WithOne(x => x.Session)
                .HasForeignKey(x => x.SessionId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TranscriptLine>(entity =>
        {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.DiarizedSpeaker).HasMaxLength(64).IsRequired();
            entity.Property(x => x.Speaker).HasMaxLength(64).IsRequired();
            entity.Property(x => x.Text).HasMaxLength(4000).IsRequired();
            entity.HasIndex(x => new { x.SessionId, x.Timestamp });
        });
    }
}
