package dev.folio.core;

import java.io.IOException;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.function.ToIntFunction;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVPrinter;
import org.apache.commons.csv.CSVRecord;

/**
 * The rows of a CSV file. PP's importer wants UTF-8, a known separator, the header in a known line and no row
 * shorter than it (it throws otherwise); brokers write what they like. So the file is read here and handed to PP
 * as a clean copy with the same line numbers.
 *
 * @param skipLines lines before the header, or before the first row without one
 * @param names     the header, or empty names without one; every row has at least as many values
 */
record CsvTable(char delimiter, int skipLines, boolean header, List<String> names, List<String[]> rows) {

    static final List<Character> DELIMITERS = List.of(',', ';', '\t', '|');
    /** Exports start with an account number, a period, a balance; a header further down is none. */
    private static final int MAX_SKIP = 30;

    /**
     * Reads the file; null for whatever is to be found out.
     *
     * @param knownNames how many of a line's values are names of columns
     */
    static CsvTable read(byte[] bytes, Character delimiter, Integer skipLines, Boolean header, ToIntFunction<List<String>> knownNames) {
        String text = decode(bytes);
        CsvTable best = null;
        int bestScore = -1;
        for (char candidate : delimiter != null ? List.of(delimiter) : DELIMITERS) {
            List<String[]> lines = parse(text, candidate);
            if (lines.isEmpty()) continue;
            int skip = skipLines != null ? Math.min(skipLines, lines.size() - 1) : headerLine(lines, knownNames);
            int score = knownNames.applyAsInt(List.of(lines.get(skip)));
            // Without any known name the one that gives more columns: a comma also splits amounts.
            boolean better = best == null || score > bestScore || (score == bestScore && lines.get(skip).length > best.names.size());
            if (!better) continue;
            boolean named = header != null ? header : score > 0 || Arrays.stream(lines.get(skip)).noneMatch(CsvDates::isDate);
            best = of(candidate, skip, named, lines);
            bestScore = score;
        }
        return best != null ? best : new CsvTable(delimiter != null ? delimiter : ',', 0, true, List.of(), List.of());
    }

    private static CsvTable of(char delimiter, int skip, boolean header, List<String[]> lines) {
        List<String[]> rows = lines.subList(header ? skip + 1 : skip, lines.size());
        int width = header ? lines.get(skip).length : rows.stream().mapToInt(row -> row.length).max().orElse(0);
        List<String> names = header ? List.of(lines.get(skip)) : Collections.nCopies(width, "");
        return new CsvTable(delimiter, skip, header, names,
            rows.stream().map(row -> row.length < width ? padded(row, width) : row).toList());
    }

    private static String[] padded(String[] row, int width) {
        String[] full = Arrays.copyOf(row, width);
        Arrays.fill(full, row.length, width, "");
        return full;
    }

    private static int headerLine(List<String[]> lines, ToIntFunction<List<String>> knownNames) {
        int best = 0;
        int bestScore = 0;
        for (int i = 0; i < Math.min(lines.size(), MAX_SKIP); i++) {
            int score = knownNames.applyAsInt(List.of(lines.get(i)));
            // One known word can stand in any line ("Depot;1234567"); the first line needs no proof.
            if (score > bestScore && (i == 0 || score > 1)) {
                best = i;
                bestScore = score;
            }
        }
        return best;
    }

    /** UTF-8 or UTF-16 as far as the bytes are, else what German banks still write. */
    private static String decode(byte[] bytes) {
        if (startsWith(bytes, 0xFF, 0xFE) || startsWith(bytes, 0xFE, 0xFF)) return new String(bytes, StandardCharsets.UTF_16);
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            text = new String(bytes, Charset.forName("windows-1252"));
        }
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    private static boolean startsWith(byte[] bytes, int first, int second) {
        return bytes.length > 1 && (bytes[0] & 0xFF) == first && (bytes[1] & 0xFF) == second;
    }

    /** As PP's importer reads them. A quote in the wrong place ends the file there. */
    private static List<String[]> parse(String text, char delimiter) {
        List<String[]> lines = new ArrayList<>();
        try (var parser = CSVFormat.DEFAULT.builder().setDelimiter(delimiter).get().parse(new StringReader(text))) {
            for (CSVRecord line : parser) lines.add(line.values());
        } catch (IOException | UncheckedIOException | IllegalStateException e) {
            // A wrong separator does this too, so the other ones are still tried.
        }
        return lines;
    }

    /** The clean copy for PP: one separator, no short rows, the header in the same line. */
    String toCsv() throws IOException {
        StringBuilder text = new StringBuilder();
        try (CSVPrinter printer = new CSVPrinter(text, CSVFormat.DEFAULT.builder().setDelimiter(delimiter).get())) {
            for (int i = 0; i < skipLines; i++) printer.printRecord("skipped");
            if (header) printer.printRecord(names);
            for (String[] row : rows) printer.printRecord((Object[]) row);
        }
        return text.toString();
    }

    List<String> values(int column) {
        return rows.stream().map(row -> row[column].trim()).filter(value -> !value.isEmpty()).toList();
    }
}
