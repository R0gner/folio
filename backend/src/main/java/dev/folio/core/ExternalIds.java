package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.TransactionPair;

/**
 * Folio's portable idempotency key: a caller's externalId is stored as {@code [ref:<id>]} in the PP
 * transaction note, so it survives PP Desktop edits and file round trips.
 */
public final class ExternalIds {

    private static final Pattern PATTERN = Pattern.compile("\\[ref:([^\\]]+)\\]");

    private ExternalIds() {}

    /** Splits a note into [plain note, externalId] (the [ref:...] tag Folio appends on create). */
    public static String[] split(String note) {
        if (note == null || note.isBlank()) return new String[] {null, null};
        Matcher m = PATTERN.matcher(note);
        if (!m.find()) return new String[] {note, null};
        String rest = (note.substring(0, m.start()) + note.substring(m.end())).trim().replaceAll("\\s{2,}", " ");
        return new String[] {rest.isEmpty() ? null : rest, m.group(1)};
    }

    public static Set<String> existing(Client client) {
        Set<String> ids = new HashSet<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            String note = pair.getTransaction().getNote();
            if (note == null || note.isBlank()) continue;
            Matcher m = PATTERN.matcher(note);
            while (m.find()) {
                ids.add(m.group(1));
            }
        }
        return ids;
    }

    public static String appendToNote(String note, String externalId) {
        String cleanNote = trimToNull(note);
        if (externalId == null || externalId.isBlank()) {
            return cleanNote;
        }
        String tag = "[ref:" + externalId.trim() + "]";
        if (cleanNote == null) {
            return tag;
        }
        if (cleanNote.contains(tag)) {
            return cleanNote;
        }
        return cleanNote + " " + tag;
    }
}
