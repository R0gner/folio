package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import name.abuchen.portfolio.online.SecurityType;

/**
 * Folio's security types from the many names the sources use. Some sources send PP's label in the server's
 * language instead of the raw name, so each raw name is also known by the label PP gives it.
 */
final class SecurityTypes {

    static final String SHARE = "SHARE";
    static final String ETF = "ETF";
    static final String FUND = "FUND";
    static final String BOND = "BOND";
    static final String CRYPTO = "CRYPTO";
    static final String INDEX = "INDEX";
    static final String OTHER = "OTHER";

    private static final Map<String, String> BY_NAME = new HashMap<>();

    static {
        add(SHARE, "common", "common stock", "equity", "new york registered shares", "preferred stock", "preferred", "reit",
            "real estate investment trust (reit)", "stock", "share", "adr", "gdr", "depositary receipt",
            "american depositary receipt", "global depositary receipt", "aktie", "aktien");
        add(ETF, "etf", "etp", "etc", "etn", "exchange-traded note", "exchange traded fund");
        add(FUND, "fund", "mutual fund", "mutualfund", "closed-end fund", "open-end fund", "fonds", "investmentfonds");
        add(BOND, "bond", "corporate bond", "government bond", "anleihe");
        add(CRYPTO, "digital currency", "cryptocurrency", "crypto", "kryptowährung");
        add(INDEX, "index");
    }

    private SecurityTypes() {}

    private static void add(String type, String... names) {
        for (String name : names) {
            BY_NAME.put(name, type);
            String label = SecurityType.convertType(name);
            if (label != null) BY_NAME.putIfAbsent(label.toLowerCase(Locale.ROOT), type);
        }
    }

    static String of(@Nullable String raw) {
        String s = SearchText.clean(raw);
        return s == null ? OTHER : BY_NAME.getOrDefault(s.toLowerCase(Locale.ROOT), OTHER);
    }
}
