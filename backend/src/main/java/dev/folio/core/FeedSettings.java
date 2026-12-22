package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ops.Doc;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.impl.AMFIIndiaQuoteFeed;
import name.abuchen.portfolio.online.impl.CoinGeckoQuoteFeed;
import name.abuchen.portfolio.online.impl.GenericJSONQuoteFeed;
import name.abuchen.portfolio.online.impl.HTMLTableQuoteFeed;
import name.abuchen.portfolio.online.impl.MFAPIQuoteFeed;
import name.abuchen.portfolio.online.impl.PortfolioReportQuoteFeed;
import name.abuchen.portfolio.online.impl.QuandlQuoteFeed;
import name.abuchen.portfolio.online.impl.SiftingQuoteFeed;

/**
 * What a quote feed needs besides ticker and URL. PP keeps it in the security's feed properties; the names are PP's
 * own, so PP desktop reads and edits what Folio saves. PP lists them only in its quote provider pages (UI bundle).
 */
public final class FeedSettings {

    private FeedSettings() {}

    public enum Use { HISTORICAL, LATEST, BOTH }

    public record FeedSetting(
        @Doc("PP's name of the feed property, the key in `feedProperties`.") String name,
        @Doc("Whether the feed reads it for the closing prices (as `feed`), for the latest quote (as `latestFeed`) or for both.") Use use,
        @Doc("The feed returns nothing without it.") boolean required,
        @Doc("The only values the feed knows; empty = free text.") List<String> options) {}

    private static final Map<String, List<FeedSetting>> BY_FEED = Map.of(
        GenericJSONQuoteFeed.ID, List.of(
            historical(GenericJSONQuoteFeed.DATE_PROPERTY_NAME_HISTORIC, true),
            historical(GenericJSONQuoteFeed.CLOSE_PROPERTY_NAME_HISTORIC, true),
            historical(GenericJSONQuoteFeed.DATE_FORMAT_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.DATE_TIMEZONE_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.DATE_LOCALE_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.FACTOR_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.HIGH_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.LOW_PROPERTY_NAME_HISTORIC, false),
            historical(GenericJSONQuoteFeed.VOLUME_PROPERTY_NAME_HISTORIC, false),
            latest(GenericJSONQuoteFeed.DATE_PROPERTY_NAME_LATEST, true),
            latest(GenericJSONQuoteFeed.CLOSE_PROPERTY_NAME_LATEST, true),
            latest(GenericJSONQuoteFeed.DATE_FORMAT_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.DATE_TIMEZONE_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.DATE_LOCALE_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.FACTOR_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.HIGH_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.LOW_PROPERTY_NAME_LATEST, false),
            latest(GenericJSONQuoteFeed.VOLUME_PROPERTY_NAME_LATEST, false)),
        CoinGeckoQuoteFeed.ID, List.of(new FeedSetting(CoinGeckoQuoteFeed.COINGECKO_COIN_ID, Use.BOTH, false, List.of())),
        QuandlQuoteFeed.ID, List.of(
            new FeedSetting(QuandlQuoteFeed.QUANDL_CODE_PROPERTY_NAME, Use.BOTH, true, List.of()),
            new FeedSetting(QuandlQuoteFeed.QUANDL_CLOSE_COLUMN_NAME_PROPERTY_NAME, Use.BOTH, false, List.of())),
        MFAPIQuoteFeed.ID, List.of(new FeedSetting(MFAPIQuoteFeed.SCHEME_CODE, Use.BOTH, true, List.of())),
        // PP takes stocks when it is not set.
        SiftingQuoteFeed.ID, List.of(new FeedSetting(SiftingQuoteFeed.SIFTING_ASSET_CLASS, Use.BOTH, false,
            Arrays.stream(SiftingQuoteFeed.AssetClass.values()).map(SiftingQuoteFeed.AssetClass::getPathSegment).toList())));

    /** The latest quote may be asked for by another ticker than the closing prices. */
    private static final FeedSetting LATEST_TICKER = latest(QuoteFeed.TICKER_SYMBOL_LATEST, false);

    private static final Set<String> WITHOUT_TICKER = Set.of(QuoteFeed.MANUAL, GenericJSONQuoteFeed.ID, HTMLTableQuoteFeed.ID,
        QuandlQuoteFeed.ID, MFAPIQuoteFeed.ID, AMFIIndiaQuoteFeed.ID, PortfolioReportQuoteFeed.ID);

    private static final Map<String, FeedSetting> ALL = all();

    private static FeedSetting historical(String name, boolean required) {
        return new FeedSetting(name, Use.HISTORICAL, required, List.of());
    }

    private static FeedSetting latest(String name, boolean required) {
        return new FeedSetting(name, Use.LATEST, required, List.of());
    }

    private static Map<String, FeedSetting> all() {
        Map<String, FeedSetting> all = new LinkedHashMap<>();
        Stream.concat(BY_FEED.values().stream().flatMap(List::stream), Stream.of(LATEST_TICKER))
            .sorted(java.util.Comparator.comparing(FeedSetting::name)).forEach(s -> all.put(s.name(), s));
        return all;
    }

    public static List<FeedSetting> of(String feedId) {
        List<FeedSetting> settings = new ArrayList<>(BY_FEED.getOrDefault(feedId, List.of()));
        if (!WITHOUT_TICKER.contains(feedId)) settings.add(LATEST_TICKER);
        return List.copyOf(settings);
    }

    /** The settings {@code security} has, by PP's property name. */
    public static Map<String, String> read(Security security) {
        Map<String, String> values = new LinkedHashMap<>();
        for (String name : ALL.keySet()) {
            security.getPropertyValue(SecurityProperty.Type.FEED, name).filter(v -> trimToNull(v) != null)
                .ifPresent(v -> values.put(name, v));
        }
        return values;
    }

    /** Sets the named settings; an empty value removes one, the others stay. */
    public static void write(Security security, Map<String, String> values) {
        values.forEach((name, raw) -> {
            FeedSetting setting = ALL.get(name);
            if (setting == null) {
                throw new CoreValidationException("Unknown feed property '" + name + "'. Known: " + String.join(", ", ALL.keySet()) + ".");
            }
            String value = trimToNull(raw);
            if (value != null && !setting.options().isEmpty() && !setting.options().contains(value)) {
                throw new CoreValidationException("'" + name + "' must be one of " + String.join(", ", setting.options()) + ".");
            }
            security.setPropertyValue(SecurityProperty.Type.FEED, name, value);
        });
    }
}
