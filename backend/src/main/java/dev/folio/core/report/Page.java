package dev.folio.core.report;

import java.util.List;

/** One window of a fully materialized, already sorted list. Limit is clamped to 1..MAX_LIMIT, offset to 0..total. */
record Page<T>(int total, int limit, int offset, List<T> items) {

    static final int MAX_LIMIT = 1000;

    static <T> Page<T> of(List<T> all, int limit, int offset) {
        int total = all.size();
        int safeLimit = Math.max(1, Math.min(limit, MAX_LIMIT));
        int safeOffset = Math.max(0, Math.min(offset, total));
        int end = Math.min(total, safeOffset + safeLimit);
        return new Page<>(total, safeLimit, safeOffset, List.copyOf(all.subList(safeOffset, end)));
    }
}
