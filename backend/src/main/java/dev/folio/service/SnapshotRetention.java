package dev.folio.service;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

/**
 * Tiered retention for Pre-Write Snapshot Backups (see docs/adr/0001-tiered-snapshot-retention.md).
 *
 * <p>Keeps the newest {@code keepLast} snapshots plus one anchor per hour, day and ISO week for the
 * newest {@code keepHourly}/{@code keepDaily}/{@code keepWeekly} periods that contain snapshots.
 * The anchor of a period is its OLDEST snapshot, i.e. the state before the first write of that period,
 * so a burst of writes collapses into a single "before the burst" restore point and can never evict
 * anchors of earlier periods: those only age out as new periods with writes appear.
 */
public record SnapshotRetention(int keepLast, int keepHourly, int keepDaily, int keepWeekly, ZoneId zone) {

    public static final int DEFAULT_KEEP_LAST = 20;
    public static final int DEFAULT_KEEP_HOURLY = 48;
    public static final int DEFAULT_KEEP_DAILY = 30;
    public static final int DEFAULT_KEEP_WEEKLY = 52;

    public record Snapshot(String id, Instant createdAt) {}

    public SnapshotRetention {
        // keepLast >= 1 keeps the snapshot a write just took, which its rollback path reloads from.
        keepLast = Math.max(1, keepLast);
        keepHourly = Math.max(0, keepHourly);
        keepDaily = Math.max(0, keepDaily);
        keepWeekly = Math.max(0, keepWeekly);
        zone = zone == null ? ZoneId.systemDefault() : zone;
    }

    public static SnapshotRetention defaults() {
        return withKeepLast(DEFAULT_KEEP_LAST);
    }

    public static SnapshotRetention withKeepLast(int keepLast) {
        return new SnapshotRetention(keepLast, DEFAULT_KEEP_HOURLY, DEFAULT_KEEP_DAILY, DEFAULT_KEEP_WEEKLY,
            ZoneId.systemDefault());
    }

    /** Returns the ids to keep; every other snapshot may be deleted. */
    public Set<String> selectKept(List<Snapshot> snapshots, Set<String> protectedIds) {
        List<Snapshot> newestFirst = snapshots.stream()
            .sorted(Comparator.comparing(Snapshot::createdAt).thenComparing(Snapshot::id).reversed())
            .toList();

        Set<String> kept = new HashSet<>(protectedIds);
        newestFirst.stream().limit(keepLast).forEach(s -> kept.add(s.id()));
        keepPeriodAnchors(newestFirst, keepHourly,
            t -> t.atZone(zone).truncatedTo(ChronoUnit.HOURS).toLocalDateTime(), kept);
        keepPeriodAnchors(newestFirst, keepDaily, t -> t.atZone(zone).toLocalDate(), kept);
        keepPeriodAnchors(newestFirst, keepWeekly,
            t -> t.atZone(zone).toLocalDate().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)), kept);
        return kept;
    }

    private static void keepPeriodAnchors(List<Snapshot> newestFirst, int periods,
                                          Function<Instant, Object> periodOf, Set<String> kept) {
        if (periods == 0) return;
        // Insertion order = newest period first; the last snapshot seen per period is its oldest.
        Map<Object, Snapshot> oldestPerPeriod = new LinkedHashMap<>();
        for (Snapshot s : newestFirst) {
            oldestPerPeriod.put(periodOf.apply(s.createdAt()), s);
        }
        oldestPerPeriod.values().stream().limit(periods).forEach(s -> kept.add(s.id()));
    }
}
