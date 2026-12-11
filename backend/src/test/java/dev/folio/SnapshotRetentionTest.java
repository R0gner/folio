package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.ManagedPortfolio;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.SnapshotRetention;
import dev.folio.service.SnapshotRetention.Snapshot;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Issue #1: a burst of writes must never evict older restore points. */
class SnapshotRetentionTest {

    private static final DateTimeFormatter ID_TS =
        DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmssSSS'Z'").withZone(ZoneOffset.UTC);
    private static final Instant NOW = Instant.parse("2026-12-11T12:30:00Z");

    @TempDir
    Path tempDir;

    private static SnapshotRetention policy(int last, int hourly, int daily, int weekly) {
        return new SnapshotRetention(last, hourly, daily, weekly, ZoneOffset.UTC);
    }

    private static Snapshot snap(String id, Instant at) {
        return new Snapshot(id, at);
    }

    @Test
    void burstKeepsLastNPlusPreBurstAnchorAndAllOlderAnchors() {
        List<Snapshot> snaps = new ArrayList<>();
        snaps.add(snap("lastWeek", NOW.minus(8, ChronoUnit.DAYS)));
        snaps.add(snap("yesterday", NOW.minus(1, ChronoUnit.DAYS)));
        snaps.add(snap("thisMorning", NOW.minus(4, ChronoUnit.HOURS)));
        // 100 writes within ten minutes (the taxonomy re-classification case)
        for (int i = 0; i < 100; i++) {
            snaps.add(snap("burst" + i, NOW.plusSeconds(i * 6L)));
        }

        Set<String> kept = policy(20, 48, 30, 52).selectKept(snaps, Set.of());

        assertTrue(kept.containsAll(Set.of("lastWeek", "yesterday", "thisMorning")));
        assertTrue(kept.contains("burst0"), "state before the burst is the hour anchor");
        for (int i = 80; i < 100; i++) {
            assertTrue(kept.contains("burst" + i));
        }
        assertEquals(3 + 1 + 20, kept.size());
    }

    @Test
    void periodAnchorIsOldestSnapshotOfThePeriodAndOnlyNewestPeriodsCount() {
        List<Snapshot> snaps = new ArrayList<>();
        for (int day = 0; day < 10; day++) {
            Instant dayStart = NOW.truncatedTo(ChronoUnit.DAYS).minus(day, ChronoUnit.DAYS);
            snaps.add(snap("d" + day + "-early", dayStart.plus(8, ChronoUnit.HOURS)));
            snaps.add(snap("d" + day + "-late", dayStart.plus(20, ChronoUnit.HOURS)));
        }

        Set<String> kept = policy(1, 0, 3, 0).selectKept(snaps, Set.of());

        assertEquals(Set.of("d0-late", "d0-early", "d1-early", "d2-early"), kept);
    }

    @Test
    void protectedIdsAreAlwaysKept() {
        List<Snapshot> snaps = List.of(
            snap("old", NOW.minus(400, ChronoUnit.DAYS)),
            snap("new", NOW));
        Set<String> kept = policy(1, 0, 0, 0).selectKept(snaps, Set.of("old"));
        assertEquals(Set.of("old", "new"), kept);
    }

    @Test
    void pruningOnDiskKeepsOlderAnchorsThroughABurst() throws Exception {
        Path source = Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
        Files.copy(source, tempDir.resolve("burst.xml"));
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(adapter, false, 7, policy(3, 48, 30, 52));
        PortfolioRegistry registry = new PortfolioRegistry(tempDir, adapter, Map.of());
        registry.scanDirectory();

        Path backupDir = PersistenceService.snapshotDirFor(tempDir, "burst");
        Files.createDirectories(backupDir);
        Instant real = Instant.now();
        List<String> olderAnchors = List.of(
            ID_TS.format(real.minus(3, ChronoUnit.DAYS)) + "-aaaaaaaa.xml",
            ID_TS.format(real.minus(2, ChronoUnit.DAYS)) + "-bbbbbbbb.xml",
            ID_TS.format(real.minus(1, ChronoUnit.DAYS)) + "-cccccccc.xml");
        for (String id : olderAnchors) {
            Files.copy(source, backupDir.resolve(id));
        }

        List<String> burst = new ArrayList<>();
        for (int i = 0; i < 12; i++) {
            burst.add(registry.writeLocked("burst", (ManagedPortfolio m) -> persistence.createPreWriteSnapshot(m)));
        }

        List<String> remaining = persistence.listBackups(tempDir, "burst").stream()
            .map(PersistenceService.BackupInfo::backupId).toList();
        assertTrue(remaining.containsAll(olderAnchors), "older restore points survive the burst");
        assertTrue(remaining.containsAll(burst.subList(9, 12)), "newest keepLast snapshots are kept");
        assertTrue(remaining.size() <= olderAnchors.size() + 3 + 2,
            "the burst itself collapses to keepLast plus its hour (and possibly day-boundary) anchor");
        registry.close();
    }
}
