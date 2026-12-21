package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.api.openapi.OpenApiDocument;
import dev.folio.api.openapi.TypeScriptTypes;
import dev.folio.core.model.CoreModels.TransactionItem;
import dev.folio.core.ops.Doc;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.PortfolioTransaction;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The committed OpenAPI document and the web UI's generated TypeScript types match the Java route table and
 * records. {@code ./gradlew openApi} rewrites both files.
 */
class OpenApiContractTest {

    private static final String REGENERATE = "cd backend && ./gradlew openApi";

    @Test
    void committedOpenApiAndTypeScriptTypesAreCurrent(@TempDir Path dataDir) throws Exception {
        try (TestApp app = TestApp.startEmpty(dataDir)) {
            Set<String> registered = app.server().javalin().unsafeConfig().pvt.internalRouter.allHttpHandlers().stream()
                .map(h -> h.getEndpoint())
                .filter(e -> e.getMethod().isHttpMethod() && e.getPath().startsWith("/api/"))
                .map(e -> e.getMethod().name() + " " + e.getPath())
                .collect(Collectors.toCollection(TreeSet::new));
            Set<String> specified = app.server().apiRoutes().stream()
                .map(r -> r.method() + " " + r.path())
                .collect(Collectors.toCollection(TreeSet::new));
            assertEquals(registered, specified,
                "Every /api route is registered through ApiRouter (so it has a RouteSpec)");

            Map<String, Object> doc = OpenApiDocument.build(app.server().apiRoutes());
            check(repoRoot().resolve("docs/openapi.json"), OpenApiDocument.toJson(doc));
            check(repoRoot().resolve("frontend/src/api/generated.ts"), TypeScriptTypes.render(doc));
        }
    }

    /** The enum on TransactionItem.type feeds the web UI's type filter (its test compares the two lists). */
    @Test
    void transactionItemTypeListsEveryPpType() throws Exception {
        Set<String> pp = Stream.concat(Arrays.stream(AccountTransaction.Type.values()),
            Arrays.stream(PortfolioTransaction.Type.values())).map(Enum::name).collect(Collectors.toCollection(TreeSet::new));
        Doc doc = TransactionItem.class.getDeclaredField("type").getAnnotation(Doc.class);
        assertEquals(pp, new TreeSet<>(Arrays.asList(doc.allowed())));
    }

    private static void check(Path file, String expected) throws Exception {
        if (Boolean.getBoolean("folio.openapi.write")) {
            Files.writeString(file, expected, StandardCharsets.UTF_8);
            return;
        }
        String actual = Files.exists(file) ? Files.readString(file, StandardCharsets.UTF_8) : "";
        assertTrue(expected.equals(actual), repoRoot().relativize(file)
            + " is stale: the Java API records or routes changed. Regenerate it with `" + REGENERATE + "` and commit it.");
    }

    private static Path repoRoot() {
        return TestApp.sampleFixture().toAbsolutePath().getParent().getParent();
    }
}
