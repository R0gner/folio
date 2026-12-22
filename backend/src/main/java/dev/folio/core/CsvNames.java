package dev.folio.core;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.function.BiConsumer;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.model.Client;

/**
 * What columns and booking types are called in CSV files. PP knows them in the language it runs in only; a server
 * has no language, so all of PP's languages count. What brokers call them on top is a {@link #guess}, for the user
 * to confirm.
 */
final class CsvNames {

    private static final List<String> LANGUAGES = List.of("", "_de", "_ca", "_cs", "_da", "_es", "_fi", "_fr", "_it", "_nl", "_pl",
        "_pt", "_pt_BR", "_ru", "_sk", "_tr", "_vi", "_zh", "_zh_TW");

    /** PP's field codes with the keys of their names in PP's texts. */
    private static final Map<String, String> FIELD_KEYS = Map.ofEntries(
        Map.entry("CSVColumn_Date", "date"), Map.entry("CSVColumn_Time", "time"), Map.entry("CSVColumn_ISIN", "isin"),
        Map.entry("CSVColumn_TickerSymbol", "ticker"), Map.entry("CSVColumn_WKN", "wkn"), Map.entry("CSVColumn_Value", "value"),
        Map.entry("CSVColumn_TransactionCurrency", "currency"), Map.entry("CSVColumn_Type", "type"),
        Map.entry("CSVColumn_SecurityName", "name"), Map.entry("CSVColumn_Shares", "shares"), Map.entry("CSVColumn_Note", "note"),
        Map.entry("CSVColumn_Taxes", "taxes"), Map.entry("CSVColumn_Fees", "fees"), Map.entry("CSVColumn_AccountName", "account"),
        Map.entry("CSVColumn_AccountName2nd", "account2nd"), Map.entry("CSVColumn_PortfolioName", "portfolio"),
        Map.entry("CSVColumn_PortfolioName2nd", "portfolio2nd"), Map.entry("CSVColumn_GrossAmount", "gross"),
        Map.entry("CSVColumn_CurrencyGrossAmount", "currencyGross"), Map.entry("CSVColumn_ExchangeRate", "exchangeRate"));

    /** Brokers' names, best first. */
    private static final Map<String, List<String>> FIELD_GUESSES = guesses(
        "date", "Buchungstag Buchungsdatum Handelstag Handelsdatum Ausführungsdatum Transaktionsdatum BookingDate TradeDate TransactionDate Valuta Wertstellung",
        "time", "Zeit Ausführungszeit",
        "value", "Betrag Gesamtbetrag Nettobetrag Umsatz Kurswert Amount Total TotalAmount NetAmount",
        "currency", "Währung Currency",
        "type", "Transaktionstyp Transaktionsart Transaktion Buchungsart Umsatzart Umsatztyp Art Vorgang TransactionType Transaction Action",
        "name", "Bezeichnung Wertpapier Wertpapierbezeichnung Titel Security Instrument Product Name",
        "ticker", "Ticker Symbol",
        "shares", "Anzahl Menge Stücke Anteile Nominal StückNominale Quantity Units",
        "fees", "Gebühr Provision Entgelt Fee Commission",
        "taxes", "Steuer Tax",
        "note", "Verwendungszweck Buchungstext Beschreibung Kommentar Description Comment",
        "exchangeRate", "Devisenkurs FXRate");

    /** Also PP's own enum names and "Removal", as PP called a withdrawal until 2026. */
    private static final Map<String, List<String>> TYPE_GUESSES = guesses(
        "BUY", "Purchase Wertpapierkauf Sparplan Sparplanausführung Ansparplan Wiederanlage SavingsPlan",
        "SELL", "Sale Wertpapierverkauf",
        "DEPOSIT", "Einzahlung",
        "REMOVAL", "Auszahlung Payout",
        "DIVIDENDS", "Dividendenzahlung Ausschüttung Fondsertrag Ertragsgutschrift Distribution",
        "INTEREST", "Zins Zinsgutschrift Habenzinsen InterestPayment",
        "INTEREST_CHARGE", "Sollzinsen",
        "FEES", "Gebühr Entgelt Ordergebühr Fee",
        "TAXES", "Steuer Kapitalertragsteuer Tax",
        "TAX_REFUND", "Steuererstattung",
        "DELIVERY_INBOUND", "Einbuchung Depoteingang",
        "DELIVERY_OUTBOUND", "Ausbuchung Depotausgang");

    private static final Map<String, String> FIELDS = new HashMap<>();
    private static final Map<String, Map<String, String>> TYPES = new HashMap<>();

    static {
        // English and German first: a word that means two things in two languages means what it does there.
        for (String language : LANGUAGES) {
            load(Messages.class, "messages" + language, (key, text) -> {
                if (FIELD_KEYS.containsKey(key)) FIELDS.putIfAbsent(normalized(text), FIELD_KEYS.get(key));
            });
            load(Client.class, "labels" + language, (key, text) -> {
                int dot = key.indexOf('.');
                if (!key.startsWith("account.") && !key.startsWith("portfolio.")) return;
                Map<String, String> types = TYPES.computeIfAbsent(key.substring(0, dot) + "-transaction", k -> new HashMap<>());
                types.putIfAbsent(normalized(text), key.substring(dot + 1));
                types.putIfAbsent(normalized(key.substring(dot + 1)), key.substring(dot + 1));
            });
        }
        TYPES.get("account-transaction").putIfAbsent("REMOVAL", "REMOVAL");
    }

    private CsvNames() {}

    private static Map<String, List<String>> guesses(String... codesAndNames) {
        Map<String, List<String>> map = new LinkedHashMap<>();
        for (int i = 0; i < codesAndNames.length; i += 2) {
            map.put(codesAndNames[i], List.of(codesAndNames[i + 1].split(" ")).stream().map(CsvNames::normalized).toList());
        }
        return map;
    }

    private static void load(Class<?> beside, String name, BiConsumer<String, String> entries) {
        try (InputStream in = beside.getResourceAsStream(name + ".properties")) {
            if (in == null) return;
            Properties texts = new Properties();
            // PP escapes what is not ASCII, so the charset only has to read ASCII.
            Reader reader = new InputStreamReader(in, StandardCharsets.UTF_8);
            texts.load(reader);
            texts.forEach((key, text) -> entries.accept((String) key, (String) text));
        } catch (IOException e) {
            throw new IllegalStateException("PP texts cannot be read: " + name, e);
        }
    }

    /** Letters and digits only, umlauts spelled out: "Stück / Nom." and "STUECKNOM" are one name. */
    static String normalized(String name) {
        String upper = name.toUpperCase(Locale.ROOT).replace("Ä", "AE").replace("Ö", "OE").replace("Ü", "UE").replace("ß", "SS");
        StringBuilder letters = new StringBuilder();
        upper.codePoints().filter(Character::isLetterOrDigit).forEach(letters::appendCodePoint);
        return letters.toString();
    }

    /** PP's field with this name in any of its languages, or null. */
    static String field(String name) {
        return FIELDS.get(normalized(name));
    }

    /** How well a broker's column name fits the field: 0 best, -1 not at all. "Betrag in EUR" and "Betrag (EUR)" count as "Betrag". */
    static int guess(String field, String name) {
        List<String> names = FIELD_GUESSES.getOrDefault(field, List.of());
        int exact = names.indexOf(normalized(name));
        return exact >= 0 ? exact : names.indexOf(normalized(name.replaceFirst("(?i)\\s*(\\(.*\\)|in [A-Z]{3})\\s*$", "")));
    }

    static boolean isKnown(String name) {
        return field(name) != null || FIELD_GUESSES.keySet().stream().anyMatch(field -> guess(field, name) >= 0);
    }

    /** PP's booking type with this name in any of its languages, or null. */
    static String type(String kind, String value) {
        return TYPES.getOrDefault(kind, Map.of()).get(normalized(value));
    }

    /** The booking type brokers mean with this name, or null; only one the kind of file can have. */
    static String guessType(String kind, String value) {
        String name = normalized(value);
        return TYPE_GUESSES.entrySet().stream().filter(e -> e.getValue().contains(name)).map(Map.Entry::getKey)
            .filter(type -> TYPES.getOrDefault(kind, Map.of()).containsValue(type)).findFirst().orElse(null);
    }
}
