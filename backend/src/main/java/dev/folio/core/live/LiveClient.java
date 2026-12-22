package dev.folio.core.live;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Function;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;

/**
 * A copy of a portfolio that carries the live quotes, so the loaded file stays as it is. It is never saved and never
 * handed out: reports only look at it through {@link #read}.
 */
public final class LiveClient {

    /** @param closes closing prices the file lacks */
    public record Update(String securityUuid, LatestSecurityPrice quote, List<SecurityPrice> closes) {}

    private final Client client;
    private final Map<String, Security> securities = new HashMap<>();
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();
    private volatile long slowestReadMs;

    /** @param copy loaded for this purpose; the caller must not keep it */
    public LiveClient(Client copy) {
        this.client = copy;
        copy.getSecurities().forEach(s -> securities.put(s.getUUID(), s));
    }

    /** Whether any value changed. */
    public boolean apply(List<Update> updates) {
        lock.writeLock().lock();
        try {
            boolean changed = false;
            for (Update update : updates) {
                Security security = securities.get(update.securityUuid());
                if (security == null) continue;
                changed |= security.addAllPrices(update.closes());
                LatestSecurityPrice before = security.getLatest();
                // The volume moves with every trade, but no report shows it.
                if (before == null || before.getValue() != update.quote().getValue()
                    || !before.getDate().equals(update.quote().getDate())) changed |= security.setLatest(update.quote());
            }
            if (changed) slowestReadMs = 0;
            return changed;
        } finally {
            lock.writeLock().unlock();
        }
    }

    /** {@code report} must return finished values, nothing that refers to the client. */
    public <T> T read(Function<Client, T> report) {
        lock.readLock().lock();
        try {
            long start = System.nanoTime();
            T result = report.apply(client);
            slowestReadMs = Math.max(slowestReadMs, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
            return result;
        } finally {
            lock.readLock().unlock();
        }
    }

    /** How long the slowest report took since the quotes last changed. */
    public long slowestReadMs() {
        return slowestReadMs;
    }
}
