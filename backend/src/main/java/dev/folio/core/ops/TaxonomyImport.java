package dev.folio.core.ops;

import com.google.gson.Gson;
import com.google.gson.JsonParseException;
import com.google.gson.reflect.TypeToken;
import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TaxonomyJSONImporter;
import name.abuchen.portfolio.model.TaxonomyJSONImporter.ChangeEntry;
import name.abuchen.portfolio.model.TaxonomyJSONImporter.ImportResult;

/**
 * Reads a classification file of PP desktop with PP's own importer. What it changed is told by comparing the
 * taxonomy before and after: PP describes its changes only in English sentences.
 */
final class TaxonomyImport {

    private TaxonomyImport() {}

    public enum Kind { CATEGORY, ASSIGNMENT }

    public enum Action { CREATE, UPDATE, DELETE, REORDER }

    /**
     * @param path         the category, by its names from the top level down
     * @param values       fields of an updated category
     * @param vehicle      security or account of an assignment
     * @param weightBefore its share in the category, 10000 = 100%; null when it is new there
     * @param weight       the share after the import; null when it is removed
     */
    public record ImportedChange(Kind kind, Action action, String path, List<FieldChange> values,
                                 @Nullable String vehicle, @Nullable Integer weightBefore, @Nullable Integer weight) {
        static ImportedChange category(Action action, String path, List<FieldChange> values) {
            return new ImportedChange(Kind.CATEGORY, action, path, values, null, null, null);
        }
    }

    /** Something in the file PP left out or was not sure about; {@code message} is PP's own sentence. */
    public record ImportNote(String code, String message, Map<String, String> params) {}

    public record Imported(String taxonomyId, String name, boolean created, List<ImportedChange> changes,
                           List<ImportNote> notes) {}

    /** The changes PP makes to {@code taxonomy}, which it edits in place. */
    static Imported into(Client client, Taxonomy taxonomy, boolean created, Map<String, Object> json,
                         boolean keepNames, boolean deleteMissing) {
        Snapshot before = Snapshot.of(taxonomy);
        ImportResult result;
        try {
            result = new TaxonomyJSONImporter(client, taxonomy, keepNames, deleteMissing).importTaxonomy(json);
        } catch (IOException | RuntimeException e) {
            // PP checks few of the values it reads, so a wrong one ends in any kind of exception.
            throw invalid(e.getMessage());
        }
        // PP takes the name of the file over to the root only; the taxonomy keeps the name it was chosen by.
        taxonomy.rename(taxonomy.getName());
        List<ImportNote> notes = result.getChanges().stream().map(TaxonomyImport::note).filter(Objects::nonNull).toList();
        return new Imported(taxonomy.getId(), taxonomy.getName(), created, before.changesTo(Snapshot.of(taxonomy)), notes);
    }

    static Map<String, Object> parse(String text) {
        Map<String, Object> json;
        try {
            json = new Gson().fromJson(text, new TypeToken<Map<String, Object>>() {}.getType());
        } catch (JsonParseException e) {
            throw invalid(e.getMessage());
        }
        // Any other JSON file would import as an empty classification, or empty an existing one.
        if (json == null || !(json.get("categories") instanceof List)) throw invalid("no list of categories");
        return json;
    }

    private static CoreValidationException invalid(String reason) {
        return new CoreValidationException(ErrorCode.TAXONOMY_FILE_INVALID, Map.of(),
            "Not a classification as Portfolio Performance exports it: " + reason);
    }

    // ---- what PP says about entries it did not take over -------------------------------------------

    private record NoteFormat(String code, Pattern pattern, List<String> params) {
        static NoteFormat of(String code, String regex, String... params) {
            return new NoteFormat(code, Pattern.compile(regex, Pattern.DOTALL), List.of(params));
        }
    }

    private static final List<NoteFormat> NOTE_FORMATS = List.of(
        NoteFormat.of("security-not-found", "Instrument not found: (.*)", "name"),
        NoteFormat.of("several-securities", "(.*) instruments found with identifiers from JSON: (.*)", "count", "name"),
        NoteFormat.of("listed-twice", "Ignoring assignment (.*) because instrument was matched by another entry .*", "name"),
        NoteFormat.of("category-not-found", "Category not found for (.*)", "name"),
        NoteFormat.of("zero-share", "Skipping assignment with weight .*? for (.*) in (.*)", "name", "category"),
        NoteFormat.of("over-100", "Total weight exceeds 100% for (.*) in (.*)", "name", "category"),
        NoteFormat.of("moved-into-itself", "Cannot move category '(.*)' under itself", "name"));

    private static ImportNote note(ChangeEntry entry) {
        switch (entry.getOperation()) {
            case SKIPPED, WARNING, ERROR -> { }
            default -> {
                return null;
            }
        }
        String message = entry.getComment();
        for (NoteFormat format : NOTE_FORMATS) {
            Matcher m = format.pattern().matcher(message);
            if (!m.matches()) continue;
            Map<String, String> params = new LinkedHashMap<>();
            for (int i = 0; i < format.params().size(); i++) params.put(format.params().get(i), m.group(i + 1));
            return new ImportNote(format.code(), message, params);
        }
        return new ImportNote("other", message, Map.of());
    }

    // ---- before and after ----------------------------------------------------------------------------

    private record Node(Classification parent, String path, Map<String, Object> fields) {}

    private record Share(Classification category, String path, String vehicle, int weight) {}

    /** Categories in display order and assignments, by identity: PP changes the objects, it does not replace them. */
    private record Snapshot(Map<Classification, Node> categories, List<Classification> order, Map<Assignment, Share> shares) {

        static Snapshot of(Taxonomy taxonomy) {
            Snapshot s = new Snapshot(new IdentityHashMap<>(), new ArrayList<>(), new LinkedHashMap<>());
            s.add(taxonomy.getRoot(), taxonomy.getRoot());
            return s;
        }

        private void add(Classification node, Classification root) {
            String path = node == root ? "" : node.getPathName(false);
            for (Assignment a : node.getAssignments()) {
                shares.put(a, new Share(node, path, a.getInvestmentVehicle().getName(), a.getWeight()));
            }
            for (Classification child : ClientViews.children(node)) {
                Map<String, Object> fields = new LinkedHashMap<>();
                fields.put("name", child.getName());
                fields.put("parent", path);
                fields.put("color", child.getColor());
                fields.put("note", child.getNote());
                categories.put(child, new Node(node, child.getPathName(false), fields));
                order.add(child);
                add(child, root);
            }
        }

        List<ImportedChange> changesTo(Snapshot after) {
            List<ImportedChange> out = new ArrayList<>();
            for (Classification c : after.order) {
                Node now = after.categories.get(c);
                Node was = categories.get(c);
                if (was == null) {
                    out.add(ImportedChange.category(Action.CREATE, now.path(), List.of()));
                    continue;
                }
                Map<String, Object> old = new LinkedHashMap<>(was.fields());
                // A renamed parent is a change of the parent, not of everything below it.
                if (was.parent() == now.parent()) old.put("parent", now.fields().get("parent"));
                List<FieldChange> values = FieldChange.between(old, now.fields());
                if (!values.isEmpty()) out.add(ImportedChange.category(Action.UPDATE, was.path(), values));
            }
            for (Classification c : order) {
                if (!after.categories.containsKey(c)) {
                    out.add(ImportedChange.category(Action.DELETE, categories.get(c).path(), List.of()));
                }
            }
            after.shares.forEach((a, now) -> {
                Share was = shares.get(a);
                if (was == null) out.add(share(Action.CREATE, now, null, now.weight()));
                else if (was.weight() != now.weight()) out.add(share(Action.UPDATE, now, was.weight(), now.weight()));
            });
            shares.forEach((a, was) -> {
                if (!after.shares.containsKey(a)) out.add(share(Action.DELETE, was, was.weight(), null));
            });
            if (!keptOrder(after).equals(after.keptOrder(this))) {
                out.add(ImportedChange.category(Action.REORDER, "", List.of()));
            }
            return out;
        }

        /** The categories that are under the same parent in both, in this order. */
        private List<Classification> keptOrder(Snapshot other) {
            return order.stream()
                .filter(c -> other.categories.containsKey(c) && other.categories.get(c).parent() == categories.get(c).parent())
                .toList();
        }

        private static ImportedChange share(Action action, Share share, Integer from, Integer to) {
            return new ImportedChange(Kind.ASSIGNMENT, action, share.path(), List.of(), share.vehicle(), from, to);
        }
    }
}
