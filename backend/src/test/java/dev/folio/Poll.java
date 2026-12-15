package dev.folio;

import java.time.Duration;
import java.util.function.BooleanSupplier;

/**
 * Deadline polling for async state in tests. The one place test code may sleep; {@link TestHygieneTest}
 * keeps every other test polling through this helper (AGENTS.md section 6).
 */
final class Poll {

    private static final long INTERVAL_MS = 25;

    private Poll() {}

    /** Polls {@code condition} until it is true or {@code timeout} elapses; returns the final result. */
    static boolean until(BooleanSupplier condition, Duration timeout) {
        long deadline = System.nanoTime() + timeout.toNanos();
        while (true) {
            if (condition.getAsBoolean()) return true;
            if (System.nanoTime() >= deadline) return condition.getAsBoolean();
            try {
                Thread.sleep(INTERVAL_MS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new AssertionError("Interrupted while polling", e);
            }
        }
    }
}
