package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.model.ImportModels.ImportCoreResult;
import dev.folio.core.model.ImportModels.UploadedFile;
import java.io.IOException;
import java.util.List;

/** Broker document imports through PP's own PDF and CSV extractors. */
public final class ImportOps {

    private ImportOps() {}

    public record PdfInput(
        @Doc(value = "Broker PDF documents (contract notes, dividend notices).", required = true) List<UploadedFile> files,
        @Doc("Target depot UUID. Defaults to the first active depot.") String portfolioUuid,
        @Doc("Target cash account UUID. Defaults to the depot's reference account.") String accountUuid,
        @Doc("Skip documents PP recognises as already booked. Default true.") Boolean skipDuplicates
    ) {}

    public record CsvInput(
        @Doc(value = "CSV export of a broker.", required = true) UploadedFile file,
        @Doc("Extractor preset: auto (default), traderepublic, xtb, or a PP CSV configuration name such as scalable.") String preset,
        @Doc("Number format of the amount columns of PP's CSV importer (generic and PP configurations): \"1.234,56\" "
            + "(decimal comma) or \"1,234.56\" (decimal point). Overrides the detection from the column values; "
            + "omit it to detect.") String numberFormat,
        @Doc("Language of the caller's UI, e.g. de or en. Only decides the decimal separator when every value of "
            + "the file's amount columns is ambiguous, such as 1.234.") String language,
        @Doc("Target depot UUID. Defaults to the first active depot.") String portfolioUuid,
        @Doc("Target cash account UUID. Defaults to the depot's reference account.") String accountUuid,
        @Doc("Skip rows PP recognises as already booked. Default true.") Boolean skipDuplicates
    ) {}

    static List<Operation<?>> all(PortfolioImportAdapter adapter) {
        return List.of(
            Operation.of("import.pdf", "Import broker PDFs with Portfolio Performance's bank extractors.",
                PdfInput.class, "PDF_IMPORTED",
                (client, in, ctx) -> outcome(run(() -> adapter.importPdf(client, in.files(),
                    in.portfolioUuid(), in.accountUuid(), false, in.skipDuplicates() == null || in.skipDuplicates(),
                    ctx::report)))),
            Operation.of("import.csv", "Import a broker CSV export.",
                CsvInput.class, "CSV_IMPORTED",
                (client, in, ctx) -> outcome(run(() -> adapter.importCsv(client, in.file(), in.preset(), in.numberFormat(), in.language(),
                    in.portfolioUuid(), in.accountUuid(), false, in.skipDuplicates() == null || in.skipDuplicates()))))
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
