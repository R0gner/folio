package dev.folio.api;

import static dev.folio.api.QueryParams.CURRENCY;
import static dev.folio.api.QueryParams.FILTER;

import dev.folio.api.openapi.ApiParam;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.core.model.LiveModels.LiveReport;
import dev.folio.service.LiveService;

/** Live quotes. Only these requests make Folio load any; nothing is loaded while nobody asks. */
public class LiveRoutes {

    private final LiveService live;

    public LiveRoutes(LiveService live) {
        this.live = live;
    }

    public void register(ApiRouter api) {
        api.get("/api/v1/files/{id}/live", LiveReport.class, ctx -> live.report(ctx.pathParam("id"),
            ctx.queryParam("filter"), QueryParams.optionalCurrency(ctx.queryParam("currency")),
            QueryParams.uuids(ctx.queryParam("securities")), QueryParams.optionalText(ctx.queryParam("focus")))
        ).query(FILTER, CURRENCY,
            ApiParam.string("securities", "Comma-separated security UUIDs to load quotes for besides the held ones"),
            ApiParam.string("focus", "UUID of one security whose quote is loaded every minute instead of every five"));
    }
}
