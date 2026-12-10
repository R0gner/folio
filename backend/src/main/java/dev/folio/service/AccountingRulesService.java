package dev.folio.service;

import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.Locale;

/**
 * Reads and atomically saves per-file or global accounting rules markdown for AI agents & users,
 * falling back to a neutral, commented 10-category Portfolio Performance starter template.
 */
public class AccountingRulesService {

    public record AccountingRulesResponse(
        String fileId,
        boolean custom,
        String source,
        String content,
        String markdown
    ) {}

    public record SaveAccountingRulesRequest(
        String content,
        String scope
    ) {}

    private static final String STARTER_TEMPLATE = """
        # Portfolio Accounting Rules (Starter Template)

        > This is a neutral starter template — customize it directly in Folio (Activity → Accounting Rules)
        > or ask your AI agent to run the `folio-discover-accounting-rules` MCP prompt to draft rules
        > based on your actual historical transactions and securities.

        ## 1. Trade Booking Model
        <!-- Choose how your file books purchases and sales:
             - Coupled `BUY` / `SELL` (`BuySellEntry`) against a depot's reference cash account (`Verrechnungskonto`)
             - OR standalone `DELIVERY_INBOUND` / `DELIVERY_OUTBOUND` without cash counter-bookings (common for savings plans or external cash tracking) -->
        - Default preference: _not yet specified — inspect existing transactions for the target depot first._

        ## 2. Cash Funding & Internal Transfers
        <!-- Document how cash enters and moves between accounts:
             - External funding as `DEPOSIT` / `REMOVAL` on the broker's cash account
             - OR `TRANSFER` between a tracked checking account (`Girokonto`) and broker `Verrechnungskonto` -->
        - Funding convention: _not yet specified._

        ## 3. Foreign Currency Securities & Dividends
        <!-- Document how non-base-currency trades and dividends are recorded:
             - Security currency in native currency (e.g. USD) with FX conversion (`fxRate` = account currency per 1 security currency unit)
             - OR booked directly in base currency (e.g. EUR-hedged/EUR-traded ETFs) -->
        - FX convention: _not yet specified._

        ## 4. Dividends, DRIP & Interest
        <!-- Document how payouts are booked:
             - Keep `DIVIDENDS` and `INTEREST` on the broker cash account vs. immediate `REMOVAL`
             - Record gross amount + separate `taxes` unit (withholding tax) vs. net-only
             - Reinvested dividends (DRIP) as `DIVIDENDS` + `BUY` -->
        - Earnings convention: _not yet specified._

        ## 5. Taxes & Special Cases
        <!-- Document jurisdiction-specific bookings, e.g.:
             - German `Vorabpauschale` (advance lump-sum tax) booked as `TAXES` on cash account or linked to security
             - Tax refunds (`TAX_REFUND`) and capital gains tax units on `SELL` -->
        - Tax convention: _not yet specified._

        ## 6. New Securities & Quote Feeds by Asset Type
        <!-- Document preferred quote providers & exchange suffixes per asset class:
             - Stocks / ETFs (e.g. Yahoo Finance `.DE` / `.TG` / XETRA, Portfolio Report, etc.)
             - Derivatives / Warrants / Certificates (e.g. Onvista, HTMLTable, GenericJSON, Manual)
             - Crypto (e.g. CoinGecko, Kraken, Yahoo `-EUR`)
             - Always verify live quote retrieval before committing new instruments. -->
        - Quote feed policy: _not yet specified._

        ## 7. Identifiers & Naming Style
        <!-- Document how securities are named and identified:
             - Required identifiers: ISIN, WKN, Ticker symbol
             - Naming style: concise common name (e.g. "MSCI World ETF") vs. full legal broker name -->
        - Naming convention: _not yet specified._

        ## 8. Taxonomies & Classification
        <!-- List which taxonomies are actively maintained vs. unused/legacy (e.g. `Wertpapierart`, `Asset Classes`, `Regionen`)
             and whether new securities should be classified automatically or flagged for review. -->
        - Active taxonomies: _not yet specified._

        ## 9. External Reference & Note Conventions
        <!-- Folio stores portable idempotency tags in `transaction.note` as `[ref:<externalId>]` (e.g. `[ref:scalable:tx-123]`).
             Document any additional human-readable note style you prefer (e.g. savings plan tags, order numbers). -->
        - Idempotency tag: Always pass a deterministic `externalId` (stored as `[ref:<broker>:<id>]`).

        ## 10. Reconciliation Tolerances & Abort Criteria
        <!-- Define when an agent must stop and ask for human confirmation:
             - Share tolerance (default `0.0001`), cash tolerance (default `0.01`)
             - Always run `dryRun=true` first and `reconcile` after commit
             - Abort on stock splits, corporate actions, mergers, or any unexplained holding/cash discrepancy -->
        - Safety gate: Always run `dryRun=true` before committing and reconcile holdings & cash afterward; abort and restore the Pre-Write Snapshot on unexplained discrepancies.
        """;

    private final Path dataDir;

    public AccountingRulesService(Path dataDir) {
        this.dataDir = dataDir.toAbsolutePath().normalize();
    }

    public AccountingRulesResponse getRules(String fileId) throws IOException {
        Path fileSpecific = dataDir.resolve(fileId + ".accounting.md");
        if (Files.isRegularFile(fileSpecific)) {
            String text = Files.readString(fileSpecific, StandardCharsets.UTF_8);
            return new AccountingRulesResponse(fileId, true, "file", text, text);
        }
        Path globalRules = dataDir.resolve("accounting-rules.md");
        if (Files.isRegularFile(globalRules)) {
            String text = Files.readString(globalRules, StandardCharsets.UTF_8);
            return new AccountingRulesResponse(fileId, true, "global", text, text);
        }
        return new AccountingRulesResponse(fileId, false, "default", STARTER_TEMPLATE, STARTER_TEMPLATE);
    }

    public AccountingRulesResponse saveRules(String fileId, String content, String scope) throws IOException {
        if (content == null || content.isBlank()) {
            throw new ValidationException("Accounting rules 'content' must not be empty.");
        }
        String normScope = (scope == null || scope.isBlank()) ? "file" : scope.trim().toLowerCase(Locale.ROOT);
        Path target;
        if ("file".equals(normScope)) {
            target = dataDir.resolve(fileId + ".accounting.md");
        } else if ("global".equals(normScope)) {
            target = dataDir.resolve("accounting-rules.md");
        } else {
            throw new ValidationException("Invalid scope '" + scope + "'. Expected 'file' or 'global'.");
        }

        Files.createDirectories(dataDir);
        Path tmp = target.resolveSibling("." + target.getFileName().toString() + ".tmp");
        try {
            Files.writeString(tmp, content, StandardCharsets.UTF_8,
                StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING, StandardOpenOption.WRITE);
            try (FileChannel ch = FileChannel.open(tmp, StandardOpenOption.WRITE)) {
                ch.force(true);
            }
            try {
                Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
            try (FileChannel dirCh = FileChannel.open(dataDir, StandardOpenOption.READ)) {
                dirCh.force(true);
            } catch (IOException ignored) {
                // Best-effort directory fsync
            }
        } finally {
            Files.deleteIfExists(tmp);
        }

        return new AccountingRulesResponse(fileId, true, normScope, content, content);
    }
}
