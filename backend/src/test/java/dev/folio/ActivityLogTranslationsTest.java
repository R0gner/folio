package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.ops.Operation;
import dev.folio.core.ops.OperationCatalog;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * The activity log (Protokoll) shows every audit change in the user's language: each operation needs a label and
 * each field an operation records needs a readable name in every locale, so no raw keys reach the UI.
 */
class ActivityLogTranslationsTest {

    /** Changes recorded outside the operation catalog. */
    private static final List<String> EXTRA_OPS = List.of("rules.save", "backup.restore", "quotes.refresh", "file.create", "file.import", "file.delete");
    /** Field names as the operations record them: m.put("x", ...), FieldChange.of("x", ...), fields.add("x"). */
    private static final Pattern FIELD = Pattern.compile("(?:m\\.put|before\\.put|FieldChange\\.of|fields\\.add|add\\.accept)\\(\"([a-zA-Z]+)\"");

    @Test
    void everyOperationAndFieldHasALabelInEveryLocale() throws Exception {
        List<String> ops = new ArrayList<>(EXTRA_OPS);
        new OperationCatalog(new PortfolioWriteAdapter(), new PortfolioImportAdapter(), (offer, manual) -> null).all().stream()
            .map(Operation::name).forEach(ops::add);
        TreeSet<String> fields = new TreeSet<>();
        List<Path> sources = new ArrayList<>(List.of(Path.of("src/main/java/dev/folio/service/WriteService.java")));
        try (Stream<Path> files = Files.list(Path.of("src/main/java/dev/folio/core/ops"))) {
            sources.addAll(files.toList());
        }
        {
            for (Path f : sources) {
                Matcher m = FIELD.matcher(Files.readString(f));
                while (m.find()) fields.add(m.group(1));
            }
        }
        assertTrue(fields.contains("feed") && fields.contains("columns"), "field scan found " + fields);

        Path i18n = Path.of(System.getProperty("folio.frontend.dir", "../frontend"), "src", "i18n");
        for (String locale : List.of("de", "en")) {
            JsonNode activity = TestApp.JSON.readTree(i18n.resolve(locale + ".json").toFile()).path("activity");
            for (String op : ops) {
                String key = op.replace('.', '_');
                assertTrue(activity.path("ops").hasNonNull(key + "_one") && activity.path("ops").hasNonNull(key + "_other"),
                    locale + ".json lacks activity.ops." + key + "_one/_other");
            }
            for (String field : fields) {
                assertTrue(activity.path("fields").hasNonNull(field), locale + ".json lacks activity.fields." + field);
            }
        }
    }
}
