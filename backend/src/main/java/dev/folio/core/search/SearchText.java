package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;
import name.abuchen.portfolio.money.CurrencyUnit;

/** Cleans what the search sources send, and folds names for comparison. */
final class SearchText {

    /** Yahoo pads the name to a fixed column and appends the share class: "Bayer AG                      N". */
    private static final Pattern PADDED_SHARE_CLASS = Pattern.compile("\\s{2,}(N|I|R|NA|INH|REG)$");
    private static final Pattern BLANKS = Pattern.compile("\\s+");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");
    /** Legal forms and share classes that a user does not type: "bayer" means "BAYER AG-REG". */
    private static final Pattern LEGAL_FORM = Pattern.compile("( (ag|se|sa|nv|spa|plc|inc|incorporated|corp|corporation|co|"
        + "company|ltd|limited|kgaa|n|i|r|na|o|reg|inh|vz|vzo|st|adr|common|stock|shares?|class|cl|the))+$");

    private SearchText() {}

    /** Null for blank values and for the text "null" DivvyDiary's search turns missing fields into. */
    static @Nullable String clean(@Nullable String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    static @Nullable String displayName(@Nullable String raw) {
        String s = clean(raw);
        return s == null ? null : BLANKS.matcher(PADDED_SHARE_CLASS.matcher(s).replaceFirst("")).replaceAll(" ");
    }

    /**
     * PP's code for a currency a source states, null when PP does not know it. London's pence come as "GBp" or
     * "GBX"; PP calls them GBX, and mixing them up with GBP is a factor of 100.
     */
    static @Nullable String currency(@Nullable String raw) {
        String s = clean(raw);
        if (s == null) return null;
        String code = "GBp".equals(s) ? "GBX" : s.toUpperCase(Locale.ROOT);
        return CurrencyUnit.getInstance(code) == null ? null : code;
    }

    /** Lower case without accents and punctuation, words separated by one blank. */
    static String fold(@Nullable String raw) {
        if (raw == null) return "";
        String plain = MARKS.matcher(Normalizer.normalize(raw, Normalizer.Form.NFD)).replaceAll("");
        return SEPARATORS.matcher(plain.toLowerCase(Locale.ROOT)).replaceAll(" ").trim();
    }

    static String withoutLegalForm(String folded) {
        return LEGAL_FORM.matcher(folded).replaceFirst("");
    }

    /** Ticker without the market suffix: BAYN.DE and BAYN.XETR are both BAYN. */
    static String baseSymbol(String ticker) {
        int dot = ticker.indexOf('.');
        return dot > 0 ? ticker.substring(0, dot) : ticker;
    }
}
