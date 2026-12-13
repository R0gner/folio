package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Per-PR slice of the nightly API fuzzing (scripts/api-fuzz.sh): every operation of the OpenAPI document gets
 * wrong path ids, wrong query values and broken bodies, and must answer with a client error, never a 5xx.
 */
class ApiNegativeInputTest {

    /** Same exclusions as api-fuzz.sh: these call third-party services. */
    private static final Pattern NETWORK = Pattern.compile("/quote-sources/|/quotes/refresh|/instruments/test-feed|/search/securities");
    private static final List<String> JSON_BODIES = List.of("null", "", "[]", "{\"bogus\":1}");

    @Test
    void noOperationAnswersBadInputWithAServerError(@TempDir Path dir) throws Exception {
        try (TestApp app = TestApp.start(dir)) {
            JsonNode paths = app.get("/api/v1/openapi.json").path("paths");
            List<String> failures = new ArrayList<>();
            int requests = 0;
            for (Iterator<Map.Entry<String, JsonNode>> it = paths.fields(); it.hasNext(); ) {
                Map.Entry<String, JsonNode> path = it.next();
                if (NETWORK.matcher(path.getKey()).find()) continue;
                for (Iterator<Map.Entry<String, JsonNode>> ops = path.getValue().fields(); ops.hasNext(); ) {
                    Map.Entry<String, JsonNode> op = ops.next();
                    String method = op.getKey().toUpperCase(java.util.Locale.ROOT);
                    for (String target : targets(path.getKey(), op.getValue())) {
                        for (Request r : requests(op.getValue())) {
                            HttpResponse<String> res = app.http.send(HttpRequest.newBuilder(URI.create(app.base + target))
                                .header("Content-Type", r.contentType())
                                .method(method, HttpRequest.BodyPublishers.ofString(r.body())).build(),
                                HttpResponse.BodyHandlers.ofString());
                            requests++;
                            if (res.statusCode() >= 500) {
                                failures.add(method + " " + target + " body=" + r.body() + " -> " + res.statusCode());
                            }
                        }
                    }
                }
            }
            assertEquals(List.of(), failures, requests + " requests");
        }
    }

    private record Request(String contentType, String body) {}

    /** The real file id with unknown other ids, an unknown file id, and each query parameter set to junk. */
    private static List<String> targets(String template, JsonNode op) {
        String known = template.replace("{id}", "sample").replaceAll("\\{[^}]+}", "no-such-id");
        List<String> out = new ArrayList<>(List.of(known, template.replaceAll("\\{[^}]+}", "no%20such")));
        for (JsonNode p : op.path("parameters")) {
            if (p.path("in").asText().equals("query")) out.add(known + "?" + p.path("name").asText() + "=%E2%9C%97%00x");
        }
        return out;
    }

    private static List<Request> requests(JsonNode op) {
        JsonNode content = op.path("requestBody").path("content");
        if (content.has("multipart/form-data")) {
            return List.of(new Request("multipart/form-data", ""),
                new Request("multipart/form-data; boundary=b", "--b\r\nContent-Disposition: form-data; name=\"\u001e\"\r\n\r\nx\r\n--b--\r\n"),
                new Request("application/json", "{}"));
        }
        if (content.has("application/json")) {
            return JSON_BODIES.stream().map(b -> new Request("application/json", b)).toList();
        }
        return List.of(new Request("application/json", ""));
    }
}
