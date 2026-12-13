package dev.folio.api.openapi;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What one REST route accepts and returns, declared where the route is registered ({@link ApiRouter}).
 * {@link OpenApiDocument} turns the route table into {@code docs/openapi.json}.
 */
public final class RouteSpec {

    private static final Pattern PATH_PARAM = Pattern.compile("\\{([^}]+)}");

    final String method;
    final String path;
    final Class<?> response;
    String summary;
    List<Integer> statuses = List.of(200);
    final List<ApiParam> query = new ArrayList<>();
    final List<ApiParam> form = new ArrayList<>();
    Class<?> body;
    boolean bodyRequired = true;
    boolean lenientBody;
    final List<String> envelope = new ArrayList<>();
    final List<String> pathFilled = new ArrayList<>();
    String rawBodyType;
    List<String> binaryTypes = List.of();
    String streamType;
    Class<?> streamLine;
    boolean isPublic;

    RouteSpec(String method, String path, Class<?> response) {
        this.method = method;
        this.path = path;
        this.response = response;
    }

    public String method() {
        return method;
    }

    public String path() {
        return path;
    }

    public List<String> pathParams() {
        List<String> names = new ArrayList<>();
        Matcher m = PATH_PARAM.matcher(path);
        while (m.find()) names.add(m.group(1));
        return names;
    }

    /** One line for the operation list. */
    public RouteSpec summary(String text) {
        this.summary = text;
        return this;
    }

    public RouteSpec query(ApiParam... params) {
        query.addAll(Arrays.asList(params));
        return this;
    }

    /** Multipart form fields; each may also come as a query parameter of the same name. */
    public RouteSpec form(ApiParam... params) {
        form.addAll(Arrays.asList(params));
        return this;
    }

    /** JSON body read strictly (unknown fields are rejected). */
    public RouteSpec body(Class<?> type) {
        this.body = type;
        return this;
    }

    /** JSON body that may be absent. */
    public RouteSpec optionalBody(Class<?> type) {
        this.body = type;
        this.bodyRequired = false;
        return this;
    }

    /**
     * JSON body read leniently (unknown fields ignored) into {@code type}, plus envelope string fields the
     * route reads itself (e.g. {@code source}); {@code pathFilled} fields come from the path, not the body.
     */
    public RouteSpec lenientBody(Class<?> type, List<String> envelopeFields, String... pathFilledFields) {
        this.body = type;
        this.lenientBody = true;
        this.envelope.addAll(envelopeFields);
        this.pathFilled.addAll(Arrays.asList(pathFilledFields));
        return this;
    }

    /** A raw (non-JSON) body of this media type, alternatively a multipart {@code form}. */
    public RouteSpec rawBody(String contentType) {
        this.rawBodyType = contentType;
        return this;
    }

    /** Success statuses (default 200). */
    public RouteSpec status(Integer... codes) {
        this.statuses = List.of(codes);
        return this;
    }

    /** The success response is a file of one of these media types instead of JSON. */
    public RouteSpec binary(String... contentTypes) {
        this.binaryTypes = List.of(contentTypes);
        return this;
    }

    /** Alternative success body: newline-delimited JSON, one {@code lineType} per line. */
    public RouteSpec stream(String contentType, Class<?> lineType) {
        this.streamType = contentType;
        this.streamLine = lineType;
        return this;
    }

    /** Reachable without signing in (see {@code AuthMiddleware}). */
    public RouteSpec publicRoute() {
        this.isPublic = true;
        return this;
    }

    boolean reads(String param) {
        return query.stream().anyMatch(p -> p.name().equals(param)) || form.stream().anyMatch(p -> p.name().equals(param));
    }

    boolean readsForm(String param) {
        return form.stream().anyMatch(p -> p.name().equals(param));
    }
}
