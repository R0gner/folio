package dev.folio.core.search;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.util.Base64;
import java.util.Map;
import name.abuchen.portfolio.util.Isin;

/**
 * The content of an opaque offer id: which source to ask what, and which of its listings is meant. It outlives
 * every cache, and it also carries what the other sources said about the listing (its currency, ISIN and WKN).
 *
 * @param currency currency of the listing, null when no source states it
 */
public record OfferId(String sourceId, Lookup lookup, @Nullable String ticker, @Nullable String exchange,
                      @Nullable String currency, @Nullable String isin, @Nullable String wkn) {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int VERSION = 1;
    private static final int FIELDS = 9;
    private static final int MAX_LENGTH = 2000;

    public String encode() {
        ArrayNode a = JSON.createArrayNode().add(VERSION).add(sourceId).add(lookup.kind().name().substring(0, 1))
            .add(lookup.term()).add(ticker).add(exchange).add(currency).add(isin).add(wkn);
        try {
            return Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(a));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    public static OfferId decode(@Nullable String id) {
        if (id == null || id.isBlank()) throw invalid();
        try {
            if (id.length() > MAX_LENGTH) throw invalid();
            JsonNode a = JSON.readTree(Base64.getUrlDecoder().decode(id.trim()));
            if (a == null || !a.isArray() || a.size() != FIELDS || a.get(0).asInt() != VERSION) throw invalid();
            Lookup.Kind kind = null;
            for (Lookup.Kind k : Lookup.Kind.values()) {
                if (k.name().substring(0, 1).equals(text(a, 2))) kind = k;
            }
            String term = text(a, 3);
            String currency = text(a, 6);
            String isin = text(a, 7);
            if (kind == null || term == null || text(a, 1) == null
                || (currency != null && !currency.equals(SearchText.currency(currency)))
                || (isin != null && !isin.matches(Isin.PATTERN))) throw invalid();
            return new OfferId(text(a, 1), new Lookup(kind, term), text(a, 4), text(a, 5), currency, isin, text(a, 8));
        } catch (IllegalArgumentException | IOException e) {
            throw invalid();
        }
    }

    private static @Nullable String text(JsonNode a, int i) {
        JsonNode n = a.get(i);
        return n.isTextual() ? n.asText() : null;
    }

    public static CoreValidationException invalid() {
        return new CoreValidationException(ErrorCode.SEARCH_OFFER_INVALID, Map.of(),
            "'offer' must be the offer id of a search hit.");
    }
}
