package dev.folio.api;

import dev.folio.service.ServiceExceptions.InvalidQueryException;
import io.javalin.http.Context;

/** Query-string parsing shared by the REST route groups. */
final class QueryParams {

    private QueryParams() {}

    static int optionalInt(Context ctx, String param, int fallback, int min, int max) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        try {
            int val = Integer.parseInt(raw.trim());
            if (val < min || val > max) {
                throw new InvalidQueryException("Query parameter '" + param + "' must be between " + min + " and " + max);
            }
            return val;
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid integer for '" + param + "': " + raw);
        }
    }
}
