package dev.folio.core;

import java.util.ArrayList;
import java.util.List;

/**
 * Line diff of two texts for the activity log (accounting rules): changed lines with {@code CONTEXT} lines around
 * them, prefixed {@code "+ "}, {@code "- "} or {@code "  "}; skipped unchanged stretches become a single {@code "…"}.
 * Plain LCS, fine for documents of a few hundred lines.
 */
public final class TextDiff {

    private static final int CONTEXT = 2;
    private static final int MAX_LINES = 2000;

    private TextDiff() {}

    /** Returns the diff, or an empty string when both texts are equal. */
    public static String lines(String before, String after) {
        if (before.equals(after)) return "";
        String[] a = before.split("\n", -1);
        String[] b = after.split("\n", -1);
        if (a.length > MAX_LINES || b.length > MAX_LINES) return "";
        int[][] lcs = new int[a.length + 1][b.length + 1];
        for (int i = a.length - 1; i >= 0; i--) {
            for (int j = b.length - 1; j >= 0; j--) {
                lcs[i][j] = a[i].equals(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
            }
        }
        List<String> ops = new ArrayList<>();
        int i = 0;
        int j = 0;
        while (i < a.length || j < b.length) {
            if (i < a.length && j < b.length && a[i].equals(b[j])) {
                ops.add("  " + a[i++]);
                j++;
            } else if (j < b.length && (i == a.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
                ops.add("+ " + b[j++]);
            } else {
                ops.add("- " + a[i++]);
            }
        }
        boolean[] keep = new boolean[ops.size()];
        for (int k = 0; k < ops.size(); k++) {
            if (ops.get(k).startsWith("  ")) continue;
            for (int c = Math.max(0, k - CONTEXT); c <= Math.min(ops.size() - 1, k + CONTEXT); c++) keep[c] = true;
        }
        StringBuilder out = new StringBuilder();
        boolean skipped = false;
        for (int k = 0; k < ops.size(); k++) {
            if (keep[k]) {
                if (skipped) out.append("…\n");
                out.append(ops.get(k)).append('\n');
                skipped = false;
            } else {
                skipped = true;
            }
        }
        if (skipped) out.append("…\n");
        return out.toString();
    }
}
