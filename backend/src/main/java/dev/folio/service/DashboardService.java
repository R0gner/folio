package dev.folio.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.DashboardModels.Dashboard;
import dev.folio.core.model.DashboardModels.DashboardInput;
import dev.folio.core.model.DashboardModels.DashboardWidget;
import dev.folio.core.model.DashboardModels.DashboardWidgetInput;
import dev.folio.core.model.DashboardModels.DashboardsDocument;
import dev.folio.core.model.DashboardModels.DashboardsResponse;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.ReportingPeriodOps;
import dev.folio.core.ops.ReportingPeriodOps.PeriodState;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Reads and saves the user's dashboards of a portfolio file, kept beside it (ADR 0007). Checks shape and size only:
 * which widget types and options exist is up to the web UI.
 */
public final class DashboardService {

    static final int MAX_DASHBOARDS = 30;
    static final int MAX_WIDGETS = 60;
    static final int MAX_NAME = 60;
    static final int MAX_OPTIONS = 12;
    static final int MAX_VALUE = 2_000;

    private static final int SCHEMA = 1;
    private static final Set<Integer> WIDTHS = Set.of(3, 4, 6, 8, 12);
    /** The web UI's own periods. Checked before PP codes, where MAX would mean the current month. */
    private static final Set<String> PRESETS = Set.of("1M", "3M", "YTD", "1Y", "3Y", "5Y", "MAX");
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,63}");

    private static final ObjectMapper MAPPER =
        new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    private static final SettingsStore.Codec<DashboardsDocument> CODEC = new SettingsStore.Codec<>() {
        @Override
        public DashboardsDocument decode(byte[] bytes) {
            DashboardsDocument doc;
            try {
                doc = MAPPER.readValue(bytes, DashboardsDocument.class);
            } catch (IOException e) {
                throw unreadable(e.getMessage());
            }
            if (doc == null || doc.schema() != SCHEMA) throw unreadable("unknown schema");
            return doc;
        }

        @Override
        public byte[] encode(DashboardsDocument value) throws IOException {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
        }

        @Override
        public DashboardsDocument empty() {
            return new DashboardsDocument(SCHEMA, List.of());
        }
    };

    private final PortfolioRegistry registry;

    public DashboardService(PortfolioRegistry registry) {
        this.registry = registry;
    }

    public DashboardsResponse get(String fileId) throws IOException {
        registry.require(fileId);
        return response(fileId, store(registry.dataDir(), fileId).read());
    }

    /** Replaces all dashboards of a file; {@code expectedVersion} as in {@link SettingsStore#update}. */
    public DashboardsResponse save(String fileId, @Nullable List<DashboardInput> dashboards,
                                   @Nullable String expectedVersion) throws IOException {
        DashboardsDocument next = new DashboardsDocument(SCHEMA, validated(dashboards));
        ManagedPortfolio managed = registry.require(fileId);
        // Held so that a file being deleted does not get its dashboards back.
        managed.lock().readLock().lock();
        try {
            if (managed.isDeleted()) registry.require(fileId);
            return response(fileId, store(registry.dataDir(), fileId).update(expectedVersion, old -> next));
        } finally {
            managed.lock().readLock().unlock();
        }
    }

    static SettingsStore<DashboardsDocument> store(Path dataDir, String fileId) {
        return SettingsStore.of(FileSidecars.dashboardsFile(dataDir, fileId), "dashboards", CODEC, false,
            ErrorCode.DASHBOARDS_CHANGED);
    }

    private static DashboardsResponse response(String fileId, SettingsStore.Versioned<DashboardsDocument> stored) {
        List<Dashboard> dashboards = stored.value().dashboards();
        Map<String, PeriodState> periods = new LinkedHashMap<>();
        dashboards.stream()
            .flatMap(d -> Stream.concat(Stream.ofNullable(d.period()), d.widgets().stream().map(DashboardWidget::period)))
            .filter(Objects::nonNull)
            .filter(code -> !PRESETS.contains(code))
            .forEach(code -> {
                try {
                    periods.computeIfAbsent(code, ReportingPeriodOps::resolve);
                } catch (CoreValidationException e) {
                    // edited by hand: the widget says so, the other dashboards still work
                }
            });
        return new DashboardsResponse(fileId, stored.revision(), dashboards, List.copyOf(periods.values()));
    }

    private static List<Dashboard> validated(@Nullable List<DashboardInput> dashboards) {
        if (dashboards == null) throw new ValidationException("'dashboards' is required.");
        if (dashboards.size() > MAX_DASHBOARDS) {
            throw new ValidationException(ErrorCode.DASHBOARDS_LIMIT, Map.of("max", MAX_DASHBOARDS),
                "A file can have at most " + MAX_DASHBOARDS + " dashboards.");
        }
        List<Dashboard> result = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (DashboardInput d : dashboards) {
            if (d == null) throw new ValidationException("A dashboard must be an object.");
            String id = d.id() == null ? UUID.randomUUID().toString() : key(d.id(), "Dashboard id");
            if (!ids.add(id)) throw new ValidationException("Duplicate dashboard id: " + id);
            String name = blankToNull(d.name());
            if (name == null || name.length() > MAX_NAME) {
                throw new ValidationException(ErrorCode.DASHBOARD_NAME_INVALID, Map.of("max", MAX_NAME),
                    "A dashboard name needs 1 to " + MAX_NAME + " characters.");
            }
            List<DashboardWidgetInput> widgets = d.widgets() == null ? List.of() : d.widgets();
            if (widgets.size() > MAX_WIDGETS) {
                throw new ValidationException(ErrorCode.DASHBOARD_WIDGETS_LIMIT, Map.of("max", MAX_WIDGETS),
                    "A dashboard can have at most " + MAX_WIDGETS + " widgets.");
            }
            result.add(new Dashboard(id, name, period(d.period()), text(d.filter(), "filter"), widgets(widgets)));
        }
        return result;
    }

    private static List<DashboardWidget> widgets(List<DashboardWidgetInput> widgets) {
        List<DashboardWidget> result = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (DashboardWidgetInput w : widgets) {
            if (w == null) throw new ValidationException("A widget must be an object.");
            String id = key(w.id(), "Widget id");
            if (!ids.add(id)) throw new ValidationException("Duplicate widget id: " + id);
            if (!WIDTHS.contains(w.width())) {
                throw new ValidationException("Widget width must be 3, 4, 6, 8 or 12, not " + w.width() + ".");
            }
            String title = blankToNull(w.title());
            if (title != null && title.length() > MAX_NAME) {
                throw new ValidationException("A widget title can have at most " + MAX_NAME + " characters.");
            }
            Map<String, String> given = w.options() == null ? Map.of() : w.options();
            if (given.size() > MAX_OPTIONS) {
                throw new ValidationException("A widget can have at most " + MAX_OPTIONS + " options.");
            }
            // sorted, so that the same content is the same version
            Map<String, String> options = new TreeMap<>();
            given.forEach((k, v) -> {
                if (v == null) throw new ValidationException("Option '" + k + "' has no value.");
                if (v.length() > MAX_VALUE) throw tooLong("Option '" + k + "'");
                options.put(key(k, "Option name"), v);
            });
            result.add(new DashboardWidget(id, key(w.type(), "Widget type"), w.width(), title, period(w.period()),
                text(w.filter(), "filter"), options));
        }
        return result;
    }

    private static @Nullable String period(@Nullable String raw) {
        String code = blankToNull(raw);
        if (code == null || PRESETS.contains(code)) return code;
        try {
            return ReportingPeriodOps.resolve(code).code();
        } catch (CoreValidationException e) {
            throw new ValidationException(ErrorCode.PERIOD_INVALID, Map.of("code", code), e.getMessage());
        }
    }

    private static @Nullable String text(@Nullable String raw, String field) {
        String value = blankToNull(raw);
        if (value != null && value.length() > MAX_VALUE) throw tooLong("'" + field + "'");
        return value;
    }

    private static String key(@Nullable String value, String what) {
        if (value == null || !KEY.matcher(value).matches()) {
            throw new ValidationException(what + " needs 1 to 64 letters, digits, '-' or '_': " + value);
        }
        return value;
    }

    private static @Nullable String blankToNull(@Nullable String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private static ValidationException tooLong(String what) {
        return new ValidationException(what + " can have at most " + MAX_VALUE + " characters.");
    }

    /** Never treated as empty: the next save would then replace what the user still has on disk. */
    private static ServiceUnavailableException unreadable(String reason) {
        return new ServiceUnavailableException(ErrorCode.DASHBOARDS_UNREADABLE, Map.of(),
            "The stored dashboards cannot be read (" + reason + "). Repair or remove the file in the dashboards folder.");
    }
}
