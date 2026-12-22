package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.live.FeedRequest;
import dev.folio.core.live.GapReason;
import dev.folio.core.live.Quote;
import dev.folio.service.LiveQuoteService;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicInteger;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.online.RateLimitExceededException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/** When a feed is asked, and when it is left alone. */
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class LiveQuoteServiceTest {

    private static final Duration PACE = Duration.ofMinutes(5);
    private static final Instant MORNING = Instant.parse("2024-06-14T08:00:00Z");

    private final TestClock clock = new TestClock();
    private final LiveQuoteService service = new LiveQuoteService(clock);
    private final AtomicInteger calls = new AtomicInteger();

    private static final class TestClock extends Clock {
        volatile Instant now = MORNING;

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            throw new UnsupportedOperationException();
        }
    }

    @AfterEach
    void stop() {
        service.close();
    }

    @Test
    void twoTabsCauseOneRequest() {
        FeedRequest<Quote> quote = request("a", () -> quote(100 + calls.get(), null, null));
        service.ask(Map.of(quote, PACE));
        service.ask(Map.of(request("a", () -> quote(1, null, null)), PACE));
        settle(quote);
        service.ask(Map.of(quote, PACE));
        settle(quote);
        assertEquals(1, calls.get());

        clock.now = MORNING.plus(PACE);
        assertTrue(service.isPending(quote, PACE));
        assertEquals(1, calls.get(), "nothing is loaded before somebody asks");
        service.ask(Map.of(quote, PACE));
        settle(quote);
        assertEquals(2, calls.get());
    }

    @Test
    void theOpenSecurityIsAskedEveryMinute() {
        FeedRequest<Quote> quote = request("a", () -> quote(100, null, null));
        askAndSettle(quote);
        clock.now = MORNING.plusSeconds(60);
        assertFalse(service.isPending(quote, PACE));
        assertTrue(service.isPending(quote, Duration.ofMinutes(1)));
    }

    @Test
    void aRateLimitPausesTheWholeSourceForTheTimeItNames() {
        FeedRequest<Quote> refused = request("a", () -> {
            throw new RateLimitExceededException(Duration.ofMinutes(7), "slow down");
        });
        FeedRequest<Quote> neighbour = request("b", () -> quote(100, null, null));
        Map<FeedRequest<?>, Duration> both = new LinkedHashMap<>();
        both.put(refused, PACE);
        both.put(neighbour, PACE);
        service.ask(both);
        settle(refused);
        settle(neighbour);
        assertEquals(GapReason.RATE_LIMITED, service.answer(refused).failure());

        clock.now = MORNING.plus(Duration.ofMinutes(6));
        service.ask(both);
        assertEquals(1, calls.get());
        assertEquals(Duration.ofMinutes(1), service.idle(refused, PACE));
    }

    @Test
    void aRateLimitWithoutATimePausesLongerEachTime() {
        FeedRequest<Quote> refused = request("a", () -> {
            throw new RateLimitExceededException(null, "slow down");
        });
        for (int minutes : new int[] {1, 2, 4, 8, 16, 30, 30}) {
            askAndSettle(refused);
            assertEquals(Duration.ofMinutes(minutes), service.idle(refused, Duration.ofMinutes(1)));
            clock.now = clock.now.plus(Duration.ofMinutes(minutes));
        }
    }

    @Test
    void aFailureKeepsTheLastQuoteAndIsRepeatedLessOften() {
        FeedRequest<Quote> quote = request("a", () -> {
            if (calls.get() > 1) throw new IOException("broken");
            return quote(100, null, null);
        });
        askAndSettle(quote);
        for (int minutes : new int[] {5, 5, 10, 20, 30, 30}) {
            assertEquals(Duration.ofMinutes(minutes), service.idle(quote, PACE));
            clock.now = clock.now.plus(Duration.ofMinutes(minutes));
            askAndSettle(quote);
        }
        assertEquals(GapReason.ERROR, service.answer(quote).failure());
        assertEquals(quote(100, null, null).price(), service.answer(quote).value().price());
    }

    @Test
    void afterTheCloseThereIsOneMoreRequestAndThenQuietUntilTheNextOpening() {
        Instant opens = Instant.parse("2024-06-14T07:00:00Z");
        Instant closes = Instant.parse("2024-06-14T15:30:00Z");
        FeedRequest<Quote> quote = request("a", () -> quote(100, opens, closes));
        askAndSettle(quote);
        clock.now = closes.plus(Duration.ofMinutes(5));
        askAndSettle(quote);
        assertTrue(service.idle(quote, PACE).compareTo(PACE) <= 0, "the last price can still arrive");
        clock.now = closes.plus(Duration.ofMinutes(21));
        askAndSettle(quote);
        assertEquals(3, calls.get());
        assertEquals(Instant.parse("2024-06-15T07:00:00Z"), clock.now.plus(service.idle(quote, PACE)));
    }

    @Test
    void beforeTheOpeningTheLastQuoteStays() {
        Instant opens = Instant.parse("2024-06-14T13:30:00Z");
        FeedRequest<Quote> quote = request("a", () -> quote(100, opens, Instant.parse("2024-06-14T20:00:00Z")));
        askAndSettle(quote);
        assertEquals(opens, clock.now.plus(service.idle(quote, PACE)));
    }

    @Test
    void equalAnswersOfASourceWithoutHoursStretchThePace() {
        FeedRequest<Quote> quote = request("a", () -> quote(100, null, null));
        for (int minutes : new int[] {5, 5, 5, 10, 20, 30, 30}) {
            askAndSettle(quote);
            assertEquals(Duration.ofMinutes(minutes), service.idle(quote, PACE));
            clock.now = clock.now.plus(Duration.ofMinutes(minutes));
        }
    }

    @Test
    void aHangingSourceDoesNotHoldUpTheOthers() {
        CountDownLatch hanging = new CountDownLatch(1);
        FeedRequest<Quote> slow = new FeedRequest<>("slow", "slow.example", Duration.ZERO, () -> {
            hanging.await();
            return quote(1, null, null);
        });
        FeedRequest<Quote> quick = request("a", () -> quote(100, null, null));
        Map<FeedRequest<?>, Duration> both = new LinkedHashMap<>();
        both.put(slow, PACE);
        both.put(quick, PACE);
        service.ask(both);
        settle(quick);
        assertNull(service.answer(slow).value());
        assertTrue(service.isPending(slow, PACE));
        hanging.countDown();
        settle(slow);
    }

    private FeedRequest<Quote> request(String key, Callable<Quote> answer) {
        return new FeedRequest<>(key, "example.org", Duration.ZERO, () -> {
            calls.incrementAndGet();
            return answer.call();
        });
    }

    private void askAndSettle(FeedRequest<Quote> request) {
        service.ask(Map.of(request, PACE));
        settle(request);
    }

    /** Until the source can be asked again; an answer is there a moment before that. */
    private void settle(FeedRequest<Quote> request) {
        assertTrue(Poll.until(() -> !service.isBusy(request), Duration.ofSeconds(20)));
    }

    private static Quote quote(double price, Instant opens, Instant closes) {
        LatestSecurityPrice latest = StubQuoteFeed.quote(LocalDate.of(2024, 6, 14), price);
        return new Quote("TEST", latest, null, null, null, opens, closes, List.of());
    }
}
