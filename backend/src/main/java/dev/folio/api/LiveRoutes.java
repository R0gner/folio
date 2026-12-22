package dev.folio.api;

import static dev.folio.api.QueryParams.CURRENCY;
import static dev.folio.api.QueryParams.FILTER;

import dev.folio.api.openapi.ApiParam;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.LiveModels.LiveDay;
import dev.folio.core.model.LiveModels.LiveReport;
import dev.folio.core.model.LiveModels.LiveSecurityDay;
import dev.folio.core.model.LiveModels.LiveSettings;
import dev.folio.core.model.LiveModels.YahooAnswer;
import dev.folio.core.model.LiveModels.YahooOffer;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import dev.folio.service.LiveService;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.util.List;
import java.util.Map;

/** Live quotes. Only these requests make Folio load any; nothing is loaded while nobody asks. */
public class LiveRoutes {

    public record LiveSettingsRequest(@Nullable Boolean enabled) {}

    public record YahooAnswerRequest(
        @Doc("The securities of the offer to switch; an empty list declines it.") @Nullable List<String> securityUuids) {}

    private final LiveService live;
    private final boolean readOnly;

    public LiveRoutes(LiveService live, boolean readOnly) {
        this.live = live;
        this.readOnly = readOnly;
    }

    public void register(ApiRouter api) {
        api.get("/api/v1/files/{id}/live", LiveReport.class, ctx -> live.report(ctx.pathParam("id"),
            ctx.queryParam("filter"), QueryParams.optionalCurrency(ctx.queryParam("currency")),
            QueryParams.uuids(ctx.queryParam("securities")), QueryParams.optionalText(ctx.queryParam("focus")))
        ).query(FILTER, CURRENCY,
            ApiParam.string("securities", "Comma-separated security UUIDs to load quotes for besides the held ones"),
            ApiParam.string("focus", "UUID of one security whose quote is loaded every minute instead of every five"));

        api.get("/api/v1/files/{id}/live/day", LiveDay.class, ctx -> live.day(ctx.pathParam("id"),
            ctx.queryParam("filter"), QueryParams.optionalCurrency(ctx.queryParam("currency")))).query(FILTER, CURRENCY);
        api.get("/api/v1/files/{id}/live/securities/{uuid}", LiveSecurityDay.class, ctx ->
            live.security(ctx.pathParam("id"), ctx.pathParam("uuid")));

        api.get("/api/v1/live-settings", LiveSettings.class, ctx -> live.settings());
        api.put("/api/v1/live-settings", LiveSettings.class, ctx -> {
            requireWritable();
            LiveSettingsRequest body = WriteRoutes.parseBody(ctx, LiveSettingsRequest.class);
            if (body.enabled() == null) throw new ValidationException("'enabled' is required.");
            return live.setEnabled(body.enabled());
        }).body(LiveSettingsRequest.class);

        api.get("/api/v1/files/{id}/live/yahoo-offer", YahooOffer.class, ctx -> live.yahooOffer(ctx.pathParam("id")));
        api.post("/api/v1/files/{id}/live/yahoo-offer", YahooAnswer.class, ctx -> {
            requireWritable();
            YahooAnswerRequest body = WriteRoutes.parseBody(ctx, YahooAnswerRequest.class);
            if (body.securityUuids() == null) throw new ValidationException("'securityUuids' is required.");
            return live.answerYahooOffer(ctx.pathParam("id"), body.securityUuids());
        }).body(YahooAnswerRequest.class);
    }

    private void requireWritable() {
        if (!readOnly) return;
        throw new ReadOnlyException(ErrorCode.READ_ONLY, Map.of(), "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
    }
}
