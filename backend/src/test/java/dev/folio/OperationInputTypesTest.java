package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.core.JsonInputs;
import dev.folio.core.ops.Operation;
import dev.folio.core.ops.OperationCatalog;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * Every field of every operation input refuses wrongly typed JSON instead of coercing it.
 *
 * <p>Swarm run 2 found the class one field at a time: a number read as an epoch-day date (#501), strings
 * as numbers or booleans (#486, #513), 12.5 truncated to 12 (#503, #521), a date-time cut to its date
 * (#534). This walks the operation catalog, so a new operation or field is covered without a new test.
 * It reads through the same mapper the executor uses and needs no server (milliseconds).
 */
class OperationInputTypesTest {

    private static final JsonNodeFactory J = JsonNodeFactory.instance;
    private final ObjectMapper mapper = JsonInputs.operationInputMapper();

    /** Values of the wrong JSON type for a field of {@code type}; empty when no type confusion applies. */
    private static List<JsonNode> wrongValues(Class<?> type) {
        if (type == Integer.class || type == int.class || type == Long.class || type == long.class) {
            return List.of(J.numberNode(12.5), J.textNode("2"), J.booleanNode(true));
        }
        if (type == Double.class || type == double.class) {
            return List.of(J.textNode("2"), J.textNode("2,5"), J.booleanNode(true));
        }
        if (type == Boolean.class || type == boolean.class) {
            return List.of(J.textNode("true"), J.numberNode(1));
        }
        if (type == LocalDate.class) {
            return List.of(J.numberNode(20000), J.textNode("2026-01-01T10:00:00"), J.textNode("01.02.2026"));
        }
        if (type == LocalDateTime.class || type == LocalTime.class) {
            return List.of(J.numberNode(20000), J.booleanNode(true));
        }
        if (type.isEnum()) {
            return List.of(J.numberNode(0), J.textNode("NO_SUCH_VALUE"));
        }
        if (type == String.class) {
            return List.of(J.booleanNode(true), J.numberNode(12), J.objectNode());
        }
        return List.of();
    }

    @Test
    void everyOperationFieldRefusesWronglyTypedJson() {
        OperationCatalog catalog = new OperationCatalog(new PortfolioWriteAdapter(), new PortfolioImportAdapter(), (offer, manual) -> null);
        List<String> coerced = new ArrayList<>();
        int probes = 0;
        for (Operation<?> op : catalog.all()) {
            if (!op.inputType().isRecord()) continue;
            for (Probe probe : probes(op.inputType(), "")) {
                for (JsonNode wrong : wrongValues(probe.leaf())) {
                    probes++;
                    JsonNode input = probe.wrap().apply(wrong);
                    try {
                        mapper.treeToValue(input, op.inputType());
                        coerced.add(op.name() + " " + probe.path() + " = " + wrong);
                    } catch (Exception expected) {
                        // refused, as it must be
                    }
                }
            }
        }
        assertEquals(List.of(), coerced, "accepted wrongly typed input (" + probes + " probes)");
    }

    /** A leaf field reachable from an input record, with how to embed a value at its path. */
    private record Probe(String path, Class<?> leaf, java.util.function.Function<JsonNode, JsonNode> wrap) {}

    private static List<Probe> probes(Class<?> record, String prefix) {
        List<Probe> out = new ArrayList<>();
        for (RecordComponent rc : record.getRecordComponents()) {
            String name = rc.getName();
            Type t = rc.getGenericType();
            if (t instanceof ParameterizedType pt && pt.getRawType() == List.class) {
                Type item = pt.getActualTypeArguments()[0];
                if (item instanceof Class<?> c) {
                    if (c.isRecord()) {
                        for (Probe p : probes(c, prefix + name + "[].")) {
                            out.add(new Probe(p.path(), p.leaf(), v -> object(name, J.arrayNode().add(p.wrap().apply(v)))));
                        }
                    } else {
                        out.add(new Probe(prefix + name + "[]", c, v -> object(name, J.arrayNode().add(v))));
                    }
                }
            } else if (t instanceof ParameterizedType pt && pt.getRawType() == Map.class) {
                Type value = pt.getActualTypeArguments()[1];
                if (value instanceof Class<?> c && !c.isRecord()) {
                    out.add(new Probe(prefix + name + "{}", c, v -> object(name, object("k", v))));
                }
            } else if (t instanceof Class<?> c) {
                if (c.isRecord()) {
                    for (Probe p : probes(c, prefix + name + ".")) {
                        out.add(new Probe(p.path(), p.leaf(), v -> object(name, p.wrap().apply(v))));
                    }
                } else {
                    out.add(new Probe(prefix + name, c, v -> object(name, v)));
                }
            }
        }
        return out;
    }

    private static ObjectNode object(String field, JsonNode value) {
        ObjectNode o = J.objectNode();
        o.set(field, value);
        return o;
    }
}
