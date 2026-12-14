package dev.folio.service;

import dev.folio.core.ops.PlanOps;
import dev.folio.service.MutationExecutor.PlannedChange;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import name.abuchen.portfolio.model.InvestmentPlan;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Books due savings plan executions for plans with PP's "create transactions automatically" flag, as PP
 * desktop does when it opens a file. Runs shortly after start (files are loaded) and then every hour, so a
 * file that is added or reloaded later and a new due date are picked up within the hour.
 *
 * <p>Each plan goes through {@code plan.execute} in its own changeset: pre-write snapshot, atomic save and an
 * audit entry with source {@value #SOURCE}. PP books only dates after the plan's last execution, so a run
 * with nothing due changes nothing and writes nothing; a plan that cannot be booked (e.g. no price yet) is
 * logged and retried on the next run without blocking the others.
 */
public final class PlanAutoBookingService implements AutoCloseable {

    static final String SOURCE = "savings-plan-auto";
    private static final Logger log = LoggerFactory.getLogger(PlanAutoBookingService.class);

    private final PortfolioRegistry registry;
    private final MutationExecutor executor;
    private final boolean enabled;
    private ScheduledExecutorService scheduler;

    public PlanAutoBookingService(PortfolioRegistry registry, MutationExecutor executor, boolean readOnly) {
        this.registry = registry;
        this.executor = executor;
        this.enabled = !readOnly;
    }

    public void start() {
        if (!enabled) return;
        scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "folio-plan-auto-booking");
            t.setDaemon(true);
            return t;
        });
        scheduler.scheduleWithFixedDelay(this::runSafe, 30, TimeUnit.HOURS.toSeconds(1), TimeUnit.SECONDS);
    }

    private void runSafe() {
        try {
            runOnce();
        } catch (RuntimeException e) {
            log.warn("Savings plan auto-booking failed: {}", e.getMessage());
        }
    }

    /** One pass over every file; returns the number of plans that booked something. */
    public int runOnce() {
        if (!enabled) return 0;
        int booked = 0;
        for (PortfolioRegistry.FileSummary file : registry.listFiles()) {
            for (String plan : duePlans(file.id())) {
                try {
                    var op = executor.catalog().<PlanOps.ExecuteInput>get("plan.execute");
                    var res = executor.execute(file.id(),
                        List.of(new PlannedChange(op, null, new PlanOps.ExecuteInput(plan))), false, SOURCE);
                    if (res.changed()) {
                        booked++;
                        log.info("Auto-booked savings plan '{}' in '{}'", plan, file.id());
                    }
                } catch (Exception e) {
                    log.warn("Auto-booking savings plan '{}' in '{}' failed: {}", plan, file.id(), e.getMessage());
                }
            }
        }
        return booked;
    }

    /** Names of the plans with the auto flag whose next execution is due today or earlier. */
    private List<String> duePlans(String fileId) {
        try {
            return registry.readLocked(fileId, managed -> {
                LocalDate today = LocalDate.now();
                List<String> due = new ArrayList<>();
                for (InvestmentPlan p : managed.client().getPlans()) {
                    if (!p.isAutoGenerate() || p.getName() == null) continue;
                    try {
                        LocalDate next = p.getDateOfNextTransactionToBeGenerated();
                        if (next != null && !next.isAfter(today)) due.add(p.getName());
                    } catch (RuntimeException e) {
                        // incomplete plan (no account/security): nothing PP would book either
                    }
                }
                return due;
            });
        } catch (RuntimeException e) {
            return List.of(); // unreadable or locked file: skipped this run
        }
    }

    @Override
    public void close() {
        if (scheduler != null) scheduler.shutdownNow();
    }
}
