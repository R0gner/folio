package dev.folio.service;

import dev.folio.core.model.Nullable;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.QuoteSourceCatalog.Kind;
import dev.folio.core.QuoteSourceCatalog.Source;
import dev.folio.core.model.CoreModels.QuoteFailure;
import dev.folio.core.ops.Doc;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Folio's persistent notices: problems that stay visible until they are fixed.
 *
 * <p>Notices are never stored or dismissed. They are derived from the current state on every
 * request, so a notice disappears as soon as its cause is gone (key added, login renewed, next
 * quote refresh succeeds). A new kind of problem is one more producer in {@link #list()}.
 */
public class NoticeService {

    /**
     * @param kind     stable type the UI translates ({@code quote-source-missing}, ...)
     * @param count    affected items (e.g. securities), or failed searches in a row for {@code search-source-failed}
     * @param sourceId quote source the notice is about, if any
     * @param action   where it is fixed ({@code quote-sources})
     * @param message  English one-liner for agents (MCP) and logs
     */
    public record Notice(
        String id,
        @Doc(allowed = {"quote-source-missing", "quote-source-expired", "quote-key-rejected", "quote-refresh-failed",
            "quote-feed-discontinued", "search-source-failed", "file-unreadable", "file-locked"}) String kind,
        @Doc(allowed = {"warning", "error"}) String severity,
        int count,
        @Nullable String sourceId,
        @Nullable String sourceName,
        @Nullable String detail,
        @Doc(allowed = "quote-sources") @Nullable String action,
        String message,
        List<NoticeItem> items
    ) {}

    /** One affected item (security) with its own error text, for the notice's detail view. */
    public record NoticeItem(String name, @Nullable String detail, @Nullable String fileId, @Nullable String securityUuid) {}

    private record FileFailure(String fileId, QuoteFailure failure) {}

    private static final int MAX_ITEMS = 50;

    /**
     * @param notices  warnings: derived from state, gone once fixed
     * @param errorLog errors: unexpected backend failures, open until marked done
     */
    public record NoticeList(List<Notice> notices, List<ErrorLogService.ErrorEntry> errorLog, int warnings, int errors) {}

    private final QuoteSourceService quoteSources;
    private final ErrorLogService errorLogService;
    private final PortfolioRegistry registry;
    private volatile SecuritySearchService search;

    /** Adds the search sources whose stored key does not work. */
    public void setSearch(SecuritySearchService search) {
        this.search = search;
    }

    public NoticeService(QuoteSourceService quoteSources) {
        this(quoteSources, null, null);
    }

    public NoticeService(QuoteSourceService quoteSources, ErrorLogService errorLog, PortfolioRegistry registry) {
        this.quoteSources = quoteSources;
        this.errorLogService = errorLog;
        this.registry = registry;
    }

    public NoticeList list() {
        List<Notice> notices = new ArrayList<>();
        Map<String, List<QuoteSourceService.UsedBy>> usedBy = quoteSources.usage();
        Map<String, Integer> usage = new LinkedHashMap<>();
        usedBy.forEach((id, list) -> usage.put(id, list.size()));

        for (Source s : QuoteSourceCatalog.sources()) {
            int count = usage.getOrDefault(s.id(), 0);
            if (count == 0 || quoteSources.isReady(s)) continue;
            boolean expired = s.kind() == Kind.ACCOUNT && quoteSources.ppLoginExpired();
            String what = s.kind() == Kind.ACCOUNT ? "a login" : "an API key";
            notices.add(new Notice(
                (expired ? "quote-source-expired:" : "quote-source-missing:") + s.id(),
                expired ? "quote-source-expired" : "quote-source-missing",
                "warning",
                count, s.id(), s.name(), s.kind().name().toLowerCase(Locale.ROOT), "quote-sources",
                expired
                    ? s.name() + " login expired: " + securities(count) + verb(count, " gets", " get")
                        + " no prices. Sign in again under Quote sources."
                    : securities(count) + verb(count, " uses ", " use ") + s.name() + " without " + what
                        + ". Add it under Quote sources or import the Portfolio Performance preferences.",
                usedBy.get(s.id()).stream().limit(MAX_ITEMS)
                    .map(u -> new NoticeItem(u.securityName(), null, u.fileId(), u.securityUuid())).toList()));
        }

        // A stored key the provider rejected in its last check.
        quoteSources.failedKeyChecks().forEach((id, check) -> {
            int count = usage.getOrDefault(id, 0);
            if (count == 0) return;
            Source s = QuoteSourceCatalog.byId(id).orElse(null);
            if (s == null || !quoteSources.isReady(s)) return;
            notices.add(new Notice("quote-key-rejected:" + id, "quote-key-rejected", "warning", count, id, s.name(),
                check.error(), "quote-sources",
                s.name() + " rejected the API key (" + check.error() + "): " + securities(count) + verb(count, " gets", " get") + " no prices.",
                List.of()));
        });

        // Last refresh failures per feed, except feeds already reported as missing credentials.
        Set<String> reported = notices.stream().map(Notice::sourceId).collect(Collectors.toSet());
        // Only securities still on the feed that failed: switched to manual/another feed or retired
        // ones drop out right away, without waiting for the next refresh.
        Map<String, List<FileFailure>> byFeed = new LinkedHashMap<>();
        quoteSources.lastRefreshFailures().forEach((fileId, list) -> {
            Map<String, String> feeds = quoteSources.activeFeeds(fileId);
            list.stream().filter(f -> f.feedId().equals(feeds.get(f.securityUuid())))
                .forEach(f -> byFeed.computeIfAbsent(f.feedId(), k -> new ArrayList<>()).add(new FileFailure(fileId, f)));
        });
        byFeed.forEach((feedId, fileFailures) -> {
            List<QuoteFailure> failures = fileFailures.stream().map(FileFailure::failure).toList();
            Optional<Source> source = QuoteSourceCatalog.forFeed(feedId);
            if (source.isPresent() && reported.contains(source.get().id())) return;
            Map<String, FileFailure> bySecurity = new LinkedHashMap<>();
            fileFailures.forEach(f -> bySecurity.putIfAbsent(f.fileId() + "/" + f.failure().securityUuid(), f));
            int count = bySecurity.size();
            List<NoticeItem> items = bySecurity.values().stream().limit(MAX_ITEMS)
                .map(f -> new NoticeItem(f.failure().securityName(), f.failure().message(), f.fileId(),
                    f.failure().securityUuid())).toList();
            String name = source.map(Source::name).orElse(QuoteSourceCatalog.feedName(feedId));
            String sample = failures.get(0).message();
            if (QuoteSourceCatalog.DISCONTINUED_PORTFOLIO_REPORT.equals(feedId)) {
                notices.add(new Notice("quote-feed-discontinued:" + feedId, "quote-feed-discontinued", "warning", count,
                    feedId, name, sample, null,
                    securities(count) + verb(count, " still uses", " still use") + " the discontinued Portfolio Report feed; switch them to the "
                        + "Portfolio Performance quote service (feed PP) or another feed.", items));
                return;
            }
            notices.add(new Notice("quote-refresh-failed:" + feedId, "quote-refresh-failed", "warning", count,
                feedId, name, sample, source.isPresent() ? "quote-sources" : null,
                "Last quote refresh: " + securities(count) + " from " + name + " failed (" + sample + ").", items));
        });

        // Only sources with a stored key; one whose key is already reported above needs no second notice.
        List<SecuritySearchService.FailingSource> failing = search == null ? List.of() : search.failingSources();
        Set<String> known = notices.stream().map(Notice::sourceId).collect(Collectors.toSet());
        for (SecuritySearchService.FailingSource f : failing) {
            if (known.contains(f.id())) continue;
            notices.add(new Notice("search-source-failed:" + f.id(), "search-source-failed", "warning", f.failures(), f.id(),
                f.name(), f.error(), "quote-sources", "The security search got no answer from " + f.name() + " "
                    + f.failures() + " times in a row (" + f.error() + "). Check its API key under Quote sources.", List.of()));
        }

        notices.sort(Comparator.comparing((Notice n) -> -n.count()));
        // A file that no longer loads after an external edit: Folio serves its last loaded state (#224).
        if (registry != null) {
            List<Notice> unreadable = new ArrayList<>();
            for (ManagedPortfolio file : registry.unreadableFiles()) {
                String error = file.unreadableError();
                if (error == null) continue;
                String name = file.path().getFileName().toString();
                unreadable.add(new Notice("file-unreadable:" + file.fileId(), "file-unreadable", "warning", 1, null,
                    name, error, null, "Portfolio file '" + name + "' cannot be read (" + error + "). Folio shows the "
                        + "last loaded state; repair the file or restore a backup.",
                    List.of(new NoticeItem(name, error, file.fileId(), null))));
            }
            for (PortfolioRegistry.LockedFile file : registry.lockedFiles()) {
                unreadable.add(new Notice("file-locked:" + file.id(), "file-locked", "warning", 1, null, file.name(), null,
                    null, "Portfolio file '" + file.name() + "' is locked: it gets no new prices and cannot be read or "
                        + "changed until the user enters its password in the web UI.",
                    List.of(new NoticeItem(file.name(), null, file.id(), null))));
            }
            notices.addAll(0, unreadable);
        }
        List<ErrorLogService.ErrorEntry> errors = errorLogService == null ? List.of() : errorLogService.open();
        return new NoticeList(notices, errors, notices.size(), errors.size());
    }

    /** Marks one error ({@code id}) or all ({@code null}) as done. */
    public NoticeList resolveError(String id) {
        if (errorLogService != null) errorLogService.resolve(id);
        return list();
    }

    private static String securities(int count) {
        return count == 1 ? "1 security" : count + " securities";
    }

    private static String verb(int count, String singular, String plural) {
        return count == 1 ? singular : plural;
    }
}
