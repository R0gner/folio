package dev.folio.core.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.folio.core.ops.Doc;
import dev.folio.core.ops.ReportingPeriodOps.PeriodState;
import java.util.List;
import java.util.Map;

/**
 * The user's own dashboards of one portfolio file: an ordered list of widgets, each with a width. The server knows
 * no widget types, so a widget of a newer Folio version survives a save by an older one.
 */
public final class DashboardModels {

    private DashboardModels() {}

    private static final String PERIOD_DOC = "Fixed period: 1M, 3M, YTD, 1Y, 3Y, 5Y, MAX or a PP period code "
        + "(e.g. Y2024, S2018-12-31). null = follows ";
    private static final String FILTER_DOC = "Fixed filter, written like the `filter` query parameter of the reports; "
        + "it replaces the one in the app. null = follows ";

    public record Dashboard(
        String id,
        String name,
        @Doc(PERIOD_DOC + "the app.") @Nullable String period,
        @Doc(FILTER_DOC + "the app.") @Nullable String filter,
        @Doc("In display order.") List<DashboardWidget> widgets
    ) {
        public Dashboard {
            widgets = widgets == null ? List.of() : widgets;
        }
    }

    public record DashboardWidget(
        @Doc("Unique within the dashboard.") String id,
        @Doc("Widget type of the web UI (e.g. kpi).") String type,
        @Doc("Width in columns of twelve: 3, 4, 6, 8 or 12.") int width,
        @Doc("Own title; null = the one of its type.") @Nullable String title,
        @Doc(PERIOD_DOC + "the dashboard.") @Nullable String period,
        @Doc(FILTER_DOC + "the dashboard.") @Nullable String filter,
        @Doc("Settings of the widget type, as text.") Map<String, String> options
    ) {
        public DashboardWidget {
            options = options == null ? Map.of() : options;
        }
    }

    public record DashboardInput(
        @Doc("Omitted for a new dashboard: the server assigns one.") String id,
        @Doc(value = "1 to 60 characters.", required = true) String name,
        @Doc(PERIOD_DOC + "the app.") String period,
        @Doc(FILTER_DOC + "the app.") String filter,
        @Doc("In display order.") List<DashboardWidgetInput> widgets
    ) {}

    public record DashboardWidgetInput(
        @Doc(value = "Unique within the dashboard.", required = true) String id,
        @Doc(value = "Widget type of the web UI (e.g. kpi). Not checked: unknown ones are kept.", required = true)
        String type,
        @Doc(value = "Width in columns of twelve: 3, 4, 6, 8 or 12.", required = true) int width,
        @Doc("Own title; null = the one of its type.") String title,
        @Doc(PERIOD_DOC + "the dashboard.") String period,
        @Doc(FILTER_DOC + "the dashboard.") String filter,
        @Doc("Settings of the widget type, as text.") Map<String, String> options
    ) {}

    /** What {@code dashboards/<fileId>.json} holds. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record DashboardsDocument(int schema, List<Dashboard> dashboards) {
        public DashboardsDocument {
            dashboards = dashboards == null ? List.of() : dashboards;
        }
    }

    public record DashboardsResponse(
        String fileId,
        @Doc("Send it back as `expectedVersion` when saving; `0` while nothing is stored.") String version,
        @Doc("In display order.") List<Dashboard> dashboards,
        @Doc("Every PP period code the dashboards use, with its dates as of today.") List<PeriodState> periods
    ) {}

    public record SaveDashboardsRequest(
        @Doc("Optional: the `version` the edit started from. When the dashboards changed since, nothing is saved "
            + "(409 dashboards-changed). Omitted = last write wins.")
        @Nullable String expectedVersion,
        @Doc(value = "All dashboards of the file in display order; replaces what is stored.", required = true)
        List<DashboardInput> dashboards
    ) {}
}
