package dev.folio.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.QuoteDownload;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.live.GapReason;
import dev.folio.core.live.LiveQuoteSource;
import dev.folio.core.live.YahooCheck;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.LiveModels.LiveGap;
import dev.folio.core.model.LiveModels.YahooAnswer;
import dev.folio.core.model.LiveModels.YahooCandidate;
import dev.folio.core.model.LiveModels.YahooOffer;
import dev.folio.core.model.LiveModels.YahooRefusal;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;

/**
 * The offer to take the latest quote of held securities from Yahoo Finance when their own source has closing prices
 * only. Folio never does so by itself: accepting tells Yahoo which securities are held, and the choice is stored where
 * PP keeps it ({@code Security.latestFeed}). The source of the closing prices stays.
 */
public final class YahooOfferService {

    /** What {@code live-quotes/files/<fileId>.json} holds. */
    private record Document(boolean answered) {}

    private static final Set<String> OFFERED_FOR = Set.of(GapReason.END_OF_DAY_ONLY.id(), GapReason.NEEDS_PLAN.id());
    /** Reasons that say nothing about the security: asking again later can work. */
    private static final Set<String> PASSING = Set.of(GapReason.RATE_LIMITED.id(), GapReason.ERROR.id());

    private static final ObjectMapper MAPPER =
        new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    private static final SettingsStore.Codec<Document> CODEC = new SettingsStore.Codec<>() {
        @Override
        public Document decode(byte[] bytes) {
            try {
                return MAPPER.readValue(bytes, Document.class);
            } catch (IOException e) {
                // The file only exists once the question was answered; it is never asked twice.
                return new Document(true);
            }
        }

        @Override
        public byte[] encode(Document value) throws IOException {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
        }

        @Override
        public Document empty() {
            return new Document(false);
        }
    };

    private final PortfolioRegistry registry;
    private final LivePortfolios portfolios;
    private final LiveQuoteSource source;
    private final MutationExecutor executor;

    public YahooOfferService(PortfolioRegistry registry, LivePortfolios portfolios, LiveQuoteSource source,
                             MutationExecutor executor) {
        this.registry = registry;
        this.portfolios = portfolios;
        this.source = source;
        this.executor = executor;
    }

    /** Without securities while live quotes are off. */
    public YahooOffer offer(String fileId) throws IOException {
        Map<String, LiveGap> gaps = portfolios.refresh(fileId, List.of(), null).gaps();
        List<YahooCandidate> candidates = registry.readLocked(fileId, managed -> managed.client().getSecurities().stream()
            .filter(s -> gaps.containsKey(s.getUUID()) && OFFERED_FOR.contains(gaps.get(s.getUUID()).reason()))
            .filter(s -> hasTicker(s) && !YahooFinanceQuoteFeed.ID.equals(QuoteDownload.latestFeed(s)))
            .map(s -> new YahooCandidate(s.getUUID(), s.getName(), QuoteDownload.latestTicker(s),
                QuoteDownload.latestFeed(s), QuoteSourceCatalog.feedName(QuoteDownload.latestFeed(s)), gaps.get(s.getUUID()).reason()))
            .toList());
        return new YahooOffer(fileId, store(registry.dataDir(), fileId).read().value().answered(), candidates);
    }

    /** Switches those of {@code securityUuids} that are offered and that Yahoo knows; an empty list declines the offer. */
    public YahooAnswer answer(String fileId, Collection<String> securityUuids) throws IOException {
        List<YahooCandidate> chosen = securityUuids.isEmpty() ? List.of()
            : offer(fileId).securities().stream().filter(c -> securityUuids.contains(c.securityUuid())).toList();
        Set<String> uuids = chosen.stream().map(YahooCandidate::securityUuid).collect(Collectors.toSet());
        Map<String, Security> copies = registry.readLocked(fileId, managed -> managed.client().getSecurities().stream()
            .filter(s -> uuids.contains(s.getUUID())).collect(Collectors.toMap(Security::getUUID, Security::deepCopy)));
        Map<String, String> refusals = YahooCheck.refusals(source, copies);

        List<String> switched = chosen.stream().map(YahooCandidate::securityUuid).filter(u -> !refusals.containsKey(u)).toList();
        if (!switched.isEmpty()) {
            executor.applyChangeset(fileId,
                new ChangesetRequest(false, null, switched.stream().map(YahooOfferService::toYahoo).toList()), null, "api");
        }
        // Yahoo was not reachable: that is no answer to the question yet.
        boolean failed = switched.isEmpty() && refusals.values().stream().anyMatch(PASSING::contains);
        if (!failed) remember(fileId);
        return new YahooAnswer(fileId, switched, chosen.stream().filter(c -> refusals.containsKey(c.securityUuid()))
            .map(c -> new YahooRefusal(c.securityUuid(), c.name(), c.ticker(), refusals.get(c.securityUuid()))).toList());
    }

    private static ChangeRequest toYahoo(String uuid) {
        JsonNode input = MAPPER.valueToTree(Map.of("uuid", uuid, "latestFeed", YahooFinanceQuoteFeed.ID, "latestFeedUrl", ""));
        return new ChangeRequest("instrument.update", null, input);
    }

    private static boolean hasTicker(Security security) {
        String ticker = QuoteDownload.latestTicker(security);
        return ticker != null && !ticker.isBlank();
    }

    private void remember(String fileId) throws IOException {
        ManagedPortfolio managed = registry.require(fileId);
        // Held so that a file being deleted does not get its answer back.
        managed.lock().readLock().lock();
        try {
            if (managed.isDeleted()) registry.require(fileId);
            store(registry.dataDir(), fileId).update(null, old -> new Document(true));
        } finally {
            managed.lock().readLock().unlock();
        }
    }

    static SettingsStore<Document> store(Path dataDir, String fileId) {
        return SettingsStore.of(FileSidecars.yahooOfferFile(dataDir, fileId), "live quote offer", CODEC);
    }
}
