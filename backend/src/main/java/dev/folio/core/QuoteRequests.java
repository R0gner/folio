package dev.folio.core;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;
import name.abuchen.portfolio.online.QuoteFeedData;

/**
 * The feed requests of one quote refresh or live update, sent like PP desktop's price update (UpdatePricesJob):
 * several sources at the same time, the one with the most requests first, and a source one request after the other. A
 * source is PP's grouping criterion, i.e. the feed or the host of a page. Unlike PP, Yahoo and PP's quote service
 * answer a few requests at once, and a source that reports its rate limit is not asked again instead of waited for.
 */
public final class QuoteRequests {

    public static final int MAX_SOURCES = 10;
    /**
     * The other sources have tight limits. PP's feeds for these two are safe on several threads: Yahoo's keep no
     * state, PP's shares only a synchronized page cache and the login (see {@link Source#prepare}).
     */
    private static final Set<String> SEVERAL_AT_ONCE = Set.of("finance.yahoo.com", QuoteSourceCatalog.PP);
    private static final int AT_ONCE = 4;

    private final Map<String, Source> sources = new LinkedHashMap<>();

    /** The answer is there after {@link #send}; it is cancelled if the source reported its rate limit before. */
    public <T> Future<T> add(String source, Callable<T> request) {
        FutureTask<T> task = new FutureTask<>(request);
        sources.computeIfAbsent(source, Source::new).waiting.add(task);
        return task;
    }

    /** Sends all requests on threads of its own and returns when every one is answered or cancelled. */
    public void send() {
        Semaphore free = new Semaphore(MAX_SOURCES);
        try (ExecutorService threads = Executors.newCachedThreadPool(QuoteRequests::thread)) {
            sources.values().stream().sorted(Comparator.comparingInt((Source s) -> s.waiting.size()).reversed())
                .forEach(source -> {
                    free.acquireUninterruptibly();
                    source.start(threads, free::release);
                });
        }
    }

    private static Thread thread(Runnable work) {
        Thread thread = new Thread(work, "folio-quotes");
        thread.setDaemon(true);
        return thread;
    }

    private static final class Source {

        private final String name;
        private final Queue<FutureTask<?>> waiting = new ConcurrentLinkedQueue<>();
        private volatile boolean limitReached;
        private boolean prepared;

        Source(String name) {
            this.name = name;
        }

        void start(ExecutorService threads, Runnable whenDone) {
            int workers = SEVERAL_AT_ONCE.contains(name) ? Math.min(AT_ONCE, waiting.size()) : 1;
            AtomicInteger running = new AtomicInteger(workers);
            for (int i = 0; i < workers; i++) {
                threads.execute(() -> {
                    try {
                        work();
                    } finally {
                        if (running.decrementAndGet() == 0) whenDone.run();
                    }
                });
            }
        }

        private void work() {
            prepare();
            for (FutureTask<?> next; (next = waiting.poll()) != null; ) {
                if (limitReached) {
                    next.cancel(false);
                } else {
                    next.run();
                    if (hitRateLimit(next)) limitReached = true;
                }
            }
        }

        /** PP's login client is not thread-safe, so one thread renews the access token before several need it. */
        private synchronized void prepare() {
            if (!prepared && QuoteSourceCatalog.PP.equals(name)) PpAccount.renewAccessToken();
            prepared = true;
        }
    }

    private static boolean hitRateLimit(Future<?> request) {
        return switch (request.state()) {
            case FAILED -> QuoteSourceCatalog.isRateLimit(request.exceptionNow());
            case SUCCESS -> request.resultNow() instanceof QuoteFeedData data
                && data.getErrors().stream().anyMatch(QuoteSourceCatalog::isRateLimit);
            default -> false;
        };
    }
}
