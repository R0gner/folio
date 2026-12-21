package dev.folio.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import dev.folio.core.model.Nullable;
import java.time.Duration;
import java.util.Collection;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingDeque;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Lookups at one slow, unreliable place (a search source, the quote feeds): a few threads, a time limit, shared
 * running requests, a bounded cache of the answers, and a pause when the place asks for one.
 *
 * <p>Nobody waits longer than the limit, counted from the moment a lookup was asked for. The request itself may go
 * on (a blocked socket cannot be interrupted); its late answer still serves the next one who asks. Newer lookups
 * run first and push the oldest waiting one out, so typing quickly never works off a backlog.
 */
final class LookupPool<K, V> implements AutoCloseable {

    enum State { PENDING, DONE, FAILED, PAUSED }

    /**
     * @param failedFor how long a failure is kept, so repeated polls do not repeat the request
     * @param pause     how long nothing is asked after the place refused with a rate limit
     */
    record Limits(int threads, int waiting, Duration answer, Duration doneFor, Duration failedFor, Duration pause, int entries) {}

    @FunctionalInterface
    interface Call<K, V> {
        V run(K key) throws Exception;
    }

    /** @param order rises with every answer of any pool, so answers can be sorted by arrival */
    record Answer<V>(State state, @Nullable V value, @Nullable String error, long order, long validUntil) {}

    static final class Entry<V> {
        final CompletableFuture<Void> settled = new CompletableFuture<>();
        private volatile Answer<V> answer = new Answer<>(State.PENDING, null, null, 0, 0);

        Answer<V> answer() {
            return answer;
        }

        boolean pending() {
            return answer.state() == State.PENDING;
        }
    }

    private static final AtomicLong ORDER = new AtomicLong();

    private final String name;
    private final Limits limits;
    private final Call<K, V> call;
    private final Function<Throwable, String> describe;
    private final Predicate<Throwable> refuses;
    private final ScheduledExecutorService timer;
    private final Ticker ticker;
    private final Cache<K, Entry<V>> entries;
    private final LinkedBlockingDeque<Runnable> queue;
    private final ThreadPoolExecutor threads;
    private final Object health = new Object();
    private long pausedUntil;
    private boolean paused;
    private int failuresInARow;
    private String lastError;

    LookupPool(String name, Limits limits, ScheduledExecutorService timer, Ticker ticker, Call<K, V> call,
               Function<Throwable, String> describe, Predicate<Throwable> refuses) {
        this.name = name;
        this.limits = limits;
        this.timer = timer;
        this.ticker = ticker;
        this.call = call;
        this.describe = describe;
        this.refuses = refuses;
        this.entries = Caffeine.newBuilder().maximumSize(limits.entries()).ticker(ticker).executor(Runnable::run)
            .expireAfterWrite(limits.doneFor()).build();
        this.queue = new LinkedBlockingDeque<>(limits.waiting()) {
            private static final long serialVersionUID = 1L;

            @Override
            public boolean offer(Runnable newest) {
                return offerFirst(newest);
            }
        };
        this.threads = new ThreadPoolExecutor(limits.threads(), limits.threads(), 30, TimeUnit.SECONDS, queue, r -> {
            Thread t = new Thread(r, name);
            t.setDaemon(true);
            return t;
        }, (rejected, pool) -> {
            if (queue.pollLast() instanceof LookupPool<?, ?>.Job oldest) oldest.drop();
            if (!pool.isShutdown()) pool.execute(rejected);
        });
        this.threads.allowCoreThreadTimeOut(true);
    }

    /** The running or cached lookup for {@code key}, or a new one. Returns at once. */
    Entry<V> ask(K key) {
        AtomicReference<Job> started = new AtomicReference<>();
        Entry<V> entry = entries.asMap().compute(key, (k, old) -> {
            if (old != null && (old.pending() || ticker.read() - old.answer().validUntil() < 0)) return old;
            Entry<V> fresh = new Entry<>();
            Long until = pausedUntil();
            if (until != null) {
                settle(fresh, new Answer<>(State.PAUSED, null, null, ORDER.incrementAndGet(), until));
            } else {
                started.set(new Job(k, fresh));
            }
            return fresh;
        });
        if (started.get() != null) started.get().start();
        return entry;
    }

    /** Waits until one of {@code pending} has an answer; false when none comes within {@code limit}. */
    static boolean awaitAny(Collection<? extends Entry<?>> pending, Duration limit) {
        try {
            CompletableFuture.anyOf(pending.stream().map(e -> e.settled).toArray(CompletableFuture[]::new))
                .get(limit.toMillis(), TimeUnit.MILLISECONDS);
            return true;
        } catch (TimeoutException | ExecutionException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    /** Lookups that failed or timed out since the last one that worked. */
    int failuresInARow() {
        synchronized (health) {
            return failuresInARow;
        }
    }

    @Nullable String lastError() {
        synchronized (health) {
            return lastError;
        }
    }

    void forgetFailures() {
        synchronized (health) {
            failuresInARow = 0;
            lastError = null;
            paused = false;
        }
    }

    private @Nullable Long pausedUntil() {
        synchronized (health) {
            if (paused && ticker.read() - pausedUntil >= 0) paused = false;
            return paused ? pausedUntil : null;
        }
    }

    private void settle(Entry<V> entry, Answer<V> answer) {
        entry.answer = answer;
        entry.settled.complete(null);
    }

    /** One request on its way: queued, running, or overdue. */
    private final class Job implements Runnable {
        private final K key;
        private final Entry<V> entry;
        private ScheduledFuture<?> deadline;

        Job(K key, Entry<V> entry) {
            this.key = key;
            this.entry = entry;
        }

        void start() {
            deadline = timer.schedule(this::expire, limits.answer().toMillis(), TimeUnit.MILLISECONDS);
            threads.execute(this);
        }

        @Override
        public void run() {
            // Overdue before it got a thread: nobody waits for it any more.
            if (!entry.pending()) return;
            try {
                V value = call.run(key);
                finish(State.DONE, value, null, limits.doneFor());
            } catch (Exception | LinkageError e) {
                boolean refused = refuses.test(e);
                if (refused) {
                    synchronized (health) {
                        paused = true;
                        pausedUntil = ticker.read() + limits.pause().toNanos();
                    }
                }
                finish(refused ? State.PAUSED : State.FAILED, null, describe.apply(e), refused ? limits.pause() : limits.failedFor());
            }
        }

        private synchronized void finish(State state, @Nullable V value, @Nullable String error, Duration keep) {
            deadline.cancel(false);
            boolean inTime = entry.pending();
            if (!inTime && state != State.DONE) return;
            settle(entry, new Answer<>(state, value, error, ORDER.incrementAndGet(), ticker.read() + keep.toNanos()));
            if (inTime) record(error);
        }

        private synchronized void expire() {
            if (!entry.pending()) return;
            String error = name + ": no answer within " + limits.answer().toSeconds() + " s";
            settle(entry, new Answer<>(State.FAILED, null, error, ORDER.incrementAndGet(),
                ticker.read() + limits.failedFor().toNanos()));
            record(error);
        }

        /** Pushed out of the queue by newer lookups: whoever still wants it asks again. */
        private synchronized void drop() {
            deadline.cancel(false);
            entries.asMap().remove(key, entry);
            if (entry.pending()) {
                settle(entry, new Answer<>(State.FAILED, null, "Too many lookups at once", ORDER.incrementAndGet(), ticker.read()));
            }
        }

        private void record(@Nullable String error) {
            synchronized (health) {
                failuresInARow = error == null ? 0 : failuresInARow + 1;
                lastError = error;
            }
        }
    }

    @Override
    public void close() {
        threads.shutdownNow();
    }
}
