package dev.folio.core.ops;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.folio.core.ConfigurationSets;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.Nullable;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.ConfigurationSet.WellKnownConfigurationSets;
import name.abuchen.portfolio.snapshot.ReportingPeriod;
import name.abuchen.portfolio.util.Interval;

/**
 * The custom reporting periods ("Berichtszeiträume") PP desktop keeps in the file's settings, one PP
 * period code per entry, so desktop and Folio offer the same list. PP shows the last 1, 2 and 3 years
 * while the file holds none and stores them together with the first change; the operations do the same.
 */
public final class ReportingPeriodOps {

    private static final String KEY = WellKnownConfigurationSets.REPORTING_PERIODS.getKey();

    private ReportingPeriodOps() {}

    private static final String CODE_DOC = "PP period code: L{years}Y{months} last years/months, D{n} last days, "
        + "T{n} last trading days, S{yyyy-mm-dd} since, F{yyyy-mm-dd}_{yyyy-mm-dd} from-to, Y{yyyy} calendar year, "
        + "X year to date, W/M/Q current week/month/quarter, P/E previous day/trading day, "
        + "A/B/C/Z previous week/month/quarter/year.";

    public record AddInput(@Doc(value = CODE_DOC, required = true) String code) {}

    public record RemoveInput(@Doc(value = "Code of the period to remove.", required = true) String code) {}

    public record SetInput(
        @Doc(value = "The whole list in display order (replaces it). " + CODE_DOC, required = true) List<String> codes
    ) {}

    /**
     * One period with its interval as of today. {@code from} is PP's interval start (exclusive: the
     * day before the first day), so passing it as {@code from} to a report reproduces PP desktop.
     */
    public record PeriodState(
        String code,
        @Doc(value = "Kind of period, from the code's first letter.", allowed = {
            "LAST_YEARS_MONTHS", "LAST_DAYS", "LAST_TRADING_DAYS", "SINCE", "FROM_TO", "YEAR", "YEAR_TO_DATE",
            "CURRENT_WEEK", "CURRENT_MONTH", "CURRENT_QUARTER", "PREVIOUS_DAY", "PREVIOUS_TRADING_DAY",
            "PREVIOUS_WEEK", "PREVIOUS_MONTH", "PREVIOUS_QUARTER", "PREVIOUS_YEAR", "PAST", "FUTURE", "UNKNOWN"})
        String type,
        PeriodParams params,
        LocalDate from,
        LocalDate to
    ) {}

    /** The parameters encoded in a period code; only the ones its type uses are present. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PeriodParams(
        Integer years, Integer months, Integer days, @Nullable LocalDate from, @Nullable LocalDate to, Integer year
    ) {
        static PeriodParams of(Map<String, Object> p) {
            return new PeriodParams((Integer) p.get("years"), (Integer) p.get("months"), (Integer) p.get("days"),
                date(p.get("from")), date(p.get("to")), (Integer) p.get("year"));
        }

        private static LocalDate date(Object value) {
            return value == null ? null : LocalDate.parse((String) value);
        }
    }

    public record ReportingPeriodsReport(String fileId, boolean stored, List<PeriodState> periods) {}

    private static final Map<Character, String> TYPES = Map.ofEntries(
        Map.entry('L', "LAST_YEARS_MONTHS"), Map.entry('D', "LAST_DAYS"), Map.entry('T', "LAST_TRADING_DAYS"),
        Map.entry('S', "SINCE"), Map.entry('F', "FROM_TO"), Map.entry('Y', "YEAR"),
        Map.entry('X', "YEAR_TO_DATE"), Map.entry('W', "CURRENT_WEEK"), Map.entry('M', "CURRENT_MONTH"),
        Map.entry('Q', "CURRENT_QUARTER"), Map.entry('P', "PREVIOUS_DAY"), Map.entry('E', "PREVIOUS_TRADING_DAY"),
        Map.entry('A', "PREVIOUS_WEEK"), Map.entry('B', "PREVIOUS_MONTH"), Map.entry('C', "PREVIOUS_QUARTER"),
        Map.entry('Z', "PREVIOUS_YEAR"), Map.entry('G', "PAST"), Map.entry('H', "FUTURE"));

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("reportingPeriod.add", "Add a custom reporting period (no-op if listed).", AddInput.class,
                "REPORTING_PERIOD_ADDED",
                (client, in, ctx) -> {
                    ReportingPeriod p = parseValid(in.code());
                    List<String> codes = codes(client);
                    if (codes.contains(p.getCode())) {
                        return OpOutcome.unchanged(p.getCode(), describe(p), "Period " + p.getCode() + " already listed");
                    }
                    codes.add(p.getCode());
                    store(client, codes);
                    return OpOutcome.changed(p.getCode(), describe(p), "Added reporting period " + p.getCode())
                        .on(p.getCode()).withValues(span(p, false));
                }),
            Operation.of("reportingPeriod.remove", "Remove a custom reporting period.", RemoveInput.class,
                "REPORTING_PERIOD_REMOVED",
                (client, in, ctx) -> {
                    ReportingPeriod p = parse(in.code());
                    List<String> codes = codes(client);
                    if (!codes.remove(p.getCode())) {
                        throw new CoreNotFoundException(ErrorCode.PERIOD_NOT_LISTED, java.util.Map.of("code", p.getCode()),
                            "No reporting period " + p.getCode() + " listed.");
                    }
                    store(client, codes);
                    return OpOutcome.changed(p.getCode(), describe(p), "Removed reporting period " + p.getCode())
                        .on(p.getCode()).withValues(span(p, true));
                }),
            Operation.of("reportingPeriods.set", "Replace the list of custom reporting periods.", SetInput.class,
                "REPORTING_PERIODS_SET",
                (client, in, ctx) -> {
                    List<String> next = new ArrayList<>();
                    for (String code : Inputs.required(in.codes(), "codes")) {
                        String c = parseValid(code).getCode();
                        if (!next.contains(c)) next.add(c);
                    }
                    if (ConfigurationSets.read(client, KEY).findAny().isPresent() && codes(client).equals(next)) {
                        return OpOutcome.unchanged("reporting-periods", next, "Reporting periods unchanged");
                    }
                    store(client, next);
                    return OpOutcome.changed("reporting-periods", next, "Set " + next.size() + " reporting periods");
                })
        );
    }

    public static ReportingPeriodsReport report(String fileId, Client client) {
        boolean stored = ConfigurationSets.read(client, KEY).findAny().isPresent();
        List<PeriodState> periods = codes(client).stream()
            .map(ReportingPeriod::tryFrom).flatMap(Optional::stream)
            .map(ReportingPeriodOps::describe).toList();
        return new ReportingPeriodsReport(fileId, stored, periods);
    }

    /** The stored codes, or PP desktop's defaults while the file holds none. */
    private static List<String> codes(Client client) {
        List<String> stored = new ArrayList<>(ConfigurationSets.read(client, KEY).map(Configuration::getData)
            .filter(c -> c != null && !c.isBlank()).toList());
        if (!stored.isEmpty()) return stored;
        List<String> defaults = new ArrayList<>();
        for (int years = 1; years <= 3; years++) defaults.add(new ReportingPeriod.LastX(years, 0).getCode());
        return defaults;
    }

    private static void store(Client client, List<String> codes) {
        ConfigurationSet set = ConfigurationSets.forUpdate(client, KEY);
        set.clear();
        // same shape PP desktop writes (ReportingPeriods#storeReportingPeriods)
        codes.forEach(code -> set.add(new Configuration("", "", code)));
    }

    private static ReportingPeriod parse(String code) {
        String c = Inputs.required(code, "code");
        if (c.charAt(0) == 'G' || c.charAt(0) == 'H') {
            throw new CoreValidationException(ErrorCode.PERIOD_INVALID, java.util.Map.of("code", String.valueOf(c)),
                "Past/future periods are only meant for dashboard widgets: " + c);
        }
        Optional<ReportingPeriod> p;
        try {
            p = ReportingPeriod.tryFrom(c);
        } catch (RuntimeException e) {
            p = Optional.empty();
        }
        return p.orElseThrow(() -> new CoreValidationException(ErrorCode.PERIOD_INVALID,
            java.util.Map.of("code", String.valueOf(c)), "Not a PP reporting period code: " + c));
    }

    /**
     * A code PP parses can still describe no usable period (L0Y0, D-1, a reversed F range, Y99999).
     * New entries must pass the same rules as the web UI's form; removing keeps accepting any listed code.
     */
    /** Generous caps for "last N" periods (#76): a longer one only yields huge, empty series. */
    static final int MAX_YEARS = 100;
    static final int MAX_DAYS = 36_500;

    private static ReportingPeriod parseValid(String code) {
        ReportingPeriod p = parse(code);
        String c = p.getCode();
        Map<String, Object> params = params(c);
        boolean valid = switch (c.charAt(0)) {
            case 'L' -> {
                int years = (int) params.get("years");
                int months = (int) params.get("months");
                yield years >= 0 && years <= MAX_YEARS && months >= 0 && months <= 11 && years + months > 0;
            }
            case 'D', 'T' -> (int) params.get("days") > 0 && (int) params.get("days") <= MAX_DAYS;
            case 'F' -> !LocalDate.parse((String) params.get("from")).isAfter(LocalDate.parse((String) params.get("to")));
            case 'Y' -> {
                int year = (int) params.get("year");
                yield year > 1900 && year <= 9999;
            }
            default -> true;
        };
        if (!valid) {
            throw new CoreValidationException(ErrorCode.PERIOD_INVALID, Map.of("code", c),
                "Not a usable reporting period: " + c
                    + " (needs years+months > 0 with years 0-" + MAX_YEARS + " and months 0-11, days 1-" + MAX_DAYS
                    + ", from on or before to, a year 1901-9999).");
        }
        return p;
    }

    /** The period's current start and end date; {@code removed} puts them on the old side. */
    private static List<FieldChange> span(ReportingPeriod p, boolean removed) {
        Interval i = p.toInterval(LocalDate.now());
        return List.of(removed ? FieldChange.of("start", i.getStart(), null) : FieldChange.of("start", null, i.getStart()),
            removed ? FieldChange.of("end", i.getEnd(), null) : FieldChange.of("end", null, i.getEnd()));
    }

    /** A usable period code with its dates as of today; anything else is a {@code period-invalid} error. */
    public static PeriodState resolve(String code) {
        return describe(parseValid(code));
    }

    private static PeriodState describe(ReportingPeriod p) {
        String code = p.getCode();
        Interval interval = p.toInterval(LocalDate.now());
        return new PeriodState(code, TYPES.getOrDefault(code.charAt(0), "UNKNOWN"), PeriodParams.of(params(code)),
            interval.getStart(), interval.getEnd());
    }

    private static Map<String, Object> params(String code) {
        String rest = code.substring(1);
        return switch (code.charAt(0)) {
            case 'L' -> {
                String[] ym = rest.split("Y", 2);
                yield Map.of("years", Integer.parseInt(ym[0]), "months", Integer.parseInt(ym[1]));
            }
            case 'D', 'T' -> Map.of("days", Integer.parseInt(rest));
            case 'S' -> Map.of("from", rest);
            case 'F' -> {
                String[] ft = rest.split("_", 2);
                yield Map.of("from", ft[0], "to", ft[1]);
            }
            case 'Y' -> Map.of("year", Integer.parseInt(rest));
            default -> Map.of();
        };
    }
}
