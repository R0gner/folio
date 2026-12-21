package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Locale;
import java.util.regex.Pattern;
import name.abuchen.portfolio.util.Isin;

/**
 * Key of a search hit in URLs: the ISIN itself where there is one, else {@code t~<ticker>}, {@code c~<coin id>}
 * or {@code s~<uuid>} for a security only the file knows. Every key consists of characters that need no escaping.
 */
public record HitKey(Kind kind, String value) {

    public enum Kind {
        ISIN(""), TICKER("t~"), COIN("c~"), SECURITY("s~");

        private final String prefix;

        Kind(String prefix) {
            this.prefix = prefix;
        }
    }

    private static final Pattern PLAIN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]*");
    /** Follows the prefix of a value that would need escaping, e.g. Yahoo's ^GDAXI or GC=F. */
    private static final String ENCODED = "~";

    @Override
    public String toString() {
        return kind.prefix + (PLAIN.matcher(value).matches() ? value
            : ENCODED + Base64.getUrlEncoder().withoutPadding().encodeToString(value.getBytes(StandardCharsets.UTF_8)));
    }

    /** Null when {@code raw} is no key. */
    public static @Nullable HitKey parse(@Nullable String raw) {
        String s = raw == null ? "" : raw.trim();
        for (Kind kind : Kind.values()) {
            if (kind == Kind.ISIN || !s.startsWith(kind.prefix)) continue;
            String value = s.substring(kind.prefix.length());
            if (value.startsWith(ENCODED)) {
                try {
                    value = new String(Base64.getUrlDecoder().decode(value.substring(1)), StandardCharsets.UTF_8);
                } catch (IllegalArgumentException e) {
                    return null;
                }
            }
            return value.isBlank() ? null : new HitKey(kind, value);
        }
        String isin = s.toUpperCase(Locale.ROOT);
        return isin.matches(Isin.PATTERN) ? new HitKey(Kind.ISIN, isin) : null;
    }
}
