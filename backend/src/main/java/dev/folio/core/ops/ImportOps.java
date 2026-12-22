package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.ImportModels.ImportCoreResult;
import dev.folio.core.model.ImportModels.ImportOptions;
import dev.folio.core.model.ImportModels.ImportSecurity;
import dev.folio.core.model.ImportModels.ImportTarget;
import dev.folio.core.model.ImportModels.UploadedFile;
import java.io.IOException;
import java.util.List;

/** Broker document imports through PP's own PDF and CSV extractors. */
public final class ImportOps {

    private ImportOps() {}

    static final String ITEMS_DOC = "Import exactly these items (items[].id of a dry run), also ones that look booked "
        + "already. Omit it for every item, minus duplicates when skipDuplicates is on.";

    static final String SECURITIES_DOC = "Securities of the file to book on instead of creating new ones, for "
        + "newSecurities of a dry run. A key the documents do not have is ignored.";

    public record PdfInput(
        @Doc(value = "Broker PDF documents (contract notes, dividend notices).", required = true) List<UploadedFile> files,
        @Doc("Target depot UUID. Defaults to the first active depot.") String portfolioUuid,
        @Doc("Target cash account UUID. A booking in another currency goes to an account in that currency. Defaults to the depot's reference account.") String accountUuid,
        @Doc("Targets for single documents or banks; everything else goes to portfolioUuid and accountUuid.") List<ImportTarget> targets,
        @Doc(SECURITIES_DOC) List<ImportSecurity> securities,
        @Doc("Skip documents PP recognises as already booked. Default true.") Boolean skipDuplicates,
        @Doc(ITEMS_DOC) List<String> items,
        @Doc("Book purchases and sales as deliveries, without a cash account. Default false.") Boolean convertToDelivery,
        @Doc("Book a withdrawal of the same amount for every dividend. Default false.") Boolean removeDividends,
        @Doc("Keep the notes from the documents, such as order numbers. Default true.") Boolean importNotes
    ) {}

    public record CsvInput(
        @Doc(value = "CSV export of a broker.", required = true) UploadedFile file,
        @Doc("Extractor preset: auto (default), generic, traderepublic, xtb, the name of a saved CSV template, or a PP CSV configuration name such as scalable.") String preset,
        @Doc("Number format of the amount columns of PP's CSV importer (generic and PP configurations): \"1.234,56\" "
            + "(decimal comma) or \"1,234.56\" (decimal point). Overrides the detection from the column values; "
            + "omit it to detect.") String numberFormat,
        @Doc("How to read the columns. Omit it for a saved template that fits, else detection; files[].csv of a dry run says what came out.") CsvMapping mapping,
        @Doc("Language of the caller's UI, e.g. de or en. Only decides the decimal separator when every value of "
            + "the file's amount columns is ambiguous, such as 1.234.") String language,
        @Doc("Target depot UUID. Defaults to the first active depot.") String portfolioUuid,
        @Doc("Target cash account UUID. A booking in another currency goes to an account in that currency. Defaults to the depot's reference account.") String accountUuid,
        @Doc("Targets for single documents or banks; everything else goes to portfolioUuid and accountUuid.") List<ImportTarget> targets,
        @Doc(SECURITIES_DOC) List<ImportSecurity> securities,
        @Doc("Skip rows PP recognises as already booked. Default true.") Boolean skipDuplicates,
        @Doc(ITEMS_DOC) List<String> items,
        @Doc("Book purchases and sales as deliveries, without a cash account. Default false.") Boolean convertToDelivery,
        @Doc("Book a withdrawal of the same amount for every dividend. Default false.") Boolean removeDividends,
        @Doc("Keep the notes from the documents, such as order numbers. Default true.") Boolean importNotes
    ) {}

    static List<Operation<?>> all(PortfolioImportAdapter adapter) {
        return List.of(
            Operation.of("import.pdf", "Import broker PDFs with Portfolio Performance's bank extractors.",
                PdfInput.class, "PDF_IMPORTED",
                (client, in, ctx) -> outcome(run(() -> adapter.importPdf(client, in.files(),
                    new ImportOptions(in.portfolioUuid(), in.accountUuid(), in.targets(), in.securities(), in.skipDuplicates(), in.items(),
                        in.convertToDelivery(), in.removeDividends(), in.importNotes()),
                    ctx::report)))),
            Operation.of("import.csv", "Import a broker CSV export.",
                CsvInput.class, "CSV_IMPORTED",
                (client, in, ctx) -> outcome(run(() -> adapter.importCsv(client, in.file(), in.preset(), in.numberFormat(), in.language(), in.mapping(),
                    new ImportOptions(in.portfolioUuid(), in.accountUuid(), in.targets(), in.securities(), in.skipDuplicates(), in.items(),
                        in.convertToDelivery(), in.removeDividends(), in.importNotes())))))
        );
    }

    private static OpOutcome outcome(ImportCoreResult res) {
        String summary = "Imported " + res.importedCount() + " item(s) from " + res.files().size()
            + " file(s) (skipped " + res.skippedDuplicates() + " duplicate(s))";
        OpOutcome out = res.importedCount() > 0
            ? OpOutcome.changed(null, res, summary)
            : OpOutcome.unchanged(null, res, summary);
        return out.withAffected(res.createdTransactionUuids()).withCount(res.importedCount());
    }

    private interface Importer {
        ImportCoreResult run() throws IOException;
    }

    private static ImportCoreResult run(Importer importer) {
        try {
            return importer.run();
        } catch (IOException e) {
            throw new CoreValidationException("Import failed: " + e.getMessage());
        }
    }
}
