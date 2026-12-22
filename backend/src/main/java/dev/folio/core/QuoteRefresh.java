package dev.folio.core;

import dev.folio.core.model.CoreModels.QuoteFailure;
import dev.folio.core.model.CoreModels.QuoteRefreshCoreResult;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;

/**
 * Refreshes the quotes of the active securities of a file (see {@link QuoteDownload}). {@link #plan} and
 * {@link #store} read and write the model and need the file's lock, {@link #send} takes as long as the slowest feed
 * and needs none.
 */
public final class QuoteRefresh implements Download {

    private final Set<String> covered;
    private final List<String> asked;
    private final QuoteDownload.Batch batch;

    private QuoteRefresh(Set<String> covered, List<String> asked, QuoteDownload.Batch batch) {
        this.covered = covered;
        this.asked = asked;
        this.batch = batch;
    }

    /**
     * A feed that cannot work yet ({@code feedReady} false, i.e. credentials missing) is not sent to the provider;
     * those of its securities whose prices count ({@link QuoteStatus#used}) are the {@code missingCredentials}.
     */
    public static QuoteRefresh plan(Client client, Predicate<Security> which, Predicate<String> feedReady) {
        List<Security> chosen = client.getSecurities().stream().filter(which).toList();
        List<Security> active = chosen.stream().filter(s -> !s.isRetired()).toList();
        Set<String> needsLogin = feedReady.test(QuoteSourceCatalog.PP) ? Set.of()
            : QuoteSourceCatalog.usage(client).getOrDefault(QuoteSourceCatalog.PP, Set.of());
        return new QuoteRefresh(chosen.stream().map(Security::getUUID).collect(Collectors.toUnmodifiableSet()),
            active.stream().map(Security::getUUID).toList(),
            QuoteDownload.plan(active, (security, feedId) -> QuoteSourceCatalog.PP.equals(feedId)
                ? !needsLogin.contains(security.getUUID()) : feedReady.test(feedId)));
    }

    @Override
    public void send() {
        batch.send();
    }

    /** The securities this refresh was about, also the ones it did not ask a feed for. */
    public Set<String> covered() {
        return covered;
    }

    /**
     * Stores the answers in the file as it is now. A security that was deleted, retired or edited during the download
     * (see {@link QuoteDownload#store}) keeps what it has; its answers and errors are dropped.
     */
    public QuoteRefreshCoreResult store(Client client) {
        Map<String, Security> live = client.getSecurities().stream()
            .collect(Collectors.toMap(Security::getUUID, Function.identity(), (a, b) -> a));
        int updated = 0;
        int failed = 0;
        int skipped = covered.size() - asked.size();
        int missingCredentials = 0;
        Set<Security> used = QuoteStatus.used(client, LocalDate.now());
        List<String> errors = new ArrayList<>();
        List<QuoteFailure> failures = new ArrayList<>();
        List<String> replacedSeries = new ArrayList<>();
        for (int i = 0; i < asked.size(); i++) {
            Security security = live.get(asked.get(i));
            if (security == null) continue;
            Optional<QuoteDownload.Result> stored = security.isRetired() ? Optional.empty()
                : batch.downloads().get(i).store(security);
            if (stored.isEmpty()) {
                skipped++;
                continue;
            }
            QuoteDownload.Result result = stored.get();
            if (!result.asked()) skipped++;
            if (result.missingCredentials() && used.contains(security)) missingCredentials++;
            if (result.changed()) updated++;
            if (result.seriesReplaced()) replacedSeries.add(security.getName());
            if (!result.failures().isEmpty()) failed++;
            for (QuoteDownload.Failure f : result.failures()) {
                errors.add(security.getName() + ": " + f.message());
                failures.add(new QuoteFailure(security.getUUID(), security.getName(), f.feedId(), f.message()));
            }
        }
        return new QuoteRefreshCoreResult(updated, failed, skipped, errors, failures, missingCredentials, replacedSeries);
    }
}
