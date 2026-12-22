package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;

/**
 * Reads and saves (through {@link SettingsStore}) per-file or global accounting rules markdown for AI agents & users,
 * falling back to a neutral, commented 10-category Portfolio Performance starter template.
 */
public class AccountingRulesService {

    public record AccountingRulesResponse(
        String fileId,
        boolean custom,
        String source,
        String content,
        String markdown,
        @Doc("Hash of the rules in effect for this file (`default` while the starter template applies); send it "
            + "back as `expectedVersion` when saving, so a save based on rules that changed in the meantime is refused "
            + "(409 rules-changed) instead of overwriting them.")
        String version
    ) {}

    public record SaveAccountingRulesRequest(
        String content,
        String scope,
        @Doc("Optional: the `version` the edit started from. When the rules in effect for the file moved on, nothing "
            + "is saved (409 rules-changed). Omitted = last write wins.")
        @Nullable String expectedVersion
    ) {}

    /** Version of the starter template (any language): no rules saved yet. */
    private static final String DEFAULT_VERSION = "default";

    private static final String STARTER_TEMPLATE_EN = """
        # Portfolio Accounting Rules (Starter Template)

        > This is a neutral starter template — customize it directly in Folio (Settings → Rules)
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
             - Derivatives / Warrants / Certificates (e.g. Onvista, HTMLTable / GenericJSON with concrete URL pattern, Manual)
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

    private static final String STARTER_TEMPLATE_DE = """
        # Buchungsregeln (Startvorlage)

        > Dies ist eine neutrale Startvorlage — passe sie direkt in Folio an (Einstellungen → Regeln)
        > oder lass deinen KI-Agenten den MCP-Prompt `folio-discover-accounting-rules` ausführen, um Regeln
        > auf Basis deiner tatsächlichen Buchungshistorie und Wertpapiere vorzuschlagen.

        ## 1. Buchungsmodell für Käufe & Verkäufe
        <!-- Lege fest, wie Käufe und Verkäufe in deiner Datei gebucht werden:
             - Gekoppelter `BUY` / `SELL` (`BuySellEntry`) gegen das Verrechnungskonto des Depots
             - ODER `DELIVERY_INBOUND` / `DELIVERY_OUTBOUND` (Ein-/Auslieferung ohne Gegenbuchung, z. B. bei Sparplänen) -->
        - Standard-Präferenz: _noch nicht festgelegt — bestehende Buchungen im Zieldepot zuerst prüfen._

        ## 2. Einzahlungen, Entnahmen & Umbuchungen
        <!-- Dokumentiere, wie Geld auf Konten gelangt und verschoben wird:
             - Externe Zu-/Abflüsse als `DEPOSIT` / `REMOVAL` auf dem Verrechnungskonto
             - ODER `TRANSFER` zwischen einem gepflegten Girokonto und dem Broker-Verrechnungskonto -->
        - Konvention für Geldbewegungen: _noch nicht festgelegt._

        ## 3. Fremdwährungen & Devisenkurse
        <!-- Dokumentiere, wie Wertpapiere und Dividenden in Fremdwährung gebucht werden:
             - Wertpapier in Heimatwährung (z. B. USD) mit Wechselkurs (`fxRate` = Kontowährung pro 1 Einheit Wertpapierwährung)
             - ODER direkt in Basiswährung (z. B. EUR-gehandelte ETFs) -->
        - Fremdwährungs-Konvention: _noch nicht festgelegt._

        ## 4. Dividenden, Ausschüttungen & Zinsen
        <!-- Dokumentiere die Ertragsbuchung:
             - `DIVIDENDS` und `INTEREST` auf dem Verrechnungskonto belassen vs. direkte Entnahme (`REMOVAL`)
             - Bruttobetrag + separate `taxes`-Einheit (Quellen-/Abgeltungssteuer) vs. Netto-Buchung
             - Wiederanlage (DRIP) als `DIVIDENDS` + `BUY` -->
        - Ertrags-Konvention: _noch nicht festgelegt._

        ## 5. Steuern & Sonderfälle
        <!-- Dokumentiere steuerliche Besonderheiten, z. B.:
             - Vorabpauschale als `TAXES` auf dem Verrechnungskonto (ggf. mit Wertpapier-Zuordnung)
             - Steuerrückerstattungen (`TAX_REFUND`) und Kapitalertragsteuer bei `SELL` -->
        - Steuer-Konvention: _noch nicht festgelegt._

        ## 6. Neue Wertpapiere & Kurslieferanten nach Anlageklasse
        <!-- Dokumentiere bevorzugte Kurslieferanten, Börsenkürzel & URL-Muster je Anlageklasse:
             - Aktien / ETFs (z. B. Yahoo Finance `.DE` / `.TG` / XETRA, Portfolio Report)
             - Derivate / Optionsscheine / Zertifikate (z. B. Ariva HTML-Tabelle mit konkretem URL-Muster, GenericJSON, Manuell)
             - Krypto (z. B. CoinGecko, Kraken, Yahoo `-EUR`)
             - Vor dem Anlegen neuer Wertpapiere immer prüfen, ob aktuelle Kurse geladen werden können. -->
        - Kurslieferanten-Regel: _noch nicht festgelegt._

        ## 7. Kennungen & Namenskonvention
        <!-- Dokumentiere, wie Wertpapiere benannt und gepflegt werden:
             - Pflichtfelder: ISIN, WKN, Ticker-Symbol
             - Namensstil: kurzer gebräuchlicher Name (z. B. „MSCI World ETF“) vs. vollständiger Broker-Name -->
        - Namenskonvention: _noch nicht festgelegt._

        ## 8. Klassifizierungen (Taxonomien)
        <!-- Liste auf, welche Taxonomien aktiv gepflegt werden und welche ignoriert werden (z. B. `Wertpapierart`, `Regionen`, `Branchen`),
             und ob neue Wertpapiere automatisch zugeordnet oder zur Prüfung markiert werden sollen. -->
        - Aktive Taxonomien: _noch nicht festgelegt._

        ## 9. Externe Referenzen & Notizen
        <!-- Folio speichert portable Idempotenz-Tags in `transaction.note` als `[ref:<externalId>]` (z. B. `[ref:scalable:tx-123]`).
             Dokumentiere optional gewünschte Notizformate (z. B. Sparplan-Hinweis, Ordernummer). -->
        - Idempotenz-Tag: Immer eine deterministische `externalId` übergeben (gespeichert als `[ref:<broker>:<id>]`).

        ## 10. Abgleich-Toleranzen & Abbruchkriterien
        <!-- Lege fest, wann ein Agent stoppen und menschliche Rückfrage einholen muss:
             - Stückzahl-Toleranz (Standard `0.0001`), Geld-Toleranz (Standard `0.01`)
             - Vor jedem Commit zwingend `dryRun=true` und nach dem Commit `reconcile` ausführen
             - Abbruch bei Aktiensplits, Kapitalmaßnahmen, Fusionen oder ungeklärten Bestands- oder Kontostands-Abweichungen -->
        - Sicherheitsregel: Immer zuerst `dryRun=true` ausführen und danach Bestände und Kontostände abgleichen; bei unerklärten Abweichungen abbrechen und das Backup von vor dem Schreiben wiederherstellen.
        """;

    private final Path dataDir;

    public AccountingRulesService(Path dataDir) {
        this.dataDir = dataDir.toAbsolutePath().normalize();
    }

    public AccountingRulesResponse getRules(String fileId) throws IOException {
        return getRules(fileId, "en");
    }

    public AccountingRulesResponse getRules(String fileId, String lang) throws IOException {
        Effective rules = effective(fileId);
        if (rules.source() != null) {
            return new AccountingRulesResponse(fileId, true, rules.source(), rules.content(), rules.content(), rules.version());
        }
        boolean isGerman = lang != null && lang.trim().toLowerCase(Locale.ROOT).startsWith("de");
        String template = isGerman ? STARTER_TEMPLATE_DE : STARTER_TEMPLATE_EN;
        return new AccountingRulesResponse(fileId, false, "default", template, template, rules.version());
    }

    /**
     * Saves the rules of one file ({@code scope} file) or of all files without their own ({@code global}).
     * {@code expectedVersion} is the {@code version} of the rules the edit started from (as read for {@code fileId});
     * when the rules in effect for the file changed since, nothing is saved (409 rules-changed, #317).
     * Serialized, because the check reads both documents the file's rules may come from.
     */
    public synchronized AccountingRulesResponse saveRules(String fileId, String content, String scope,
                                                          @Nullable String expectedVersion) throws IOException {
        if (content == null || content.isBlank()) {
            throw new ValidationException(ErrorCode.RULES_EMPTY, java.util.Map.of(), "Accounting rules 'content' must not be empty.");
        }
        String normScope = (scope == null || scope.isBlank()) ? "file" : scope.trim().toLowerCase(Locale.ROOT);
        SettingsStore<String> target;
        if ("file".equals(normScope)) {
            target = fileRules(fileId);
        } else if ("global".equals(normScope)) {
            target = globalRules();
        } else {
            throw new ValidationException("Invalid scope '" + scope + "'. Expected 'file' or 'global'.");
        }
        String current = effective(fileId).version();
        SettingsStore.requireRevision(expectedVersion == null ? null : expectedVersion.trim(), current,
            ErrorCode.RULES_CHANGED, Map.of("file", fileId, "version", current),
            "Accounting rules of '" + fileId + "' changed since version " + expectedVersion + " (now " + current
                + "). Reload them, or save without expectedVersion to overwrite.");
        target.update(null, old -> content);
        return new AccountingRulesResponse(fileId, true, normScope, content, content, effective(fileId).version());
    }

    /** The rules document in effect for a file: its own, else the global one, else none (source null). */
    private record Effective(@Nullable String source, String content, String version) {}

    private Effective effective(String fileId) throws IOException {
        SettingsStore.Versioned<String> own = fileRules(fileId).read();
        if (own.exists()) return new Effective("file", own.value(), own.revision());
        SettingsStore.Versioned<String> global = globalRules().read();
        if (global.exists()) return new Effective("global", global.value(), global.revision());
        return new Effective(null, "", DEFAULT_VERSION);
    }

    /** Whether {@code fileId} has its own per-file accounting rules ({@code <fileId>.accounting.md}). */
    public boolean hasCustomFileRules(String fileId) {
        return FileSidecars.hasCustomAccountingRules(dataDir, fileId);
    }

    /** Deletes {@code <fileId>.accounting.md} under its {@link SettingsStore} lock. */
    public synchronized boolean deleteFileRules(String fileId) throws IOException {
        return fileRules(fileId).delete();
    }

    /** Moves {@code <fileId>.accounting.md} to {@code target} under its {@link SettingsStore} lock. */
    public synchronized boolean archiveFileRules(String fileId, Path target) throws IOException {
        return fileRules(fileId).moveTo(target);
    }

    private SettingsStore<String> fileRules(String fileId) {
        return SettingsStore.text(FileSidecars.accountingRulesFile(dataDir, fileId), "accounting rules", ErrorCode.RULES_CHANGED);
    }

    private SettingsStore<String> globalRules() {
        return SettingsStore.text(dataDir.resolve("accounting-rules.md"), "accounting rules", ErrorCode.RULES_CHANGED);
    }
}
