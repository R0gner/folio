package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.ErrorCode;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TaxonomyTemplate;
import name.abuchen.portfolio.util.ColorConversion;

/** Taxonomies (classifications), their category trees and the assignment of securities and cash accounts. */
public final class TaxonomyOps {

    private TaxonomyOps() {}

    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    public record TaxonomyCreateInput(
        @Doc("Name, unique among taxonomies (case-insensitive). Defaults to the template's name.") String name,
        @Doc("Start from a Portfolio Performance template instead of an empty tree: assetclasses, industry-gics, "
            + "industry-gics-1st-level, industry-simple, kommer, regions, regions-msci, security-type.")
        String template
    ) {}

    public record TaxonomyUpdateInput(
        @Doc(value = "Taxonomy id.", required = true) String id,
        @Doc("New name, unique among taxonomies.") String name
    ) {}

    public record TaxonomyDeleteInput(
        @Doc(value = "Taxonomy id. Deletes the whole tree and all its assignments.", required = true) String id
    ) {}

    public record TaxonomyCopyInput(
        @Doc(value = "Taxonomy id to copy.", required = true) String id,
        @Doc(value = "Name of the copy, unique among taxonomies.", required = true) String name
    ) {}

    public record TaxonomyReorderInput(
        @Doc(value = "Ids of all taxonomies in display order.", required = true) List<String> ids
    ) {}

    public record TaxonomyImportInput(
        @Doc(value = "One classification as the JSON text PP desktop or folio_export_taxonomies writes (one entry of a "
            + "file with several).", required = true) String json,
        @Doc("Taxonomy to change. Omitted = create a new one.") String taxonomyId,
        @Doc("Name of a new taxonomy, unique among taxonomies. Defaults to the name in the file.") String name,
        @Doc("Keep names and notes of categories that exist already. Default false.") Boolean keepNames,
        @Doc("Delete categories and assignments the file does not list, and take over its order. Default false.")
        Boolean deleteMissing
    ) {}

    public record RebalancingVehicle(
        @Doc(value = "UUID of a security or cash account assigned in this taxonomy.", required = true) String uuid,
        @Doc(value = "false: rebalancing suggests no trade for it; its value still counts.", required = true) Boolean used
    ) {}

    public record SetRebalancingInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc(value = "One entry per security or cash account; the others stay as they are.", required = true)
        List<RebalancingVehicle> vehicles
    ) {}

    public record CategoryReorderInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc("Category whose sub-categories are ordered. Omitted = top level.") String parentId,
        @Doc(value = "Ids of all its direct sub-categories in display order.", required = true) List<String> ids
    ) {}

    public enum SortBy { NAME, VALUE }

    public record CategorySortInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc("Category whose sub-categories are sorted. Omitted = top level.") String parentId,
        @Doc(value = "NAME (A to Z) or VALUE (today's value in the whole file, largest first).", required = true) SortBy by,
        @Doc("Also sort all levels below. Default true.") Boolean recursive
    ) {}

    public record CategoryCreateInput(
        @Doc(value = "Taxonomy id (or a $ref from the same changeset).", required = true) String taxonomyId,
        @Doc("Parent category id (or $ref). Omitted = top level.") String parentId,
        @Doc(value = "Name, unique among its siblings.", required = true) String name,
        @Doc("Colour as #RRGGBB. Defaults to the parent's colour, or a generated one on the top level.") String color,
        @Doc("Free-text note.") String note,
        @Doc("Target weight within the parent for rebalancing, 0..10000 (10000 = 100%). Default: what the sibling categories leave of 10000, as in PP.") Integer weight,
        @Doc("0-based position among its siblings. Default: last.") Integer position
    ) {}

    public record CategoryUpdateInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc(value = "Category id.", required = true) String id,
        @Doc("New name, unique among its siblings.") String name,
        @Doc("Colour as #RRGGBB.") String color,
        @Doc("Note; empty string clears it.") String note,
        @Doc("Target weight within the parent, 0..10000.") Integer weight,
        @Doc("Move under this category; the taxonomy id itself or the root id moves it to the top level.")
        String parentId,
        @Doc("0-based position among its (new) siblings.") Integer position
    ) {}

    public record CategoryDeleteInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc(value = "Category id. Its sub-categories go with it; their securities and accounts become "
            + "unassigned in this taxonomy.", required = true)
        String id
    ) {}

    public record CategoryWeight(
        @Doc(value = "Category id (or $ref).", required = true) String categoryId,
        @Doc("Share of the security/account in this category, 1..10000 (10000 = 100%). Default 10000.") Integer weight
    ) {}

    public record VehicleAssignment(
        @Doc(value = "Security UUID or cash account UUID (or $ref).", required = true) String uuid,
        @Doc(value = "Its categories in this taxonomy; replaces the existing ones. Empty list = unassign. "
            + "Weights must not add up to more than 10000.", required = true)
        List<CategoryWeight> categories
    ) {}

    public record AssignInput(
        @Doc(value = "Taxonomy id.", required = true) String taxonomyId,
        @Doc(value = "One entry per security or cash account.", required = true) List<VehicleAssignment> assignments
    ) {}

    public record CategoryInfo(String id, String parentId, String name, String path, String color, String note,
                               int weight, int assignmentCount) {}

    public record TaxonomyState(String id, String name, String template, List<CategoryInfo> categories) {}

    /** The fields {@code category.update} can change, readable, for "old → new" in the audit log. */
    private static java.util.Map<String, Object> described(Taxonomy taxonomy, Classification c) {
        CategoryInfo i = info(taxonomy, c);
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("name", i.name());
        Classification parent = c.getParent();
        m.put("parent", parent == null || parent == taxonomy.getRoot() ? "" : parent.getPathName(false));
        m.put("color", i.color());
        m.put("note", i.note());
        m.put("weight", i.weight() / 100.0 + " %");
        m.put("position", c.getParent() == null ? null : c.getParent().getChildren().indexOf(c) + 1);
        return m;
    }

    public record CategoryState(String taxonomyId, CategoryInfo category) {}

    public record CategoryDeleted(String taxonomyId, String id, String name, int categoriesRemoved,
                                  int assignmentsRemoved) {}

    public record TaxonomyDeleted(String id, String name) {}

    public record Assigned(String taxonomyId, int vehicles, int assignments) {}

    public record TaxonomyOrder(List<String> ids) {}

    public record RebalancingSet(String taxonomyId, int vehicles) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("taxonomy.create", "Create a taxonomy (classification), empty or from a PP template.",
                TaxonomyCreateInput.class, "TAXONOMY_CREATED",
                (client, in, ctx) -> {
                    String templateId = trimToNull(in.template());
                    Taxonomy taxonomy;
                    if (templateId != null) {
                        TaxonomyTemplate template = TaxonomyTemplate.byId(templateId);
                        if (template == null) {
                            throw new CoreValidationException("Unknown template '" + templateId + "'. Available: "
                                + String.join(", ", TaxonomyTemplate.list().stream().map(TaxonomyTemplate::getId).toList()));
                        }
                        taxonomy = template.build();
                        if (trimToNull(in.name()) != null) taxonomy.setName(in.name().trim());
                    } else {
                        String name = Inputs.required(in.name(), "name");
                        taxonomy = new Taxonomy(name);
                        taxonomy.setRootNode(new Classification(UUID.randomUUID().toString(), name));
                    }
                    requireUniqueName(client, taxonomy.getName(), null);
                    client.addTaxonomy(taxonomy);
                    TaxonomyState s = state(taxonomy, templateId);
                    return OpOutcome.changed(s.id(), s, "Created taxonomy '" + s.name() + "' (" + s.id() + ")").on(s.name());
                }),
            Operation.of("taxonomy.update", "Rename a taxonomy.", TaxonomyUpdateInput.class, "TAXONOMY_UPDATED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.id());
                    String nameBefore = taxonomy.getName();
                    if (in.name() != null) {
                        String name = Inputs.required(in.name(), "name");
                        requireUniqueName(client, name, taxonomy);
                        taxonomy.rename(name);
                    }
                    TaxonomyState s = state(taxonomy, null);
                    return OpOutcome.changed(s.id(), s, "Updated taxonomy '" + s.name() + "' (" + s.id() + ")").on(s.name())
                        .withValues(FieldChange.between(java.util.Map.of("name", nameBefore), java.util.Map.of("name", s.name())));
                }),
            Operation.of("taxonomy.delete", "Delete a taxonomy with all its categories and assignments.",
                TaxonomyDeleteInput.class, "TAXONOMY_DELETED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.id());
                    client.removeTaxonomy(taxonomy);
                    return OpOutcome.changed(taxonomy.getId(), new TaxonomyDeleted(taxonomy.getId(), taxonomy.getName()),
                        "Deleted taxonomy '" + taxonomy.getName() + "' (" + taxonomy.getId() + ")").on(taxonomy.getName());
                }),
            Operation.of("taxonomy.copy", "Copy a taxonomy with its categories, target weights and assignments.",
                TaxonomyCopyInput.class, "TAXONOMY_COPIED",
                (client, in, ctx) -> {
                    Taxonomy original = requireTaxonomy(client, in.id());
                    String name = Inputs.required(in.name(), "name");
                    requireUniqueName(client, name, null);
                    Taxonomy copy = original.copy();
                    copy.rename(name);
                    client.addTaxonomy(copy);
                    TaxonomyState s = state(copy, null);
                    return OpOutcome.changed(s.id(), s, "Copied taxonomy '" + original.getName() + "' to '" + s.name()
                        + "' (" + s.id() + ")").on(s.name());
                }),
            Operation.of("taxonomy.import", "Import a taxonomy from the JSON format of PP desktop, as a new one or into an "
                    + "existing one. The result lists every change and what could not be matched: preview it with dryRun. "
                    + "Target weights are not part of the format; new categories get 0.",
                TaxonomyImportInput.class, "TAXONOMY_IMPORTED",
                (client, in, ctx) -> {
                    java.util.Map<String, Object> json = TaxonomyImport.parse(Inputs.required(in.json(), "json"));
                    boolean create = trimToNull(in.taxonomyId()) == null;
                    Taxonomy taxonomy;
                    if (create) {
                        String name = trimToNull(in.name());
                        if (name == null && json.get("name") instanceof String s) name = trimToNull(s);
                        name = Inputs.required(name, "name");
                        requireUniqueName(client, name, null);
                        taxonomy = new Taxonomy(name);
                        taxonomy.setRootNode(new Classification(UUID.randomUUID().toString(), name));
                        client.addTaxonomy(taxonomy);
                    } else {
                        taxonomy = requireTaxonomy(client, in.taxonomyId());
                    }
                    TaxonomyImport.Imported result = TaxonomyImport.into(client, taxonomy, create, json,
                        Boolean.TRUE.equals(in.keepNames()), Boolean.TRUE.equals(in.deleteMissing()));
                    if (!create && result.changes().isEmpty()) {
                        return OpOutcome.unchanged(taxonomy.getId(), result, "Import changed nothing in taxonomy '"
                            + taxonomy.getName() + "'").on(taxonomy.getName());
                    }
                    return OpOutcome.changed(taxonomy.getId(), result, "Imported taxonomy '" + taxonomy.getName() + "' ("
                        + result.changes().size() + " changes)").on(taxonomy.getName());
                }),
            Operation.of("taxonomy.reorder", "Set the order of the taxonomies.", TaxonomyReorderInput.class,
                "TAXONOMIES_REORDERED",
                (client, in, ctx) -> {
                    List<Taxonomy> before = List.copyOf(client.getTaxonomies());
                    List<String> ids = requireSameIds(in.ids(), before.stream().map(Taxonomy::getId).toList(), "taxonomy");
                    List<Taxonomy> next = ids.stream().map(client::getTaxonomy).toList();
                    TaxonomyOrder result = new TaxonomyOrder(ids);
                    if (next.equals(before)) return OpOutcome.unchanged("taxonomies", result, "Order of taxonomies unchanged");
                    // PP only offers swapping two of them.
                    for (int i = 0; i < next.size(); i++) client.swapTaxonomy(client.getTaxonomies().get(i), next.get(i));
                    return OpOutcome.changed("taxonomies", result, "Reordered taxonomies").withValues(
                        List.of(FieldChange.of("order", names(before, Taxonomy::getName), names(next, Taxonomy::getName))));
                }),
            Operation.of("taxonomy.setRebalancing", "Choose which securities and cash accounts of a taxonomy are used "
                    + "for rebalancing (PP's 'Used for rebalancing'). Applies to all categories they are in.",
                SetRebalancingInput.class, "TAXONOMY_REBALANCING_SET",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    List<RebalancingVehicle> vehicles = Inputs.required(in.vehicles(), "vehicles");
                    if (vehicles.isEmpty()) throw new CoreValidationException("'vehicles' must not be empty.");
                    List<FieldChange> values = new ArrayList<>();
                    List<String> changed = new ArrayList<>();
                    for (RebalancingVehicle entry : vehicles) {
                        RebalancingVehicle v = Inputs.required(entry, "vehicles[]");
                        InvestmentVehicle vehicle = requireVehicle(client, Inputs.required(v.uuid(), "uuid"));
                        boolean used = Inputs.required(v.used(), "used");
                        if (taxonomy.getClassifications(vehicle).isEmpty()) {
                            throw new CoreValidationException("'" + vehicle.getName() + "' is not assigned in taxonomy '"
                                + taxonomy.getName() + "'.");
                        }
                        boolean before = taxonomy.isUsedForRebalancing(vehicle);
                        if (before == used) continue;
                        taxonomy.setUsedForRebalancing(vehicle, used);
                        changed.add(vehicle.getName());
                        values.add(FieldChange.of("usedForRebalancing", before, used));
                    }
                    RebalancingSet result = new RebalancingSet(taxonomy.getId(), changed.size());
                    if (changed.isEmpty()) {
                        return OpOutcome.unchanged(taxonomy.getId(), result, "Use for rebalancing unchanged in taxonomy '"
                            + taxonomy.getName() + "'").on(taxonomy.getName());
                    }
                    OpOutcome outcome = OpOutcome.changed(taxonomy.getId(), result, "Changed use for rebalancing of "
                        + String.join(", ", changed) + " in taxonomy '" + taxonomy.getName() + "'").withCount(changed.size());
                    return changed.size() == 1 ? outcome.on(changed.getFirst()).withValues(values)
                        : outcome.on(taxonomy.getName());
                }),
            Operation.of("category.reorder", "Set the order of the categories of one level.", CategoryReorderInput.class,
                "TAXONOMY_CATEGORIES_REORDERED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    Classification parent = parent(taxonomy, in.parentId());
                    List<Classification> before = ClientViews.children(parent);
                    List<String> ids = requireSameIds(in.ids(), before.stream().map(Classification::getId).toList(), "category");
                    List<Classification> next = ids.stream()
                        .map(id -> before.stream().filter(c -> id.equals(c.getId())).findFirst().orElseThrow()).toList();
                    if (next.equals(before)) {
                        return OpOutcome.unchanged(parent.getId(), state(taxonomy, null), "Order of categories unchanged in taxonomy '"
                            + taxonomy.getName() + "'").on(taxonomy.getName());
                    }
                    arrange(parent, next);
                    return ordered(taxonomy, parent, before);
                }),
            Operation.of("category.sort", "Sort the categories of a taxonomy by name or by value. The securities and "
                    + "accounts of a category follow after its sub-categories, sorted the same way.",
                CategorySortInput.class, "TAXONOMY_CATEGORIES_SORTED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    Classification parent = parent(taxonomy, in.parentId());
                    boolean recursive = in.recursive() == null || in.recursive();
                    List<Integer> ranks = ranks(parent);
                    List<Classification> before = ClientViews.children(parent);
                    CategorySorter sorter = Inputs.required(in.by(), "by") == SortBy.NAME ? CategorySorter.byName()
                        : CategorySorter.byValue(client);
                    sorter.sort(parent, recursive);
                    if (ranks.equals(ranks(parent))) {
                        return OpOutcome.unchanged(parent.getId(), state(taxonomy, null),
                            "Categories of taxonomy '" + taxonomy.getName() + "' already in this order").on(taxonomy.getName());
                    }
                    return ordered(taxonomy, parent, before);
                }),
            Operation.of("category.create", "Add a category to a taxonomy.", CategoryCreateInput.class,
                "TAXONOMY_CATEGORY_CREATED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    Classification parent = parent(taxonomy, in.parentId());
                    String name = Inputs.required(in.name(), "name");
                    requireUniqueSibling(parent, name, null);
                    String color = in.color() != null ? color(in.color())
                        : parent != taxonomy.getRoot() && parent.getColor() != null ? parent.getColor()
                        : generatedColor(parent.getChildren().size());
                    Classification category = new Classification(parent, UUID.randomUUID().toString(), name, color);
                    category.setNote(trimToNull(in.note()));
                    // PP desktop gives a new category what its siblings leave of 100% (TaxonomyNode#addChild).
                    category.setWeight(in.weight() != null ? weight(in.weight(), 0)
                        : Math.max(0, Classification.ONE_HUNDRED_PERCENT - parent.getChildrenWeight()));
                    category.setRank(Integer.MAX_VALUE);
                    parent.addChild(category);
                    place(parent, category, in.position());
                    CategoryState s = new CategoryState(taxonomy.getId(), info(taxonomy, category));
                    return OpOutcome.changed(category.getId(), s,
                        "Created category '" + s.category().path() + "' in taxonomy '" + taxonomy.getName() + "'").on(s.category().path());
                }),
            Operation.of("category.update", "Rename, recolour, re-weight, move or reorder a category. "
                    + "Omitted fields stay unchanged.",
                CategoryUpdateInput.class, "TAXONOMY_CATEGORY_UPDATED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    Classification category = requireCategory(taxonomy, in.id(), false);
                    Classification parent = category.getParent();
                    java.util.Map<String, Object> before = described(taxonomy, category);
                    if (in.parentId() != null) {
                        String pid = Inputs.required(in.parentId(), "parentId");
                        Classification target = pid.equals(taxonomy.getId()) ? taxonomy.getRoot()
                            : requireCategory(taxonomy, pid, true);
                        for (Classification c = target; c != null; c = c.getParent()) {
                            if (c == category) {
                                throw new CoreValidationException("Cannot move category '" + category.getName()
                                    + "' into itself or one of its sub-categories.");
                            }
                        }
                        if (target != parent) {
                            requireUniqueSibling(target, in.name() != null ? in.name().trim() : category.getName(), null);
                            parent.getChildren().remove(category);
                            target.addChild(category);
                            category.setParent(target);
                            category.setRank(Integer.MAX_VALUE);
                            arrange(parent, ClientViews.children(parent));
                            place(target, category, null);
                            parent = target;
                        }
                    }
                    if (in.name() != null) {
                        String name = Inputs.required(in.name(), "name");
                        requireUniqueSibling(parent, name, category);
                        category.setName(name);
                    }
                    if (in.color() != null) category.setColor(color(in.color()));
                    if (in.note() != null) category.setNote(trimToNull(in.note()));
                    if (in.weight() != null) category.setWeight(weight(in.weight(), 0));
                    if (in.position() != null) place(parent, category, in.position());
                    CategoryState s = new CategoryState(taxonomy.getId(), info(taxonomy, category));
                    return OpOutcome.changed(category.getId(), s,
                        "Updated category '" + s.category().path() + "' in taxonomy '" + taxonomy.getName() + "'").on(s.category().path())
                        .withValues(FieldChange.between(before, described(taxonomy, category)));
                }),
            Operation.of("category.delete", "Delete a category with its sub-categories; the securities and accounts "
                    + "in it become unassigned in this taxonomy.",
                CategoryDeleteInput.class, "TAXONOMY_CATEGORY_DELETED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    Classification category = requireCategory(taxonomy, in.id(), false);
                    List<Classification> subtree = subtree(category);
                    int assignments = subtree.stream().mapToInt(c -> c.getAssignments().size()).sum();
                    Classification parent = category.getParent();
                    parent.getChildren().remove(category);
                    arrange(parent, ClientViews.children(parent));
                    return OpOutcome.changed(category.getId(),
                        new CategoryDeleted(taxonomy.getId(), category.getId(), category.getName(), subtree.size(),
                            assignments),
                        "Deleted category '" + category.getName() + "' (" + subtree.size() + " categories, "
                            + assignments + " assignments) from taxonomy '" + taxonomy.getName() + "'").on(category.getName());
                }),
            Operation.of("taxonomy.assign", "Put securities and cash accounts into categories of one taxonomy. "
                    + "Each listed security/account gets exactly the given categories in this taxonomy.",
                AssignInput.class, "TAXONOMY_ASSIGNED",
                (client, in, ctx) -> {
                    Taxonomy taxonomy = requireTaxonomy(client, in.taxonomyId());
                    if (in.assignments() == null || in.assignments().isEmpty()) {
                        throw new CoreValidationException("'assignments' must not be empty.");
                    }
                    record Planned(InvestmentVehicle vehicle, List<Classification> categories, List<Integer> weights) {}
                    List<Planned> plan = new ArrayList<>();
                    Set<InvestmentVehicle> seen = new HashSet<>();
                    for (int i = 0; i < in.assignments().size(); i++) {
                        VehicleAssignment a = in.assignments().get(i);
                        String at = "assignments[" + i + "]";
                        if (a == null) throw new CoreValidationException(at + " must not be null.");
                        InvestmentVehicle vehicle = requireVehicle(client, Inputs.required(a.uuid(), at + ".uuid"));
                        if (!seen.add(vehicle)) {
                            throw new CoreValidationException(at + ": '" + vehicle.getName() + "' is listed twice.");
                        }
                        List<Classification> cats = new ArrayList<>();
                        List<Integer> weights = new ArrayList<>();
                        int sum = 0;
                        for (CategoryWeight cw : a.categories() == null ? List.<CategoryWeight>of() : a.categories()) {
                            if (cw == null) throw new CoreValidationException(at + ": category entry must not be null.");
                            Classification c = requireCategory(taxonomy, cw.categoryId(), false);
                            if (cats.contains(c)) {
                                throw new CoreValidationException(at + ": category '" + c.getName() + "' is listed twice.");
                            }
                            int w = cw.weight() != null ? weight(cw.weight(), 1) : Classification.ONE_HUNDRED_PERCENT;
                            sum += w;
                            cats.add(c);
                            weights.add(w);
                        }
                        if (sum > Classification.ONE_HUNDRED_PERCENT) {
                            throw new CoreValidationException(at + ": weights add up to " + sum + " (max "
                                + Classification.ONE_HUNDRED_PERCENT + ").");
                        }
                        plan.add(new Planned(vehicle, cats, weights));
                    }
                    int count = 0;
                    for (Planned p : plan) {
                        for (Classification c : subtree(taxonomy.getRoot())) {
                            for (Classification.Assignment as : new ArrayList<>(c.getAssignments())) {
                                if (as.getInvestmentVehicle() == p.vehicle()) c.removeAssignment(as);
                            }
                        }
                        for (int k = 0; k < p.categories().size(); k++) {
                            Classification c = p.categories().get(k);
                            Classification.Assignment as = new Classification.Assignment(p.vehicle(), p.weights().get(k));
                            as.setRank(c.getAssignments().size());
                            c.addAssignment(as);
                            count++;
                        }
                    }
                    return OpOutcome.changed(taxonomy.getId(), new Assigned(taxonomy.getId(), plan.size(), count),
                        "Assigned " + plan.size() + " security/account(s) in taxonomy '" + taxonomy.getName() + "'")
                        .on(taxonomy.getName()).withCount(plan.size());
                })
        );
    }

    static Taxonomy requireTaxonomy(Client client, String id) {
        String tid = Inputs.required(id, "taxonomyId");
        Taxonomy t = client.getTaxonomy(tid);
        if (t == null) throw new CoreNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND, java.util.Map.of("id", tid),
            "No taxonomy with id '" + tid + "' found.");
        return t;
    }

    private static Classification requireCategory(Taxonomy taxonomy, String id, boolean allowRoot) {
        String cid = Inputs.required(id, "category id");
        Classification c = taxonomy.getClassificationById(cid);
        if (c == null || (!allowRoot && c == taxonomy.getRoot())) {
            throw new CoreNotFoundException("No category with id '" + cid + "' in taxonomy '" + taxonomy.getName() + "'.");
        }
        return c;
    }

    private static InvestmentVehicle requireVehicle(Client client, String uuid) {
        for (Security s : client.getSecurities()) if (uuid.equals(s.getUUID())) return s;
        for (Account a : client.getAccounts()) if (uuid.equals(a.getUUID())) return a;
        throw new CoreNotFoundException("No security or cash account with uuid '" + uuid + "' found.");
    }

    private static void requireUniqueName(Client client, String name, Taxonomy self) {
        for (Taxonomy t : client.getTaxonomies()) {
            if (t != self && t.getName() != null && t.getName().trim().equalsIgnoreCase(name.trim())) {
                throw new CoreDuplicateException(ErrorCode.TAXONOMY_EXISTS, java.util.Map.of("name", t.getName()),
                    "A taxonomy named '" + t.getName() + "' already exists (" + t.getId() + ").");
            }
        }
    }

    private static void requireUniqueSibling(Classification parent, String name, Classification self) {
        for (Classification c : parent.getChildren()) {
            if (c != self && c.getName() != null && c.getName().trim().equalsIgnoreCase(name.trim())) {
                throw new CoreDuplicateException(ErrorCode.CATEGORY_EXISTS, java.util.Map.of("name", c.getName()),
                    "Category '" + c.getName() + "' already exists here (" + c.getId() + ").");
            }
        }
    }

    private static String color(String raw) {
        String c = raw.trim();
        if (!COLOR.matcher(c).matches()) throw new CoreValidationException("color must be #RRGGBB, got '" + raw + "'.");
        return c.toLowerCase(Locale.ROOT);
    }

    /** Deterministic, well-spread colours (golden angle), so preview and commit agree. */
    private static String generatedColor(int index) {
        float hue = (index * 137.508f) % 360f;
        return ColorConversion.toHex(hue, 0.55f, 0.85f);
    }

    private static int weight(int w, int min) {
        if (w < min || w > Classification.ONE_HUNDRED_PERCENT) {
            throw new CoreValidationException("weight must be between " + min + " and "
                + Classification.ONE_HUNDRED_PERCENT + ", got " + w + ".");
        }
        return w;
    }

    /** Moves {@code category} to {@code position} among its siblings (null = last) and renumbers ranks. */
    private static void place(Classification parent, Classification category, Integer position) {
        List<Classification> siblings = ClientViews.children(parent);
        siblings.remove(category);
        int at = position == null ? siblings.size() : position;
        if (at < 0 || at > siblings.size()) {
            throw new CoreValidationException("position must be between 0 and " + siblings.size() + ".");
        }
        siblings.add(at, category);
        arrange(parent, siblings);
    }

    /**
     * Puts the categories of {@code parent} in the given order. PP ranks categories and assignments of a level
     * together, so the assignments keep their places between them.
     */
    private static void arrange(Classification parent, List<Classification> order) {
        record Row(Classification category, Classification.Assignment assignment, int rank) {}
        List<Row> rows = new ArrayList<>();
        parent.getChildren().forEach(c -> rows.add(new Row(c, null, c.getRank())));
        parent.getAssignments().forEach(a -> rows.add(new Row(null, a, a.getRank())));
        rows.sort(Comparator.comparingInt(Row::rank));
        Iterator<Classification> next = order.iterator();
        for (int i = 0; i < rows.size(); i++) {
            Row row = rows.get(i);
            if (row.assignment() != null) row.assignment().setRank(i);
            else next.next().setRank(i);
        }
        parent.getChildren().sort(Comparator.comparingInt(Classification::getRank));
    }

    /** Ranks of everything below {@code node}, to tell whether sorting changed anything. */
    private static List<Integer> ranks(Classification node) {
        List<Integer> out = new ArrayList<>();
        node.getAssignments().forEach(a -> out.add(a.getRank()));
        node.getChildren().forEach(c -> {
            out.add(c.getRank());
            out.addAll(ranks(c));
        });
        return out;
    }

    private static OpOutcome ordered(Taxonomy taxonomy, Classification parent, List<Classification> before) {
        List<Classification> after = ClientViews.children(parent);
        String where = parent == taxonomy.getRoot() ? taxonomy.getName() : parent.getPathName(false);
        OpOutcome outcome = OpOutcome.changed(parent.getId(), state(taxonomy, null),
            "Reordered categories in '" + where + "' of taxonomy '" + taxonomy.getName() + "'").on(where);
        return after.equals(before) ? outcome : outcome.withValues(List.of(FieldChange.of("order",
            names(before, Classification::getName), names(after, Classification::getName))));
    }

    private static <T> String names(List<T> items, Function<T, String> name) {
        return items.stream().map(name).collect(Collectors.joining(", "));
    }

    private static List<String> requireSameIds(List<String> ids, List<String> existing, String kind) {
        Inputs.required(ids, "ids");
        if (ids.size() != existing.size() || new HashSet<>(ids).size() != ids.size()
            || !new HashSet<>(existing).containsAll(ids)) {
            throw new CoreValidationException("'ids' must list every " + kind + " exactly once.");
        }
        return ids;
    }

    private static Classification parent(Taxonomy taxonomy, String parentId) {
        return trimToNull(parentId) == null || parentId.equals(taxonomy.getId()) ? taxonomy.getRoot()
            : requireCategory(taxonomy, parentId, true);
    }

    /** The category and all its descendants, depth first in rank order. */
    private static List<Classification> subtree(Classification root) {
        List<Classification> out = new ArrayList<>();
        out.add(root);
        for (Classification c : ClientViews.children(root)) out.addAll(subtree(c));
        return out;
    }

    private static CategoryInfo info(Taxonomy taxonomy, Classification c) {
        Classification parent = c.getParent();
        return new CategoryInfo(c.getId(), parent == null || parent == taxonomy.getRoot() ? null : parent.getId(),
            c.getName(), c.getPathName(false), c.getColor(), c.getNote(), c.getWeight(), c.getAssignments().size());
    }

    private static TaxonomyState state(Taxonomy taxonomy, String template) {
        List<CategoryInfo> cats = new ArrayList<>();
        for (Classification c : subtree(taxonomy.getRoot())) {
            if (c != taxonomy.getRoot()) cats.add(info(taxonomy, c));
        }
        return new TaxonomyState(taxonomy.getId(), taxonomy.getName(), template, cats);
    }

    /** One assigned security or cash account of a category, weight 1..10000; {@code usedForRebalancing} holds for the whole taxonomy. */
    public record StructureAssignment(String uuid, String name, String kind, int weight, boolean usedForRebalancing) {}

    /** A category with its target weight (0..10000 of its parent), note, sub-categories and assignments. */
    public record StructureCategory(String id, String name, @dev.folio.core.model.Nullable String color,
                               @dev.folio.core.model.Nullable String note, int weight,
                               List<StructureCategory> children, List<StructureAssignment> assignments) {}

    /** A taxonomy as edited (not valued): its category tree and every assignment, held or not. */
    public record StructureTaxonomy(String id, String name, String rootId, List<StructureCategory> categories) {}

    public record TaxonomyStructure(String fileId, List<StructureTaxonomy> taxonomies) {}

    /** The editable structure of every taxonomy of the file (the classification mask reads this). */
    public static TaxonomyStructure describe(String fileId, Client client) {
        return new TaxonomyStructure(fileId, client.getTaxonomies().stream()
            .map(tx -> new StructureTaxonomy(tx.getId(), tx.getName(), tx.getRoot().getId(),
                ClientViews.children(tx.getRoot()).stream().map(c -> describe(tx, c)).toList()))
            .toList());
    }

    private static StructureCategory describe(Taxonomy taxonomy, Classification c) {
        List<StructureAssignment> assignments = c.getAssignments().stream()
            .map(a -> {
                InvestmentVehicle v = a.getInvestmentVehicle();
                return new StructureAssignment(v.getUUID(), v.getName(), v instanceof Security ? "SECURITY" : "ACCOUNT",
                    a.getWeight(), taxonomy.isUsedForRebalancing(v));
            })
            .sorted(Comparator.comparing(StructureAssignment::name, String.CASE_INSENSITIVE_ORDER))
            .toList();
        return new StructureCategory(c.getId(), c.getName(), c.getColor(), trimToNull(c.getNote()), c.getWeight(),
            ClientViews.children(c).stream().map(child -> describe(taxonomy, child)).toList(), assignments);
    }
}
