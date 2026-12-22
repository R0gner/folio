package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.model.ImportModels.*;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.Set;
import java.util.stream.IntStream;
import name.abuchen.portfolio.datatransfer.Extractor;
import name.abuchen.portfolio.datatransfer.ImportAction;
import name.abuchen.portfolio.datatransfer.SecurityCache;
import name.abuchen.portfolio.datatransfer.actions.CheckCurrenciesAction;
import name.abuchen.portfolio.datatransfer.actions.CheckSecurityRelatedValuesAction;
import name.abuchen.portfolio.datatransfer.actions.CheckTransactionDateAction;
import name.abuchen.portfolio.datatransfer.actions.CheckValidTypesAction;
import name.abuchen.portfolio.datatransfer.actions.DetectDuplicatesAction;
import name.abuchen.portfolio.datatransfer.actions.InsertAction;
import name.abuchen.portfolio.datatransfer.csv.CSVConfig;
import name.abuchen.portfolio.datatransfer.csv.CSVConfigManager;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;
import name.abuchen.portfolio.datatransfer.pdf.PDFImportAssistant;
import name.abuchen.portfolio.datatransfer.traderepublic.TradeRepublicCSVExtractor;
import name.abuchen.portfolio.datatransfer.xtb.XTBCSVExtractor;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.Annotated;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.PortfolioTransferEntry;
import name.abuchen.portfolio.model.CrossEntry;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Isolated core adapter over Portfolio Performance's native PDFImportAssistant,
 * CSVImporter, TradeRepublicCSVExtractor, XTBCSVExtractor, DetectDuplicatesAction, and InsertAction.
 */
public class PortfolioImportAdapter {

    private static final Logger LOG = LoggerFactory.getLogger(PortfolioImportAdapter.class);

    /** CSV presets Folio handles itself; any other preset names a PP built-in CSV configuration. */
    private static final List<String> OWN_PRESETS = List.of("auto", "generic", "traderepublic", "xtb");

    /**
     * @param onFile called once per document as soon as it is analyzed (from worker threads, in
     *               completion order), with the same summary the result later lists for it
     */
    public ImportCoreResult importPdf(Client client, List<UploadedFile> uploads, ImportOptions options,
                                      Consumer<ImportFileProgress> onFile) throws IOException {
        if (uploads == null || uploads.isEmpty()) {
            throw new CoreValidationException("At least one PDF file is required.");
        }
        long started = System.nanoTime();
        Path tmpDir = Files.createTempDirectory("folio-pdf-import-");
        try {
            int total = uploads.size();
            List<Path> pdfs = new ArrayList<>();
            List<String> names = new ArrayList<>();
            List<String> documents = new ArrayList<>();
            // A byte-identical copy of an earlier document in the same batch (picked twice under two names)
            // is the same booking for sure: its items are marked and never booked.
            Map<String, String> firstByContent = new HashMap<>();
            List<String> copyOf = new ArrayList<>();
            for (int i = 0; i < total; i++) {
                UploadedFile u = uploads.get(i);
                String safeName = sanitizeFilename(u.filename(), "upload-" + i + ".pdf");
                Path pdf = tmpDir.resolve(i + "-" + safeName);
                Files.write(pdf, u.bytes());
                pdfs.add(pdf);
                names.add(safeName);
                String hash = sha256(u.bytes());
                String earlier = firstByContent.putIfAbsent(hash, safeName);
                copyOf.add(earlier);
                documents.add(documentId(hash, earlier == null ? 0 : i));
            }
            // Each document gets its own assistant (PP post-processing never merges across files, so
            // every file keeps its own result). Building one instantiates every bank extractor and
            // dominates the time, so documents run in parallel; they only read the client.
            // Counting and reporting under one lock keeps progress.done increasing in the order lines go out.
            Object progressLock = new Object();
            int[] done = {0};
            List<FileExtraction> perFile = IntStream.range(0, total).parallel()
                .mapToObj(i -> {
                    FileExtraction result = extractFile(client, pdfs.get(i), names.get(i), documents.get(i));
                    synchronized (progressLock) {
                        onFile.accept(new ImportFileProgress(i, ++done[0], total, result.summary()));
                    }
                    return result;
                })
                .toList();
            LOG.info("PDF import: extracted {} file(s) in {} ms", total, (System.nanoTime() - started) / 1_000_000);

            List<ImportedFileSummary> fileSummaries = new ArrayList<>();
            List<ExtractedRecord> allItems = new ArrayList<>();
            for (int i = 0; i < total; i++) {
                FileExtraction file = perFile.get(i);
                fileSummaries.add(file.summary());
                for (ExtractedRecord rec : file.records()) {
                    allItems.add(rec.of(documents.get(i), copyOf.get(i)));
                }
            }
            shareNewSecurities(client, allItems);
            return evaluateAndApply(client, allItems, fileSummaries, options);
        } finally {
            deleteRecursively(tmpDir);
        }
    }

    private record FileExtraction(ImportedFileSummary summary, List<ExtractedRecord> records) {}

    private static FileExtraction extractFile(Client client, Path pdf, String name, String document) {
        File txt = pdf.resolveSibling(pdf.getFileName() + ".txt").toFile();
        Map<File, List<Exception>> errors = new HashMap<>();
        Map<Extractor, List<Extractor.Item>> items;
        try {
            items = extractPdf(client, pdf, txt.toPath(), errors);
        } catch (IOException | RuntimeException | LinkageError e) {
            // Contain parser/extractor bugs per file so one odd document never fails the whole batch.
            errors.put(txt, List.of(new UnreadableException("PDF could not be read: " + ImportProblems.describe(e), e)));
            items = Map.of();
        }
        List<ExtractedRecord> records = new ArrayList<>();
        String label = null;
        int count = 0;
        // PP's map has no order of its own; the items' ids count on a fixed one.
        List<Map.Entry<Extractor, List<Extractor.Item>>> byExtractor = items.entrySet().stream()
            .sorted(Comparator.comparing(e -> e.getKey().getLabel()))
            .toList();
        for (Map.Entry<Extractor, List<Extractor.Item>> entry : byExtractor) {
            for (Extractor.Item item : entry.getValue()) {
                String source = item.getSource();
                boolean own = txt.getName().equals(source) || name.equals(source);
                if (own) {
                    if (!(item instanceof Extractor.SecurityItem)) count++;
                    if (label == null) label = entry.getKey().getLabel();
                    // PP stores the name of the file it read; here that is a temporary text file.
                    if (item.getSubject() instanceof Transaction tx) tx.setSource(name);
                    else if (item.getSubject() instanceof CrossEntry cross) cross.setSource(name);
                }
                records.add(new ExtractedRecord(own ? name : source != null ? source : "document.pdf", item));
            }
        }
        List<ImportProblem> problems = summarizePdfErrors(errors.getOrDefault(txt, List.of()));
        return new FileExtraction(new ImportedFileSummary(document, name, label, null, count, problems), records);
    }

    /**
     * PP's PDFInputFile.convertPDFtoText() calls PDFBox3Adapter.getPDFBoxVersion(), which dereferences
     * FrameworkUtil.getBundle(..) and NPEs outside OSGi. So we extract the text ourselves and hand PP a
     * ".txt" input: its native text-file path runs the same extractors on the same sanitized text.
     * If no extractor matches, retry once without invisible (render mode 3) text: OCR/"VDI" layers that
     * some Android apps add on top of broker PDFs otherwise interleave every glyph twice.
     */
    private static Map<Extractor, List<Extractor.Item>> extractPdf(Client client, Path pdf, Path txt,
                                                                Map<File, List<Exception>> errorsByFile) throws IOException {
        String text = PdfTextExtractor.extract(pdf.toFile(), false);
        Map<Extractor, List<Extractor.Item>> items = runPdfAssistant(client, txt, text, errorsByFile);
        if (items.isEmpty()) {
            String visibleText = PdfTextExtractor.extract(pdf.toFile(), true);
            if (!visibleText.equals(text)) {
                Map<File, List<Exception>> retryErrors = new HashMap<>();
                Map<Extractor, List<Extractor.Item>> retry = runPdfAssistant(client, txt, visibleText, retryErrors);
                if (!retry.isEmpty()) {
                    errorsByFile.remove(txt.toFile());
                    items = retry;
                }
            }
        }
        return items;
    }

    private static Map<Extractor, List<Extractor.Item>> runPdfAssistant(Client client, Path txt, String text,
                                                                     Map<File, List<Exception>> errors) throws IOException {
        Files.writeString(txt, text, StandardCharsets.UTF_8);
        Map<Extractor, List<Extractor.Item>> result =
            new PDFImportAssistant(client, List.of(txt.toFile())).run(new NullProgressMonitor(), errors);
        result.values().removeIf(List::isEmpty);
        return result;
    }

    public ImportCoreResult importCsv(Client client, UploadedFile upload, String preset,
                                      String numberFormat, String language,
                                      ImportOptions options) throws IOException {
        if (upload == null || upload.bytes() == null || upload.bytes().length == 0) {
            throw new CoreValidationException(ErrorCode.CSV_EMPTY, Map.of(), "A non-empty CSV file is required.");
        }
        Character decimalOverride = CsvNumberFormat.parseOverride(numberFormat);
        String normPreset = (preset == null || preset.isBlank()) ? "auto" : preset.trim().toLowerCase(Locale.ROOT);
        if (!OWN_PRESETS.contains(normPreset)) builtInCsvConfig(normPreset);
        String safeName = sanitizeFilename(upload.filename(), "upload.csv");
        Path tmpDir = Files.createTempDirectory("folio-csv-import-");
        try {
            Path csvPath = tmpDir.resolve(safeName);
            Files.write(csvPath, upload.bytes());
            File csvFile = csvPath.toFile();

            List<Exception> errors = new ArrayList<>();
            List<ImportProblem> problems = null;
            String csvType = null;
            List<Extractor.Item> items = new ArrayList<>();
            String extractorLabel = "CSV Importer";

            if ("traderepublic".equals(normPreset)) {
                TradeRepublicCSVExtractor ext = new TradeRepublicCSVExtractor(client);
                extractorLabel = ext.getLabel();
                items = runExtractor(client, ext, csvFile, errors);
            } else if ("xtb".equals(normPreset)) {
                XTBCSVExtractor ext = new XTBCSVExtractor(client);
                extractorLabel = ext.getLabel();
                items = runExtractor(client, ext, csvFile, errors);
            } else {
                // Auto or preset ("scalable", "generic", etc.)
                if ("auto".equals(normPreset)) {
                    for (Extractor ext : List.of(new TradeRepublicCSVExtractor(client), new XTBCSVExtractor(client))) {
                        List<Exception> extErrors = new ArrayList<>();
                        List<Extractor.Item> extItems = runExtractor(client, ext, csvFile, extErrors);
                        if (!extItems.isEmpty()) {
                            extractorLabel = ext.getLabel();
                            items = extItems;
                            errors = extErrors;
                            break;
                        }
                    }
                }

                if (items.isEmpty()) {
                    CSVImporter importer = new CSVImporter(client, csvFile);
                    csvType = importer.getExtractor().getCode();
                    applyBuiltInPresetIfMatched(importer, normPreset);
                    try {
                        processWithDelimiter(importer);
                        useStrictDateFormats(importer);
                        CsvNumberFormat.apply(importer, decimalOverride, CsvNumberFormat.languageSeparator(language));
                        extractorLabel = importer.getExtractor().getLabel();
                        csvType = importer.getExtractor().getCode();
                        items = importer.createItems(errors);
                        problems = errors.stream().map(e -> ImportProblems.ofCsv(e, importer)).toList();
                    } catch (ArrayIndexOutOfBoundsException e) {
                        // PP's CSVImporter reads the first value of every mapped column without a bounds
                        // check, so a data row shorter than the header throws while mapping columns.
                        problems = List.of(ImportProblems.of(ImportProblems.ROW_TOO_SHORT,
                            "CSV could not be read: a row has fewer columns than the header."));
                    }
                }
            }

            String document = documentId(sha256(upload.bytes()), 0);
            List<ExtractedRecord> records = items.stream()
                .map(it -> new ExtractedRecord(safeName, it).of(document, null))
                .toList();
            if (problems == null) {
                problems = errors.stream()
                    .map(e -> ImportProblems.of(ImportProblems.OTHER, ImportProblems.describe(e)))
                    .toList();
            }
            int bookings = (int) items.stream().filter(it -> !(it instanceof Extractor.SecurityItem)).count();
            List<ImportedFileSummary> fileSummaries = List.of(
                new ImportedFileSummary(document, safeName, extractorLabel, csvType, bookings, problems));

            return evaluateAndApply(client, records, fileSummaries, options);
        } finally {
            deleteRecursively(tmpDir);
        }
    }

    /**
     * Runs a file-based extractor the way PP desktop's import does (one SecurityCache, post-processing,
     * missing security items). {@code Extractor.extract(List, List)} is a PP test helper that only knows
     * PDF and IB Flex extractors and throws "can't evaluate client" for every other one.
     */
    private static List<Extractor.Item> runExtractor(Client client, Extractor extractor, File file,
                                                     List<Exception> errors) {
        SecurityCache securityCache = new SecurityCache(client);
        List<Extractor.Item> items = new ArrayList<>(
            extractor.extract(securityCache, new Extractor.InputFile(file), errors));
        extractor.postProcessing(items);
        Map<Extractor, List<Extractor.Item>> byExtractor = new HashMap<>();
        byExtractor.put(extractor, items);
        securityCache.addMissingSecurityItems(byExtractor);
        return byExtractor.get(extractor);
    }

    /** Reads the file; when it comes out as one column, with the first other delimiter that gives more. */
    private static void processWithDelimiter(CSVImporter importer) throws IOException {
        char given = importer.getDelimiter();
        importer.processFile(true);
        for (char delimiter : new char[] {';', '\t', '|', ','}) {
            if (importer.getColumns().length > 1) return;
            importer.setDelimiter(delimiter);
            importer.processFile(true);
        }
        if (importer.getColumns().length <= 1) {
            importer.setDelimiter(given);
            importer.processFile(true);
        }
    }

    /**
     * PP guesses a date column's format from its first value with lenient SimpleDateFormats, so
     * "15.06.2026" matches "yyyy.MM.dd" (year 15, day 2026 rolls over to 0020-12-13) and "2025-02-29"
     * becomes 2025-03-01. PP desktop shows the guess for the user to correct; here nobody can. So pick
     * the first of PP's own date formats that parses every value of the column strictly (else PP's guess),
     * and parse strictly, so an impossible date becomes a line error instead of another day.
     */
    private static void useStrictDateFormats(CSVImporter importer) {
        for (CSVImporter.Column column : importer.getColumns()) {
            if (!(column.getField() instanceof CSVImporter.DateField field) || column.getFormat() == null
                || !(column.getFormat().getFormat() instanceof SimpleDateFormat)) {
                continue;
            }
            List<String> values = new ArrayList<>();
            for (String[] row : importer.getRawValues()) {
                int i = column.getColumnIndex();
                if (i < row.length && row[i] != null && !row[i].isBlank()) values.add(row[i].trim());
            }
            CSVImporter.FieldFormat chosen = strict(column.getFormat());
            for (CSVImporter.FieldFormat candidate : field.getAvailableFieldFormats()) {
                CSVImporter.FieldFormat strictCandidate = strict(candidate);
                if (strictCandidate != null && !values.isEmpty() && values.stream().allMatch(v -> parsesFully(strictCandidate, v))) {
                    chosen = strictCandidate;
                    break;
                }
            }
            column.setFormat(chosen);
        }
    }

    private static CSVImporter.FieldFormat strict(CSVImporter.FieldFormat format) {
        if (!(format.getFormat() instanceof SimpleDateFormat sdf)) return null;
        // PP shares its format instances statically; a clone is also safe for concurrent imports.
        SimpleDateFormat copy = (SimpleDateFormat) sdf.clone();
        copy.setLenient(false);
        return new CSVImporter.FieldFormat(format.getCode(), format.toString(), copy);
    }

    /** Whole value only: PP's list ends with "yyyy-MM", which would otherwise match any ISO date's prefix. */
    private static boolean parsesFully(CSVImporter.FieldFormat format, String value) {
        ParsePosition pos = new ParsePosition(0);
        return format.getFormat().parseObject(value, pos) != null && pos.getIndex() == value.length();
    }

    private static void applyBuiltInPresetIfMatched(CSVImporter importer, String preset) {
        if ("auto".equals(preset) || "generic".equals(preset)) {
            return;
        }
        builtInCsvConfig(preset).writeTo(importer);
    }

    /** The PP built-in CSV configuration whose label contains {@code preset}; unknown presets are an error. */
    private static CSVConfig builtInCsvConfig(String preset) {
        List<CSVConfig> configs = BuiltInCsvConfigs.ALL;
        for (CSVConfig cfg : configs) {
            if (cfg.getLabel() != null && cfg.getLabel().toLowerCase(Locale.ROOT).contains(preset)) return cfg;
        }
        List<String> known = new ArrayList<>(OWN_PRESETS);
        configs.forEach(c -> known.add(c.getLabel()));
        throw new CoreValidationException("Unknown CSV preset '" + preset + "'. Use one of: "
            + String.join(", ", known) + ".");
    }

    /**
     * PP's built-in CSV configurations (csv-config.json). {@link CSVConfigManager} only loads them when the
     * Eclipse DI container calls it, so outside OSGi its list stays empty; read PP's own resource instead.
     */
    private static final class BuiltInCsvConfigs {
        static final List<CSVConfig> ALL = load();

        private static List<CSVConfig> load() {
            try (var in = CSVConfigManager.class.getResourceAsStream("csv-config.json")) {
                if (in == null) return List.of();
                org.json.simple.JSONArray array = (org.json.simple.JSONArray) org.json.simple.JSONValue
                    .parseWithException(new String(in.readAllBytes(), StandardCharsets.UTF_8));
                List<CSVConfig> configs = new ArrayList<>();
                for (Object o : array) {
                    CSVConfig cfg = new CSVConfig();
                    cfg.fromJSON((org.json.simple.JSONObject) o);
                    configs.add(cfg);
                }
                return List.copyOf(configs);
            } catch (IOException | org.json.simple.parser.ParseException | RuntimeException e) {
                LOG.warn("PP built-in CSV configurations could not be read: {}", e.toString());
                return List.of();
            }
        }
    }

    /**
     * {@code document}: the id of its file, see {@link #documentId}. {@code sameDocumentAs}: the earlier file of
     * the batch with identical content, or null.
     */
    private record ExtractedRecord(String filename, Extractor.Item item, String document, String sameDocumentAs) {
        ExtractedRecord(String filename, Extractor.Item item) {
            this(filename, item, null, null);
        }

        ExtractedRecord of(String document, String sameDocumentAs) {
            return new ExtractedRecord(filename, item, document, sameDocumentAs);
        }
    }

    /**
     * Names a document by its content, so its items keep their ids when files are added to or removed from the
     * batch between preview and import. {@code copy} tells apart a second file with the same content.
     */
    private static String documentId(String hash, int copy) {
        return hash.substring(0, 12) + (copy == 0 ? "" : "c" + copy);
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Every document runs its own PDFImportAssistant, and each one creates its own Security object for
     * a security the portfolio does not know yet. Without this, ten documents for one new ETF would
     * create ten securities (and a sale would never meet its purchase). Items of the same new security
     * are pointed at one instance, as PP desktop's single SecurityCache does within one import.
     */
    private static void shareNewSecurities(Client client, List<ExtractedRecord> records) {
        Set<Security> known = securitiesOf(client);
        Map<String, Security> shared = new HashMap<>();
        records.removeIf(rec -> {
            Extractor.Item item = rec.item();
            Security security = item.getSecurity();
            if (security == null || known.contains(security)) return false;
            Security first = shared.putIfAbsent(securityKey(security), security);
            if (first == null || first == security) return false;
            if (item instanceof Extractor.SecurityItem) return true; // the first document creates it
            item.setSecurity(first);
            return false;
        });
    }

    /** The file's securities by the key of the document's one they stand for. */
    private static Map<String, Security> assignedSecurities(Client client, List<ImportSecurity> chosen) {
        Map<String, Security> assigned = new HashMap<>();
        for (ImportSecurity choice : chosen == null ? List.<ImportSecurity>of() : chosen) {
            if (trimToNull(choice.key()) == null || trimToNull(choice.securityUuid()) == null) {
                throw new CoreValidationException("Every entry of 'securities' needs a key and a securityUuid.");
            }
            assigned.put(choice.key(), client.getSecurities().stream()
                .filter(s -> s.getUUID().equals(choice.securityUuid())).findFirst()
                .orElseThrow(() -> new CoreValidationException("Security not found: " + choice.securityUuid())));
        }
        return assigned;
    }

    private static Set<Security> securitiesOf(Client client) {
        Set<Security> known = Collections.newSetFromMap(new IdentityHashMap<>());
        known.addAll(client.getSecurities());
        return known;
    }

    private static String securityKey(Security s) {
        if (trimToNull(s.getIsin()) != null) return "isin:" + s.getIsin().trim();
        if (trimToNull(s.getWkn()) != null) return "wkn:" + s.getWkn().trim();
        if (trimToNull(s.getTickerSymbol()) != null) return "ticker:" + s.getTickerSymbol().trim();
        return "name:" + s.getName() + "|" + s.getCurrencyCode();
    }

    private ImportCoreResult evaluateAndApply(Client client, List<ExtractedRecord> extracted,
                                              List<ImportedFileSummary> fileSummaries, ImportOptions options) {
        Set<String> chosen = options.items() == null ? null : Set.copyOf(options.items());
        Set<String> importableIds = new HashSet<>();
        ImportTargets targets = new ImportTargets(client, options);
        Map<String, ImportTargets.Target> targetOf = new HashMap<>();
        // Account per currency of each document, as far as its bookings leave the choice open.
        Map<String, Map<String, Account>> accountsOf = new HashMap<>();
        for (ImportedFileSummary file : fileSummaries) {
            targetOf.put(file.document(), targets.of(file.document(), file.extractorLabel()));
            accountsOf.put(file.document(), new LinkedHashMap<>());
        }

        DetectDuplicatesAction dupDetector = new DetectDuplicatesAction(client);
        CheckTransactionDateAction checkDate = new CheckTransactionDateAction();
        CheckValidTypesAction checkTypes = new CheckValidTypesAction();
        CheckCurrenciesAction checkCurrencies = new CheckCurrenciesAction();
        CheckSecurityRelatedValuesAction checkSecVals = new CheckSecurityRelatedValuesAction();
        InsertAction insertAction = new InsertAction(client);
        insertAction.setRemoveDividends(Boolean.TRUE.equals(options.removeDividends()));

        Set<Security> known = securitiesOf(client);
        Map<String, Security> assigned = assignedSecurities(client, options.securities());
        Map<String, ImportNewSecurity> newSecurities = new LinkedHashMap<>();
        List<ImportedItemPreview> previews = new ArrayList<>();
        List<Extractor.Item> toInsertSecurity = new ArrayList<>();
        Map<Extractor.Item, ImportAction.Context> toInsertTransactions = new LinkedHashMap<>();
        List<String> createdUuids = new ArrayList<>();
        int skippedDuplicates = 0;
        Map<String, Integer> positions = new HashMap<>();
        // Securities of any booking, and those of the bookings that go in.
        Set<Security> mentioned = Collections.newSetFromMap(new IdentityHashMap<>());
        Set<Security> needed = Collections.newSetFromMap(new IdentityHashMap<>());

        int idx = 0;
        for (ExtractedRecord rec : extracted) {
            String newKey = rec.item().getSecurity() == null || known.contains(rec.item().getSecurity()) ? null
                : securityKey(rec.item().getSecurity());
            if (rec.item() instanceof Extractor.SecurityItem) {
                if (!assigned.containsKey(newKey)) toInsertSecurity.add(rec.item());
                continue;
            }
            if (newKey != null) {
                Security named = rec.item().getSecurity();
                Security instead = assigned.get(newKey);
                newSecurities.putIfAbsent(newKey, new ImportNewSecurity(newKey, named.getName(), trimToNull(named.getIsin()),
                    trimToNull(named.getWkn()), trimToNull(named.getTickerSymbol()), named.getCurrencyCode(),
                    instead == null ? null : instead.getUUID()));
                if (instead != null) rec.item().setSecurity(instead);
            }
            Extractor.Item item = Boolean.TRUE.equals(options.convertToDelivery()) ? asDelivery(rec.item()) : rec.item();
            String id = rec.document() + "-" + positions.merge(rec.document(), 1, Integer::sum);
            if (item.isSkipped()) {
                continue;
            }

            if (Boolean.FALSE.equals(options.importNotes())) item.setNote(null);
            ImportTargets.Target context = targetOf.get(rec.document());
            Destination destination = Destination.of(item, context);
            if (destination.accountCurrency() != null && item.getAccountPrimary() == null) {
                accountsOf.get(rec.document()).putIfAbsent(destination.accountCurrency(), destination.account());
            }

            String sameDocumentAs = rec.sameDocumentAs();
            // As in PP's import review: an entry with an error cannot be imported, whoever picks it.
            boolean importable = !item.isFailure() && sameDocumentAs == null && destination.missing() == null;
            List<String> warnings = new ArrayList<>();
            if (item.isFailure() && item.getFailureMessage() != null) {
                warnings.add(item.getFailureMessage());
            }

            // PP's checks need the accounts.
            for (ImportAction check : destination.missing() != null ? List.<ImportAction>of()
                : List.of(checkDate, checkTypes, checkCurrencies, checkSecVals)) {
                ImportAction.Status st = item.apply(check, context);
                if (st == null || st.getCode() == ImportAction.Status.Code.OK) continue;
                if (st.getCode() == ImportAction.Status.Code.ERROR) importable = false;
                if (st.getMessage() != null && !warnings.contains(st.getMessage())) warnings.add(st.getMessage());
            }

            ImportAction.Status dupStatus = destination.missing() != null ? null : item.apply(dupDetector, context);
            boolean isDup = sameDocumentAs != null
                || (dupStatus != null && dupStatus.getCode() == ImportAction.Status.Code.WARNING);
            String dupReason = sameDocumentAs != null ? "Same document as " + sameDocumentAs
                : isDup ? dupStatus.getMessage() : null;

            boolean wanted = chosen != null ? chosen.contains(id) : !(isDup && options.skipDuplicates());
            if (importable) importableIds.add(id);
            if (item.getSecurity() != null) mentioned.add(item.getSecurity());
            if (wanted && importable) {
                toInsertTransactions.put(item, context);
                if (item.getSecurity() != null) needed.add(item.getSecurity());
            } else if (isDup) {
                skippedDuplicates++;
            }

            boolean newSecurity = item.getSecurity() != null && !known.contains(item.getSecurity());
            previews.add(toPreview(id, idx++, rec.filename(), item, newSecurity, newKey, importable, isDup, dupReason, sameDocumentAs, warnings, destination));
        }

        List<String> refused = chosen == null ? List.of() : chosen.stream().filter(id -> !importableIds.contains(id)).sorted().toList();
        if (!refused.isEmpty()) {
            throw new CoreValidationException(ErrorCode.IMPORT_PREVIEW_OUTDATED, Map.of(),
                "These items are not in the documents or cannot be imported: " + String.join(", ", refused)
                    + ". Run the preview (dryRun=true) again.");
        }

        int importedCount = 0;
        // Securities first, then transactions. One whose bookings are all left out is not created either.
        for (Extractor.Item secItem : toInsertSecurity) {
            Security security = secItem.getSecurity();
            if (needed.contains(security) || !mentioned.contains(security)) secItem.apply(insertAction, targets.of("", null));
        }
        for (Map.Entry<Extractor.Item, ImportAction.Context> entry : toInsertTransactions.entrySet()) {
            Extractor.Item txItem = entry.getKey();
            ImportAction.Status st = txItem.apply(insertAction, entry.getValue());
            if (st == null || st.getCode() != ImportAction.Status.Code.ERROR) {
                importedCount++;
                String uuid = extractUuid(txItem.getSubject());
                if (uuid != null) {
                    createdUuids.add(uuid);
                }
            }
        }

        List<ImportedFileSummary> files = fileSummaries.stream().map(file -> {
            Portfolio portfolio = targetOf.get(file.document()).getPortfolio();
            List<ImportTargetAccount> accounts = accountsOf.get(file.document()).entrySet().stream()
                .map(e -> new ImportTargetAccount(e.getKey(), e.getValue() == null ? null : e.getValue().getUUID()))
                .toList();
            return file.withTarget(portfolio == null ? null : portfolio.getUUID(), accounts);
        }).toList();
        return new ImportCoreResult(importedCount, skippedDuplicates, createdUuids, files, previews,
            List.copyOf(newSecurities.values()));
    }

    /**
     * Where an item goes: what its document says itself (a CSV can name accounts), else the target of the
     * document. {@code accountCurrency}: null when it needs no account. {@code missing}: what the file has none of.
     */
    private record Destination(String accountCurrency, Account account, Portfolio portfolio, String missing) {
        static Destination of(Extractor.Item item, ImportTargets.Target target) {
            Annotated subject = item.getSubject();
            String currency = switch (subject) {
                case BuySellEntry e -> e.getAccountTransaction().getCurrencyCode();
                case AccountTransferEntry e -> e.getSourceTransaction().getCurrencyCode();
                case AccountTransaction t -> t.getCurrencyCode();
                default -> null;
            };
            Account account = currency == null ? null
                : item.getAccountPrimary() != null ? item.getAccountPrimary() : target.getAccount(currency);
            boolean noAccount = currency != null && account == null
                || subject instanceof AccountTransferEntry t && item.getAccountSecondary() == null
                    && target.getSecondaryAccount(t.getTargetTransaction().getCurrencyCode()) == null;

            boolean needsDepot = subject instanceof BuySellEntry || subject instanceof PortfolioTransaction
                || subject instanceof PortfolioTransferEntry;
            Portfolio portfolio = !needsDepot ? null
                : item.getPortfolioPrimary() != null ? item.getPortfolioPrimary() : target.getPortfolio();
            boolean noDepot = needsDepot && portfolio == null
                || subject instanceof PortfolioTransferEntry && item.getPortfolioSecondary() == null
                    && target.getSecondaryPortfolio() == null;
            return new Destination(currency, account, portfolio, noAccount ? "account" : noDepot ? "depot" : null);
        }
    }

    /**
     * A purchase or sale as a delivery, with the fields PP's {@code InsertAction} copies. Done before the checks and
     * not by that action, so the preview shows what will be booked and no cash account is needed.
     */
    private static Extractor.Item asDelivery(Extractor.Item item) {
        if (!(item.getSubject() instanceof BuySellEntry entry)) return item;
        PortfolioTransaction from = entry.getPortfolioTransaction();
        PortfolioTransaction delivery = new PortfolioTransaction();
        delivery.setType(from.getType() == PortfolioTransaction.Type.BUY
            ? PortfolioTransaction.Type.DELIVERY_INBOUND : PortfolioTransaction.Type.DELIVERY_OUTBOUND);
        delivery.setDateTime(from.getDateTime());
        delivery.setSecurity(from.getSecurity());
        delivery.setMonetaryAmount(from.getMonetaryAmount());
        delivery.setNote(from.getNote());
        delivery.setSource(from.getSource());
        delivery.setShares(from.getShares());
        delivery.addUnits(from.getUnits());
        Extractor.TransactionItem converted = new Extractor.TransactionItem(delivery);
        if (item.isFailure()) converted.setFailureMessage(item.getFailureMessage());
        converted.setPortfolioPrimary(item.getPortfolioPrimary());
        return converted;
    }

    private static ImportedItemPreview toPreview(String id, int index, String filename, Extractor.Item item,
                                                 boolean newSecurity, String newSecurityKey, boolean importable, boolean duplicate, String dupReason, String sameDocumentAs,
                                                 List<String> warnings, Destination destination) {
        Annotated subject = item.getSubject();
        Security sec = item.getSecurity();
        String type = resolveTypeName(subject, item.getTypeInformation());
        LocalDate date = item.getDate() != null ? item.getDate().toLocalDate() : null;
        double shares = PpNumberUtil.shares(item.getShares());
        double amount = item.getAmount() != null ? PpNumberUtil.money(item.getAmount()) : 0.0;
        String currency = item.getAmount() != null ? item.getAmount().getCurrencyCode() : null;
        double fees = 0.0;
        double taxes = 0.0;

        Transaction tx = null;
        if (subject instanceof BuySellEntry bse) {
            tx = bse.getPortfolioTransaction();
        } else if (subject instanceof Transaction t) {
            tx = t;
        }
        if (tx != null) {
            fees = PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE));
            taxes = PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX));
            if (currency == null) currency = tx.getCurrencyCode();
        }

        return new ImportedItemPreview(
            id,
            index,
            filename,
            type,
            date,
            sec != null ? sec.getName() : null,
            sec != null ? trimToNull(sec.getIsin()) : null,
            sec != null ? trimToNull(sec.getTickerSymbol()) : null,
            newSecurity,
            newSecurityKey,
            shares,
            round2(amount),
            round2(fees),
            round2(taxes),
            currency,
            importable,
            duplicate,
            dupReason,
            sameDocumentAs,
            warnings,
            destination.portfolio() == null ? null : destination.portfolio().getUUID(),
            destination.account() == null ? null : destination.account().getUUID(),
            destination.missing()
        );
    }

    private static String resolveTypeName(Annotated subject, String fallback) {
        if (subject instanceof BuySellEntry bse) {
            return bse.getPortfolioTransaction().getType().name();
        }
        if (subject instanceof PortfolioTransaction pt) {
            return pt.getType().name();
        }
        if (subject instanceof AccountTransaction at) {
            return at.getType().name();
        }
        if (subject instanceof AccountTransferEntry) {
            return "TRANSFER";
        }
        return fallback != null ? fallback : "UNKNOWN";
    }

    private static String extractUuid(Annotated subject) {
        if (subject instanceof BuySellEntry bse) return bse.getPortfolioTransaction().getUUID();
        if (subject instanceof Transaction tx) return tx.getUUID();
        if (subject instanceof AccountTransferEntry ate) return ate.getSourceTransaction().getUUID();
        return null;
    }

    /**
     * PP reports an unrecognized PDF as one UnsupportedOperationException per extractor (100+ lines
     * like "ABN AMRO: File ... is not a supported document"). Collapse those into one readable line.
     */
    private static List<ImportProblem> summarizePdfErrors(List<Exception> errors) {
        if (errors.isEmpty()) {
            return List.of();
        }
        List<ImportProblem> meaningful = errors.stream()
            .filter(e -> !(e instanceof UnsupportedOperationException))
            .map(e -> ImportProblems.of(e instanceof UnreadableException ? ImportProblems.UNREADABLE : ImportProblems.OTHER,
                ImportProblems.describe(e)))
            .toList();
        return meaningful.isEmpty()
            ? List.of(ImportProblems.of(ImportProblems.UNSUPPORTED,
                "No Portfolio Performance importer recognized this document."))
            : meaningful;
    }

    private static final class UnreadableException extends IOException {
        UnreadableException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    private static String sanitizeFilename(String name, String fallback) {
        if (name == null || name.isBlank()) return fallback;
        String base = Path.of(name).getFileName().toString().replaceAll("[^A-Za-z0-9._-]", "_");
        return base.isBlank() ? fallback : base;
    }

    private static void deleteRecursively(Path dir) {
        try (var stream = Files.walk(dir)) {
            stream.sorted((a, b) -> b.compareTo(a)).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (IOException ignored) {}
            });
        } catch (IOException ignored) {}
    }
}
