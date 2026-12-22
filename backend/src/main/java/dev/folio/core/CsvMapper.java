package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.model.CsvModels.CsvColumn;
import dev.folio.core.model.CsvModels.CsvField;
import dev.folio.core.model.CsvModels.CsvLayout;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.CsvModels.CsvMappingColumn;
import dev.folio.core.model.CsvModels.CsvMappingType;
import dev.folio.core.model.CsvModels.CsvTemplate;
import dev.folio.core.model.CsvModels.CsvTypeValue;
import dev.folio.core.model.ImportModels.ImportProblem;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.datatransfer.csv.CSVExtractor;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.CurrencyUnit;
import name.abuchen.portfolio.util.Isin;

/**
 * Sets up PP's CSV importer for a file: what kind of rows it has, what every column is and what the values of the
 * type column mean. PP leaves this to its user, after matching the names of its own exports; here names in every
 * language of PP count, then what brokers call the columns, then the values.
 */
final class CsvMapper {

    static final String ACCOUNT_TRANSACTIONS = "account-transaction";
    static final String DEPOT_TRANSACTIONS = "portfolio-transaction";

    private static final int SAMPLES = 3;
    /** A column with more different values is no type column. */
    private static final int MAX_TYPES = 60;
    private static final Set<String> CURRENCY_FIELDS = Set.of("currency", "currencyGross");
    private static final Set<String> SECURITY_FIELDS = Set.of("isin", "wkn", "ticker", "name");

    /** Where the clean copy of the file goes, in UTF-8: PP reads files only. */
    interface TempFile {
        Path write(String text) throws IOException;
    }

    /** The importer, ready for {@code createItems}, and how the file is read. */
    record Setup(CSVImporter importer, CsvLayout layout, List<Integer> rowLines, List<ImportProblem> refused) {

        /** What is left out of the file and why, in the order of its lines. */
        List<ImportProblem> problems(List<Exception> errors) {
            return Stream.concat(errors.stream().map(e -> ImportProblems.ofCsv(e, importer, rowLines)), refused.stream())
                .sorted(Comparator.comparing(ImportProblem::line, Comparator.nullsFirst(Comparator.naturalOrder()))).toList();
        }
    }

    /** A field for a column. {@code guessed}: nobody said so, and it is not PP's own name for it. */
    private record Choice(String field, String format, boolean guessed) {}

    private final Client client;
    private final CsvTable.Source source;
    private final List<CsvTemplate> templates;
    private final Character decimalOverride;
    private final Character decimalHint;

    CsvMapper(Client client, byte[] bytes, List<CsvTemplate> templates, Character decimalOverride, Character decimalHint) {
        this.client = client;
        this.source = new CsvTable.Source(bytes);
        this.templates = templates;
        this.decimalOverride = decimalOverride;
        this.decimalHint = decimalHint;
    }

    /** Whether a saved template fits the file. */
    boolean hasTemplate(List<CsvTemplate> among) {
        return fitting(among) != null;
    }

    /**
     * @param mapping   what the caller decided, or null
     * @param requested a template chosen by name, or null: any of {@code templates} that fits
     */
    Setup setUp(TempFile file, CsvMapping mapping, CsvTemplate requested) throws IOException {
        CsvTemplate template = mapping != null ? null : fitting(requested != null ? List.of(requested) : templates);
        // A chosen template that does not fit still says what the rows are.
        CsvMapping wanted = mapping != null ? mapping : template != null ? template.mapping()
            : requested != null ? new CsvMapping(requested.mapping().kind(), null, null, null, null, null)
            : new CsvMapping(null, null, null, null, null, null);
        CsvTable table = template != null ? tableOf(template) : read(delimiterOf(wanted), wanted.skipLines(), wanted.header());

        CSVImporter importer = new CSVImporter(client, file.write(table.toCsv()).toFile());
        importer.setDelimiter(table.delimiter());
        importer.setFirstLineHeader(table.header());
        importer.processFile(true);

        String kind = wanted.kind() != null ? wanted.kind() : kindOf(table);
        importer.setExtractor(importer.getExtractorByCode(kind)
            .orElseThrow(() -> new CoreValidationException("Unknown kind of CSV file: " + kind)));
        List<Choice> choices = wanted.columns() != null ? chosen(table, wanted.columns()) : detected(table, importer.getExtractor());
        return apply(importer, table, choices, wanted, template);
    }

    private CsvTable read(Character delimiter, Integer skipLines, Boolean header) {
        return CsvTable.read(source, delimiter, skipLines, header, line -> (int) line.stream().filter(CsvNames::isKnown).count());
    }

    private static Character delimiterOf(CsvMapping mapping) {
        String delimiter = mapping.delimiter();
        if (delimiter == null || delimiter.isEmpty()) return null;
        if (delimiter.length() != 1 || !CsvTable.DELIMITERS.contains(delimiter.charAt(0))) {
            throw new CoreValidationException("The delimiter must be one of , ; | or the tab character.");
        }
        return delimiter.charAt(0);
    }

    // ---- templates

    /** The template with the most columns in the file's header. */
    private CsvTemplate fitting(List<CsvTemplate> among) {
        return among.stream().filter(t -> tableOf(t) != null)
            .max(Comparator.comparingLong(t -> named(t).size())).orElse(null);
    }

    private static Set<String> named(CsvTemplate template) {
        return template.mapping().columns() == null ? Set.of() : template.mapping().columns().stream()
            .filter(c -> c.field() != null && c.name() != null).map(c -> CsvNames.normalized(c.name())).collect(Collectors.toSet());
    }

    /** The file read with the template's separator, from the line that has all its columns; null if none does. */
    private CsvTable tableOf(CsvTemplate template) {
        if (Boolean.FALSE.equals(template.mapping().header())) return null;
        Set<String> names = named(template);
        if (names.isEmpty()) return null;
        CsvTable table = CsvTable.read(source, delimiterOf(template.mapping()), null, true, line -> {
            Set<String> there = new HashSet<>();
            line.forEach(name -> there.add(CsvNames.normalized(name)));
            return there.containsAll(names) ? names.size() + 1 : 0;
        });
        Set<String> there = table.names().stream().map(CsvNames::normalized).collect(Collectors.toSet());
        return there.containsAll(names) ? table : null;
    }

    // ---- columns

    private static List<Choice> chosen(CsvTable table, List<CsvMappingColumn> wanted) {
        List<Choice> choices = new ArrayList<>();
        for (int i = 0; i < table.names().size(); i++) {
            int index = i;
            String name = CsvNames.normalized(table.names().get(i));
            List<CsvMappingColumn> same = wanted.stream()
                .filter(c -> table.header() && c.name() != null ? CsvNames.normalized(c.name()).equals(name) : c.index() == index).toList();
            CsvMappingColumn column = same.stream().filter(c -> c.index() == index).findFirst()
                // The bank moved the column: its name still tells, unless an earlier one has it too.
                .orElse(same.isEmpty() || table.names().subList(0, i).stream().anyMatch(n -> CsvNames.normalized(n).equals(name))
                    ? null : same.getFirst());
            choices.add(column == null || trimToNull(column.field()) == null ? null : new Choice(column.field(), column.format(), false));
        }
        // One field, one column. PP takes the last one, too.
        Set<String> taken = new HashSet<>();
        for (int i = choices.size() - 1; i >= 0; i--) {
            if (choices.get(i) != null && !taken.add(choices.get(i).field())) choices.set(i, null);
        }
        return choices;
    }

    private static List<Choice> detected(CsvTable table, CSVExtractor extractor) {
        int width = table.names().size();
        Choice[] choices = new Choice[width];
        Set<String> open = extractor.getFields().stream().map(CSVImporter.Field::getCode).collect(Collectors.toCollection(HashSet::new));
        for (int i = 0; i < width; i++) {
            String field = CsvNames.field(table.names().get(i));
            if (field != null && open.remove(field)) choices[i] = new Choice(field, null, false);
        }
        for (CSVImporter.Field field : extractor.getFields()) {
            if (!open.contains(field.getCode())) continue;
            int best = -1;
            int bestRank = Integer.MAX_VALUE;
            for (int i = 0; i < width; i++) {
                int rank = CsvNames.guess(field.getCode(), table.names().get(i));
                if (choices[i] == null && rank >= 0 && rank < bestRank) {
                    best = i;
                    bestRank = rank;
                }
            }
            if (best >= 0 && open.remove(field.getCode())) choices[best] = new Choice(field.getCode(), null, true);
        }
        for (int i = 0; i < width; i++) {
            if (choices[i] != null) continue;
            String field = byValues(table.values(i), extractor.getCode(), open);
            if (field != null && open.remove(field)) choices[i] = new Choice(field, null, true);
        }
        return new ArrayList<>(java.util.Arrays.asList(choices));
    }

    /** A field the values speak for by themselves. An amount never does: it may be a price, a balance, a fee. */
    private static String byValues(List<String> values, String kind, Set<String> open) {
        if (values.isEmpty()) return null;
        if (open.contains("isin") && values.stream().allMatch(Isin::isValid)) return "isin";
        if (open.contains("currency") && values.stream().allMatch(v -> v.length() == 3 && CurrencyUnit.getInstance(v) != null)) return "currency";
        if (open.contains("type") && values.stream().allMatch(v -> typeOf(kind, v) != null)) return "type";
        if (open.contains("date") && values.stream().allMatch(CsvDates::isDate)) return "date";
        return null;
    }

    private static String typeOf(String kind, String value) {
        String type = CsvNames.type(kind, value);
        return type != null ? type : CsvNames.guessType(kind, value);
    }

    /** Rows of a depot only if the types say so: deliveries are nothing a cash account has. */
    private static String kindOf(CsvTable table) {
        int account = 0;
        int depot = 0;
        for (int i = 0; i < table.names().size(); i++) {
            String name = table.names().get(i);
            if (!"type".equals(CsvNames.field(name)) && CsvNames.guess("type", name) < 0) continue;
            for (String value : table.values(i)) {
                if (typeOf(ACCOUNT_TRANSACTIONS, value) != null) account++;
                if (typeOf(DEPOT_TRANSACTIONS, value) != null) depot++;
            }
        }
        return depot > account ? DEPOT_TRANSACTIONS : ACCOUNT_TRANSACTIONS;
    }

    // ---- PP's importer

    private Setup apply(CSVImporter importer, CsvTable table, List<Choice> choices, CsvMapping wanted, CsvTemplate template) {
        CSVExtractor extractor = importer.getExtractor();
        CSVImporter.Column[] columns = importer.getColumns();
        int width = Math.min(columns.length, choices.size());
        for (int i = 0; i < columns.length; i++) {
            CSVImporter.Field field = i < width && choices.get(i) != null ? extractor.getField(choices.get(i).field()) : null;
            if (field == null && i < width && choices.get(i) != null && wanted.columns() != null && template == null) {
                throw new CoreValidationException("Unknown CSV field: " + choices.get(i).field());
            }
            columns[i].setField(field);
            if (field != null) columns[i].setFormat(field.guessFormat(client, null));
        }
        CsvNumberFormat.apply(importer, decimalOverride, decimalHint);

        List<CsvColumn> described = new ArrayList<>();
        List<CsvTypeValue> types = List.of();
        boolean sure = true;
        for (int i = 0; i < width; i++) {
            CSVImporter.Column column = columns[i];
            List<String> values = table.values(i);
            String wish = choices.get(i) == null ? null : trimToNull(choices.get(i).format());
            List<String> formats = List.of();
            if (column.getField() instanceof CSVImporter.DateField) {
                formats = CsvDates.readings(values);
                CSVImporter.FieldFormat format = wish != null ? CsvDates.strict(wish) : null;
                if (wish != null && format == null) throw new CoreValidationException("Unknown date format: " + wish);
                if (format == null) format = CsvDates.strict(formats.isEmpty() ? "yyyy-MM-dd" : formats.getFirst());
                column.setFormat(format);
                sure &= wish != null || formats.size() <= 1;
            } else if (column.getField() instanceof CSVImporter.AmountField) {
                CSVImporter.FieldFormat format = wish != null ? CsvNumberFormat.format(wish) : column.getFormat();
                if (format == null) throw new CoreValidationException("Unknown amount format: " + wish);
                column.setFormat(format);
            } else if (column.getField() instanceof CSVImporter.EnumField<?> field) {
                types = types(extractor.getCode(), values, wanted.types(), wish == null ? null : field.textToFormat(wish));
                column.setFormat(typeFormat(field, types));
            }
            boolean guessed = column.getField() != null && choices.get(i).guessed();
            sure &= !guessed;
            described.add(new CsvColumn(i, table.names().get(i).trim(), column.getField() == null ? null : column.getField().getCode(),
                formatCode(column), wish != null && formatCode(column) != null, guessed, formats, values.stream().distinct().limit(SAMPLES).toList()));
        }

        Set<String> used = described.stream().map(CsvColumn::field).filter(Objects::nonNull).collect(Collectors.toSet());
        List<CsvField> fields = extractor.getFields().stream().map(f -> new CsvField(f.getCode(), !f.isOptional())).toList();
        List<String> missing = fields.stream().filter(CsvField::required).map(CsvField::code).filter(code -> !used.contains(code)).toList();
        Set<String> decided = wanted.types() == null ? Set.of()
            : wanted.types().stream().map(t -> t.value().trim()).collect(Collectors.toSet());
        boolean typesKnown = types.stream().allMatch(t -> decided.contains(t.value()) || t.type() != null && !t.guessed());
        // Without a type PP takes money in for a dividend as soon as there is a security: nobody means that.
        boolean typeNeeded = !used.contains("type") && wanted.columns() == null && used.stream().anyMatch(SECURITY_FIELDS::contains);
        CsvLayout layout = new CsvLayout(template == null ? null : template.name(), extractor.getCode(),
            String.valueOf(table.delimiter()), table.skipLines(), table.header(), described, types, fields, missing,
            sure && missing.isEmpty() && typesKnown && !typeNeeded);
        List<ImportProblem> refused = new ArrayList<>(table.unreadable().stream().map(ImportProblems::ofQuotes).toList());
        List<Integer> rowLines = missing.isEmpty() ? withKnownCurrencies(importer, table.rowLines(), refused) : table.rowLines();
        return new Setup(importer, layout, rowLines, refused);
    }

    /** PP takes the base currency for a currency it does not know. Such a row is left out instead; an empty cell is fine. */
    private static List<Integer> withKnownCurrencies(CSVImporter importer, List<Integer> rowLines, List<ImportProblem> refused) {
        List<CSVImporter.Column> currencies = java.util.Arrays.stream(importer.getColumns())
            .filter(c -> c.getField() != null && CURRENCY_FIELDS.contains(c.getField().getCode())).toList();
        List<String[]> rows = importer.getRawValues();
        List<String[]> known = new ArrayList<>();
        List<Integer> lines = new ArrayList<>();
        for (int i = 0; i < rows.size(); i++) {
            String[] row = rows.get(i);
            CSVImporter.Column unknown = currencies.stream().filter(c -> {
                String value = trimToNull(row[c.getColumnIndex()]);
                return value != null && CurrencyUnit.getInstance(value) == null;
            }).findFirst().orElse(null);
            if (unknown == null) {
                known.add(row);
                lines.add(rowLines.get(i));
            } else {
                refused.add(ImportProblems.ofCurrency(rowLines.get(i), unknown.getField().getCode(), row[unknown.getColumnIndex()].trim()));
            }
        }
        if (known.size() < rows.size()) {
            rows.clear();
            rows.addAll(known);
        }
        return lines;
    }

    /** Only the formats a caller can set: a type column has its values instead. */
    private static String formatCode(CSVImporter.Column column) {
        return column.getField() instanceof CSVImporter.DateField || column.getField() instanceof CSVImporter.AmountField
            ? column.getFormat().getCode() : null;
    }

    private static List<CsvTypeValue> types(String kind, List<String> values, List<CsvMappingType> decided, CSVImporter.FieldFormat patterns) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        values.forEach(value -> counts.merge(value, 1, Integer::sum));
        Map<String, CsvMappingType> chosen = new HashMap<>();
        if (decided != null) decided.forEach(type -> chosen.put(type.value().trim(), type));
        return counts.entrySet().stream()
            .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
            .limit(MAX_TYPES)
            .map(e -> {
                String value = e.getKey();
                if (chosen.containsKey(value)) return new CsvTypeValue(value, e.getValue(), trimToNull(chosen.get(value).type()), false);
                String type = patterns == null ? null : matched(patterns, value);
                if (type == null) type = CsvNames.type(kind, value);
                return type != null ? new CsvTypeValue(value, e.getValue(), type, false)
                    : new CsvTypeValue(value, e.getValue(), CsvNames.guessType(kind, value), true);
            })
            .toList();
    }

    private static String matched(CSVImporter.FieldFormat patterns, String value) {
        Object type = patterns.getFormat().parseObject(value, new java.text.ParsePosition(0));
        return type instanceof Enum<?> constant ? constant.name() : null;
    }

    /** PP finds a type by a pattern each; these take exactly the values decided on. */
    private static <M extends Enum<M>> CSVImporter.FieldFormat typeFormat(CSVImporter.EnumField<M> field, List<CsvTypeValue> types) {
        CSVImporter.EnumMapFormat<M> format = new CSVImporter.EnumMapFormat<>(field.getEnumType());
        for (M constant : field.getEnumType().getEnumConstants()) {
            String values = types.stream().filter(t -> constant.name().equals(t.type())).map(t -> Pattern.quote(t.value()))
                .collect(Collectors.joining("|"));
            // "$^" is in no value.
            format.map().put(constant, values.isEmpty() ? "$^" : "^(?:" + values + ")$");
        }
        for (CsvTypeValue type : types) {
            if (type.type() != null && format.map().keySet().stream().noneMatch(constant -> constant.name().equals(type.type()))) {
                throw new CoreValidationException("Unknown booking type for this kind of CSV file: " + type.type());
            }
        }
        return new CSVImporter.FieldFormat(null, format);
    }
}
