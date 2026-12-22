package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.JsonInputs;
import dev.folio.core.model.Nullable;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Attributable;
import name.abuchen.portfolio.model.AttributeType;
import name.abuchen.portfolio.model.Bookmark;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.LimitPrice;
import name.abuchen.portfolio.model.LimitPrice.RelationalOperator;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;

/** Custom attributes: attribute types (columns) and their values on securities, accounts, depots and plans. */
public final class AttributeOps {

    private AttributeOps() {}

    /** As PP writes a limit, but with a decimal point in every locale. */
    private static final Pattern LIMIT = Pattern.compile("\\s*(>=|<=|>|<)\\s*(\\d{1,10}(?:\\.\\d+)?)\\s*");

    /** The value kinds Folio can write (all of PP's but images), with PP's Java type and converter for each. */
    enum Kind {
        TEXT(String.class, AttributeType.StringConverter.class),
        NUMBER(Long.class, AttributeType.AmountPlainConverter.class),
        AMOUNT(Long.class, AttributeType.AmountConverter.class),
        PERCENT(Double.class, AttributeType.PercentConverter.class),
        PERCENT_PLAIN(Double.class, AttributeType.PercentPlainConverter.class),
        SHARES(Long.class, AttributeType.ShareConverter.class),
        PRICE(Long.class, AttributeType.QuoteConverter.class),
        LIMIT_PRICE(LimitPrice.class, AttributeType.LimitPriceConverter.class),
        DATE(LocalDate.class, AttributeType.DateConverter.class),
        BOOLEAN(Boolean.class, AttributeType.BooleanConverter.class),
        LINK(Bookmark.class, AttributeType.BookmarkConverter.class);

        final Class<?> type;
        final Class<? extends AttributeType.Converter> converter;

        Kind(Class<?> type, Class<? extends AttributeType.Converter> converter) {
            this.type = type;
            this.converter = converter;
        }

        static Kind of(AttributeType t) {
            Class<?> c = converterClass(t);
            for (Kind k : values()) if (k.converter == c && k.type == t.getType()) return k;
            return null;
        }
    }

    enum Target {
        SECURITY(Security.class), ACCOUNT(Account.class), DEPOT(Portfolio.class), PLAN(InvestmentPlan.class);

        final Class<? extends Attributable> type;

        Target(Class<? extends Attributable> type) {
            this.type = type;
        }

        static Target of(AttributeType t) {
            for (Target x : values()) if (x.type == t.getTarget()) return x;
            return null;
        }
    }

    public record TypeCreateInput(
        @Doc(value = "Name, unique per target (case-insensitive).", required = true) String name,
        @Doc("Short column label. Defaults to the name.") String columnLabel,
        @Doc(value = "What the attribute belongs to.", required = true,
            allowed = {"SECURITY", "ACCOUNT", "DEPOT", "PLAN"})
        String target,
        @Doc(value = "Value kind: TEXT (string), NUMBER (decimal, 2 places), AMOUNT (money, 2 places), PERCENT "
            + "(fraction: 0.05 = 5%), PERCENT_PLAIN (percentage without the sign: 5 = 5%), SHARES (decimal, 8 places), "
            + "PRICE (per share, 8 places), LIMIT_PRICE (string: >, >=, < or <= and a price, e.g. \">= 120.5\"), "
            + "DATE (YYYY-MM-DD), BOOLEAN, LINK (string: a URL or [label](URL)).", required = true,
            allowed = {"TEXT", "NUMBER", "AMOUNT", "PERCENT", "PERCENT_PLAIN", "SHARES", "PRICE", "LIMIT_PRICE", "DATE",
                "BOOLEAN", "LINK"})
        String kind
    ) {}

    public record TypeUpdateInput(
        @Doc(value = "Attribute type id.", required = true) String id,
        @Doc(value = "Target of the type; required when the id exists for several targets (PP's built-in logo).",
            allowed = {"SECURITY", "ACCOUNT", "DEPOT", "PLAN"}) String target,
        @Doc("New name.") String name,
        @Doc("New column label.") String columnLabel
    ) {}

    public record TypeDeleteInput(
        @Doc(value = "Attribute type id. Its values are removed everywhere.", required = true) String id,
        @Doc(value = "Target of the type; required when the id exists for several targets (PP's built-in logo).",
            allowed = {"SECURITY", "ACCOUNT", "DEPOT", "PLAN"}) String target
    ) {}

    public record SetInput(
        @Doc("UUID of the security, cash account or depot (or a $ref).") String uuid,
        @Doc("Name of a savings plan, instead of uuid.") String plan,
        @Doc(value = "Attribute type id -> value in the type's kind; null removes the value.", required = true)
        Map<String, JsonNode> values
    ) {}

    public record TypeState(String id, String name, @Nullable String columnLabel, @Nullable String target, @Nullable String kind,
                            boolean writable) {}

    public record EntityValues(String target, @Nullable String uuid, String name, Map<String, Object> values) {}

    /**
     * A limit price of a security against its latest price up to today: {@code reached} and {@code distance} (how far
     * the price has to move to the limit, as a ratio) as PP has them; {@code distance} is null without a price.
     */
    public record LimitState(String uuid, String typeId, String operator, double price, @Nullable Double distance,
                             boolean reached) {}

    public record AttributesReport(String fileId, List<TypeState> types, List<EntityValues> values,
                                   List<LimitState> limits) {}

    public record TypeDeleted(String id, String name, int valuesRemoved) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("attributeType.create", "Create a custom attribute (column) for securities, cash accounts, "
                    + "depots or savings plans.",
                TypeCreateInput.class, "ATTRIBUTE_TYPE_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    Target target = parse(Target.class, Inputs.required(in.target(), "target"), "target");
                    Kind kind = parse(Kind.class, Inputs.required(in.kind(), "kind"), "kind");
                    requireUnique(client, name, target, null);
                    AttributeType t = new AttributeType(UUID.randomUUID().toString());
                    t.setName(name);
                    t.setColumnLabel(trimToNull(in.columnLabel()) != null ? in.columnLabel().trim() : name);
                    t.setTarget(target.type);
                    t.setType(kind.type);
                    t.setConverter(kind.converter);
                    client.getSettings().addAttributeType(t);
                    TypeState s = state(t);
                    return OpOutcome.changed(t.getId(), s, "Created attribute '" + name + "' for " + target).on(name);
                }),
            Operation.of("attributeType.update", "Rename an attribute or change its column label. "
                    + "Kind and target cannot change.",
                TypeUpdateInput.class, "ATTRIBUTE_TYPE_UPDATED",
                (client, in, ctx) -> {
                    AttributeType t = requireType(client, in.id(), target(in.target()));
                    java.util.Map<String, Object> before = new java.util.LinkedHashMap<>();
                    before.put("name", t.getName());
                    before.put("columnLabel", t.getColumnLabel());
                    if (in.name() != null) {
                        String name = Inputs.required(in.name(), "name");
                        requireUnique(client, name, Target.of(t), t);
                        t.setName(name);
                    }
                    if (in.columnLabel() != null) t.setColumnLabel(Inputs.required(in.columnLabel(), "columnLabel"));
                    TypeState s = state(t);
                    java.util.Map<String, Object> after = new java.util.LinkedHashMap<>();
                    after.put("name", t.getName());
                    after.put("columnLabel", t.getColumnLabel());
                    return OpOutcome.changed(t.getId(), s, "Updated attribute '" + t.getName() + "'").on(t.getName())
                        .withValues(FieldChange.between(before, after));
                }),
            Operation.of("attributeType.delete", "Delete an attribute and all its values.", TypeDeleteInput.class,
                "ATTRIBUTE_TYPE_DELETED",
                (client, in, ctx) -> {
                    AttributeType t = requireType(client, in.id(), target(in.target()));
                    int removed = 0;
                    for (Attributable a : attributables(client)) {
                        if (a.getAttributes().exists(t)) {
                            a.getAttributes().remove(t);
                            removed++;
                        }
                    }
                    client.getSettings().removeAttributeType(t);
                    return OpOutcome.changed(t.getId(), new TypeDeleted(t.getId(), t.getName(), removed),
                        "Deleted attribute '" + t.getName() + "' (" + removed + " value(s))").on(t.getName());
                }),
            Operation.of("attributes.set", "Set or remove custom attribute values of one security, cash account, "
                    + "depot or savings plan. Other attributes stay unchanged.",
                SetInput.class, "ATTRIBUTES_SET",
                (client, in, ctx) -> {
                    if ((trimToNull(in.uuid()) == null) == (trimToNull(in.plan()) == null)) {
                        throw new CoreValidationException("Give exactly one of uuid or plan.");
                    }
                    Attributable owner = trimToNull(in.plan()) != null ? PlanOps.require(client, in.plan())
                        : owner(client, in.uuid().trim());
                    if (in.values() == null || in.values().isEmpty()) {
                        throw new CoreValidationException("values must not be empty.");
                    }
                    Map<AttributeType, Object> planned = new LinkedHashMap<>();
                    for (Map.Entry<String, JsonNode> e : in.values().entrySet()) {
                        AttributeType t = requireTypeFor(client, e.getKey(), targetOf(owner));
                        if (!t.supports(owner.getClass())) {
                            throw new CoreValidationException("Attribute '" + t.getName() + "' belongs to "
                                + Target.of(t) + ", not to " + targetOf(owner) + ".");
                        }
                        planned.put(t, value(t, e.getValue()));
                    }
                    List<FieldChange> values = new ArrayList<>();
                    for (Map.Entry<AttributeType, Object> e : planned.entrySet()) {
                        Object old = owner.getAttributes().get(e.getKey());
                        if (!java.util.Objects.equals(old, e.getValue())) {
                            String label = e.getKey().getName() + " = ";
                            values.add(FieldChange.of("attribute", old == null ? null : label + text(e.getKey(), old),
                                e.getValue() == null ? label + "—" : label + text(e.getKey(), e.getValue())));
                        }
                        if (e.getValue() == null) owner.getAttributes().remove(e.getKey());
                        else owner.getAttributes().put(e.getKey(), e.getValue());
                    }
                    EntityValues s = values(client, owner);
                    String id = owner instanceof InvestmentPlan p ? p.getName() : uuidOf(owner);
                    return OpOutcome.changed(id, s, "Set " + planned.size() + " attribute(s) on " + targetOf(owner)
                        + " '" + s.name() + "'").on(s.name()).withCount(planned.size()).withValues(values);
                })
        );
    }

    public static AttributesReport report(String fileId, Client client, LocalDate today) {
        List<TypeState> types = client.getSettings().getAttributeTypes().map(AttributeOps::state).toList();
        List<EntityValues> values = new ArrayList<>();
        for (Attributable a : attributables(client)) {
            if (!a.getAttributes().isEmpty()) {
                EntityValues v = values(client, a);
                if (!v.values().isEmpty()) values.add(v);
            }
        }
        return new AttributesReport(fileId, types, values, limits(client, today));
    }

    /** Every limit price of a security against its latest price up to {@code today}. */
    public static List<LimitState> limits(Client client, LocalDate today) {
        List<AttributeType> types = client.getSettings().getAttributeTypes()
            .filter(t -> Target.of(t) == Target.SECURITY && Kind.of(t) == Kind.LIMIT_PRICE).toList();
        List<LimitState> out = new ArrayList<>();
        for (Security s : client.getSecurities()) {
            for (AttributeType t : types) {
                if (!s.getAttributes().exists(t) || !(s.getAttributes().get(t) instanceof LimitPrice limit)) continue;
                SecurityPrice latest = s.getSecurityPrice(today);
                boolean priced = latest != null && latest.getValue() > 0;
                out.add(new LimitState(s.getUUID(), t.getId(), limit.getRelationalOperator().getOperatorString(),
                    limit.getValue() / Values.Quote.divider(),
                    priced ? limit.calculateRelativeDistance(latest.getValue()) : null,
                    priced && limit.isExceeded(latest)));
            }
        }
        return out;
    }

    private static List<Attributable> attributables(Client client) {
        List<Attributable> all = new ArrayList<>();
        all.addAll(client.getSecurities());
        all.addAll(client.getAccounts());
        all.addAll(client.getPortfolios());
        all.addAll(client.getPlans());
        return all;
    }

    private static Attributable owner(Client client, String uuid) {
        for (Security s : client.getSecurities()) if (uuid.equals(s.getUUID())) return s;
        for (Account a : client.getAccounts()) if (uuid.equals(a.getUUID())) return a;
        for (Portfolio p : client.getPortfolios()) if (uuid.equals(p.getUUID())) return p;
        throw new CoreNotFoundException("No security, cash account or depot with uuid '" + uuid + "' found.");
    }

    /** The type an attributes.set value means: the owner's one when the id is shared (logo), else the only one. */
    private static AttributeType requireTypeFor(Client client, String id, Target ownerTarget) {
        String tid = Inputs.required(id, "attribute type id");
        List<AttributeType> matches = client.getSettings().getAttributeTypes().filter(t -> tid.equals(t.getId())).toList();
        if (matches.size() > 1) return requireType(client, tid, ownerTarget);
        return requireType(client, tid, null);
    }

    private static Target target(String raw) {
        return trimToNull(raw) == null ? null : parse(Target.class, raw.trim(), "target");
    }

    /**
     * PP's built-in types share one id across targets (logo exists for securities, accounts, depots and plans),
     * so an id alone may be ambiguous (#302): then {@code target} picks one, and without it nothing is guessed.
     */
    private static AttributeType requireType(Client client, String id, Target target) {
        String tid = Inputs.required(id, "attribute type id");
        List<AttributeType> matches = client.getSettings().getAttributeTypes().filter(t -> tid.equals(t.getId())).toList();
        if (matches.isEmpty()) throw new CoreNotFoundException("No attribute type with id '" + tid + "' found.");
        if (target != null) {
            return matches.stream().filter(t -> Target.of(t) == target).findFirst()
                .orElseThrow(() -> new CoreNotFoundException("No attribute type with id '" + tid + "' for " + target
                    + " found."));
        }
        if (matches.size() > 1) {
            throw new CoreValidationException("Attribute type id '" + tid + "' exists for several targets ("
                + String.join(", ", matches.stream().map(t -> String.valueOf(Target.of(t))).toList())
                + "); pass target.");
        }
        return matches.get(0);
    }

    private static void requireUnique(Client client, String name, Target target, AttributeType self) {
        client.getSettings().getAttributeTypes()
            .filter(t -> t != self && Target.of(t) == target && t.getName() != null
                && t.getName().trim().equalsIgnoreCase(name.trim()))
            .findFirst()
            .ifPresent(t -> {
                throw new CoreDuplicateException("An attribute named '" + t.getName() + "' already exists for "
                    + target + " (" + t.getId() + ").");
            });
    }

    private static Object value(AttributeType t, JsonNode node) {
        if (node == null || node.isNull()) return null;
        Kind kind = Kind.of(t);
        if (kind == null) {
            throw new CoreValidationException("Attribute '" + t.getName() + "' has a kind Folio cannot write yet.");
        }
        String at = "value of '" + t.getName() + "' (" + kind + ")";
        switch (kind) {
            case TEXT -> {
                if (!node.isTextual()) throw new CoreValidationException(at + " must be a string.");
                return trimToNull(JsonInputs.requireStorable(node.asText(), at));
            }
            case BOOLEAN -> {
                if (!node.isBoolean()) throw new CoreValidationException(at + " must be true or false.");
                return node.booleanValue();
            }
            case DATE -> {
                try {
                    return LocalDate.parse(node.asText());
                } catch (DateTimeParseException e) {
                    throw new CoreValidationException(at + " must be YYYY-MM-DD.");
                }
            }
            case LIMIT_PRICE -> {
                Matcher m = LIMIT.matcher(node.isTextual() ? node.asText() : "");
                long price = m.matches() ? Values.Quote.factorize(Double.parseDouble(m.group(2))) : 0;
                if (price == 0) {
                    throw new CoreValidationException(at + " must be >, >=, < or <= and a price above 0, e.g. \">= 120.5\".");
                }
                return new LimitPrice(operator(m.group(1)), price);
            }
            case LINK -> {
                if (!node.isTextual()) throw new CoreValidationException(at + " must be a string.");
                String link = trimToNull(JsonInputs.requireStorable(node.asText(), at));
                try {
                    return link == null ? null : t.getConverter().fromString(link);
                } catch (IllegalArgumentException e) {
                    throw new CoreValidationException(ErrorCode.ATTRIBUTE_LINK_INVALID, Map.of("name", t.getName()),
                        at + " must be a URL or [label](URL).");
                }
            }
            default -> {
                if (!node.isNumber()) throw new CoreValidationException(at + " must be a number.");
                double d = node.doubleValue();
                return switch (kind) {
                    case NUMBER -> Values.AmountPlain.factorize(d);
                    case AMOUNT -> Values.Amount.factorize(d);
                    case SHARES -> Values.Share.factorize(d);
                    case PRICE -> Values.Quote.factorize(d);
                    default -> d;
                };
            }
        }
    }

    private static RelationalOperator operator(String sign) {
        for (RelationalOperator o : RelationalOperator.values()) if (o.getOperatorString().equals(sign)) return o;
        throw new IllegalArgumentException(sign);
    }

    private static Object read(AttributeType t, Object v) {
        Kind kind = Kind.of(t);
        if (v == null || kind == null) return v == null ? null : String.valueOf(v);
        return switch (kind) {
            case NUMBER -> ((Long) v) / Values.AmountPlain.divider();
            case AMOUNT -> ((Long) v) / Values.Amount.divider();
            case SHARES -> ((Long) v) / Values.Share.divider();
            case PRICE -> ((Long) v) / Values.Quote.divider();
            case LIMIT_PRICE -> ((LimitPrice) v).getRelationalOperator().getOperatorString() + " "
                + plain(((LimitPrice) v).getValue() / Values.Quote.divider());
            case LINK -> t.getConverter().toString(v);
            case DATE -> v.toString();
            default -> v;
        };
    }

    /** For the activity log: numbers without exponent, a fraction as a percentage. */
    private static String text(AttributeType t, Object v) {
        Object value = read(t, v);
        if (Kind.of(t) == Kind.PERCENT) return plain(Math.round((Double) value * 1e8) / 1e6) + " %";
        if (Kind.of(t) == Kind.PERCENT_PLAIN) return plain((Double) value) + " %";
        return value instanceof Double d ? plain(d) : String.valueOf(value);
    }

    private static String plain(double d) {
        return java.math.BigDecimal.valueOf(d).stripTrailingZeros().toPlainString();
    }

    private static EntityValues values(Client client, Attributable a) {
        Map<String, Object> out = new LinkedHashMap<>();
        client.getSettings().getAttributeTypes().forEach(t -> {
            if (a.getAttributes().exists(t)) {
                Object v = a.getAttributes().get(t);
                if (v != null) out.put(t.getId(), read(t, v));
            }
        });
        String name = a instanceof InvestmentPlan p ? p.getName()
            : a instanceof Security s ? s.getName()
            : a instanceof Account acc ? acc.getName()
            : ((Portfolio) a).getName();
        return new EntityValues(targetOf(a).name(), a instanceof InvestmentPlan ? null : uuidOf(a), name, out);
    }

    private static Target targetOf(Attributable a) {
        if (a instanceof Security) return Target.SECURITY;
        if (a instanceof Account) return Target.ACCOUNT;
        if (a instanceof Portfolio) return Target.DEPOT;
        return Target.PLAN;
    }

    private static String uuidOf(Attributable a) {
        if (a instanceof Security s) return s.getUUID();
        if (a instanceof Account acc) return acc.getUUID();
        if (a instanceof Portfolio p) return p.getUUID();
        return null;
    }

    private static TypeState state(AttributeType t) {
        Kind kind = Kind.of(t);
        Target target = Target.of(t);
        Class<?> conv = converterClass(t);
        return new TypeState(t.getId(), t.getName(), t.getColumnLabel(), target != null ? target.name() : null,
            kind != null ? kind.name() : (conv != null ? conv.getSimpleName() : null),
            kind != null && target != null);
    }

    private static Class<?> converterClass(AttributeType t) {
        try {
            AttributeType.Converter c = t.getConverter();
            return c != null ? c.getClass() : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static <E extends Enum<E>> E parse(Class<E> type, String raw, String field) {
        try {
            return Enum.valueOf(type, raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new CoreValidationException("Unknown " + field + " '" + raw + "'.");
        }
    }
}
