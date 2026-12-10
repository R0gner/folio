package dev.folio.service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Reads per-file or global accounting rules markdown for AI agents & sync scripts,
 * falling back to Folio's built-in default guidelines.
 */
public class AccountingRulesService {

    public record AccountingRulesResponse(
        String fileId,
        String source,
        String markdown
    ) {}

    private static final String DEFAULT_RULES = """
        # Folio Default Accounting Rules

        Follow these guidelines when syncing broker transactions into Portfolio Performance via Folio:

        1. **Counter-Account Booking (`BUY` / `SELL`):**
           - Always book `BUY` and `SELL` as coupled portfolio + cash account transactions (`BuySellEntry`) against the depot's reference cash account (`Verrechnungskonto`).
           - Never book `DELIVERY_INBOUND` for funded broker purchases unless explicitly instructed (e.g. depot transfers or gifts).
        2. **Cash Deposits & Withdrawals:**
           - Book transfers from an external checking account (`Girokonto`) to the broker's `Verrechnungskonto` as `DEPOSIT` (or `TRANSFER` if the checking account is tracked inside Portfolio Performance).
        3. **Dividends & Interest:**
           - Book `DIVIDENDS` and `INTEREST` directly onto the broker's cash account so dividends stay in the cash balance until withdrawn or reinvested.
           - Record withholding taxes cleanly in the `taxes` field (positive amount).
        4. **Idempotency (`externalId`):**
           - Always pass a deterministic `externalId` (e.g. `scalable:<orderId>`) on every transaction so re-runs safely skip duplicates via `[ref:<externalId>]`.
        5. **Dry-Run & Reconciliation Gate:**
           - Always run `POST /transactions?dryRun=true` first to verify validation and duplicate detection.
           - After committing, run `POST /reconcile` against live broker holdings and cash balances. **Abort and alert the user** on any unexplained discrepancy beyond tolerance; restore the Pre-Write Snapshot if needed.
        """;

    private final Path dataDir;

    public AccountingRulesService(Path dataDir) {
        this.dataDir = dataDir.toAbsolutePath().normalize();
    }

    public AccountingRulesResponse getRules(String fileId) throws IOException {
        Path fileSpecific = dataDir.resolve(fileId + ".accounting.md");
        if (Files.isRegularFile(fileSpecific)) {
            return new AccountingRulesResponse(fileId, "file", Files.readString(fileSpecific, StandardCharsets.UTF_8));
        }
        Path globalRules = dataDir.resolve("accounting-rules.md");
        if (Files.isRegularFile(globalRules)) {
            return new AccountingRulesResponse(fileId, "global", Files.readString(globalRules, StandardCharsets.UTF_8));
        }
        return new AccountingRulesResponse(fileId, "default", DEFAULT_RULES);
    }
}
