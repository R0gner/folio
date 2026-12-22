package dev.folio.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import dev.folio.core.model.LiveModels.LiveQuote;
import dev.folio.core.report.LiveReports;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class LiveServiceTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 22);

    /** A US fund of yesterday, published at 02:04 in Berlin, is not the newest price of today. */
    @Test
    void theTimeOfTheTotalIsThatOfAQuoteOfTheDay() {
        Instant morning = Instant.parse("2026-12-22T00:30:00Z");
        LiveReports.Day day = new LiveReports.Day("all", "EUR", TODAY, 100, 1, 0.01, Set.of("coin", "fund"));
        assertEquals(morning, LiveService.newestQuote(List.of(quote("coin", TODAY, morning),
            quote("fund", TODAY.minusDays(1), morning.plusSeconds(2000)), quote("watched", TODAY, morning.plusSeconds(3000))), day));
    }

    private static LiveQuote quote(String uuid, LocalDate date, Instant quotedAt) {
        return new LiveQuote(uuid, 1, "EUR", null, date, quotedAt, "YAHOO", false);
    }
}
