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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.ToIntFunction;
import java.util.regex.Pattern;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVPrinter;
import org.apache.commons.csv.CSVRecord;

/**
 * The rows of a CSV file. PP's importer wants UTF-8, a known separator, the header in a known line and no row
 * shorter than it (it throws otherwise); brokers write what they like. So the file is read here and handed to PP
 * as a clean copy, which starts with the header. Line numbers are those of the user's file, empty lines included.
 *
 * @param skipLines   lines before the header, or before the first row without one
 * @param names       the header, or empty names without one; every row has at least as many values
 * @param rowLines    the line each row starts in, from 1
 * @param unreadable  lines left out because their quotes do not add up, from 1
 */
record CsvTable(char delimiter, int skipLines, boolean header, List<String> names, List<String[]> rows, List<Integer> rowLines,
                List<Integer> unreadable) {

    /** @param unsure its quotes do not add up, so a value may have been split in the wrong place */
    private record Line(int number, String[] values, boolean unsure) {}

    /** The text of a file, taken apart once for every separator: each template looks at it again. */
    static final class Source {

        private final String text;
        private final Map<Character, List<Line>> lines = new HashMap<>();

        Source(byte[] bytes) {
            text = decode(bytes);
        }

        private List<Line> lines(char delimiter) {
            return lines.computeIfAbsent(delimiter, d -> parse(text, d));
        }
    }

    static final List<Character> DELIMITERS = List.of(',', ';', '\t', '|');
    /** Exports start with an account number, a period, a balance; a header further down is none. */
    private static final int MAX_SKIP = 30;

    /**
     * Reads the file; null for whatever is to be found out.
     *
     * @param knownNames how many of a line's values are names of columns
     */
    static CsvTable read(Source source, Character delimiter, Integer skipLines, Boolean header, ToIntFunction<List<String>> knownNames) {
        CsvTable best = null;
        int bestScore = -1;
        for (char candidate : delimiter != null ? List.of(delimiter) : DELIMITERS) {
            List<Line> lines = source.lines(candidate);
            if (lines.isEmpty()) continue;
            int skip = skipLines != null ? firstAfter(skipLines, lines) : headerLine(lines, knownNames);
            String[] first = lines.get(skip).values();
            int score = knownNames.applyAsInt(List.of(first));
            // Without any known name the one that gives more columns: a comma also splits amounts.
            boolean better = best == null || score > bestScore || (score == bestScore && first.length > best.names.size());
            if (!better) continue;
            boolean named = header != null ? header : score > 0 || Arrays.stream(first).noneMatch(CsvDates::isDate);
            best = of(candidate, skip, named, lines);
            bestScore = score;
        }
        return best != null ? best : new CsvTable(delimiter != null ? delimiter : ',', 0, true, List.of(), List.of(), List.of(), List.of());
    }

    private static CsvTable of(char delimiter, int skip, boolean header, List<Line> lines) {
        List<Line> all = lines.subList(header ? skip + 1 : skip, lines.size());
        int width = header ? lines.get(skip).values().length
            : all.stream().filter(line -> !line.unsure()).mapToInt(line -> line.values().length).max().orElse(0);
        // With another number of columns than the others, its values may stand in the wrong ones.
        List<Line> rows = all.stream().filter(line -> !line.unsure() || line.values().length == width).toList();
        List<String> names = header ? List.of(lines.get(skip).values()) : Collections.nCopies(width, "");
        return new CsvTable(delimiter, lines.get(skip).number() - 1, header, names,
            rows.stream().map(Line::values).map(row -> row.length < width ? padded(row, width) : row).toList(),
            rows.stream().map(Line::number).toList(),
            all.stream().filter(line -> line.unsure() && line.values().length != width).map(Line::number).toList());
    }

    private static int firstAfter(int skipLines, List<Line> lines) {
        for (int i = 0; i < lines.size(); i++) {
            if (lines.get(i).number() > skipLines) return i;
        }
        return lines.size() - 1;
    }

    private static String[] padded(String[] row, int width) {
        String[] full = Arrays.copyOf(row, width);
        Arrays.fill(full, row.length, width, "");
        return full;
    }

    private static int headerLine(List<Line> lines, ToIntFunction<List<String>> knownNames) {
        int best = 0;
        int bestScore = 0;
        for (int i = 0; i < Math.min(lines.size(), MAX_SKIP); i++) {
            int score = knownNames.applyAsInt(List.of(lines.get(i).values()));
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

    /**
     * The lines that are not empty; a value in quotes can go on over several. PP stops at the first quote in the wrong
     * place. Here only its own line is read differently, so the rest of the file still counts.
     */
    private static List<Line> parse(String text, char delimiter) {
        List<Integer> starts = lineStarts(text);
        List<Line> lines = new ArrayList<>();
        int next = 0;
        while (next < starts.size()) {
            int from = next;
            try (var parser = CSVFormat.DEFAULT.builder().setDelimiter(delimiter).get().parse(from(text, starts.get(from)))) {
                for (CSVRecord line : parser) {
                    lines.add(new Line(notEmpty(text, starts, next) + 1, line.values(), false));
                    next = from + (int) parser.getCurrentLineNumber();
                }
                return lines;
            } catch (IOException | UncheckedIOException | IllegalStateException e) {
                int broken = notEmpty(text, starts, next);
                int end = broken + 1 < starts.size() ? starts.get(broken + 1) : text.length();
                lines.add(new Line(broken + 1, repaired(text.substring(starts.get(broken), end), delimiter), true));
                next = broken + 1;
            }
        }
        return lines;
    }

    /** A line with a quote in the wrong place: what follows a closing quote belongs to the value, else quotes are text. */
    private static String[] repaired(String line, char delimiter) {
        CSVFormat.Builder format = CSVFormat.DEFAULT.builder().setDelimiter(delimiter);
        try (var parser = format.setTrailingData(true).get().parse(new StringReader(line))) {
            return parser.iterator().next().values();
        } catch (IOException | UncheckedIOException | IllegalStateException e) {
            String[] values = line.replaceAll("[\\r\\n]+$", "").split(Pattern.quote(String.valueOf(delimiter)), -1);
            return Arrays.stream(values).map(v -> v.length() > 1 && v.startsWith("\"") && v.endsWith("\"") ? v.substring(1, v.length() - 1) : v)
                .toArray(String[]::new);
        }
    }

    private static StringReader from(String text, int start) throws IOException {
        StringReader reader = new StringReader(text);
        reader.skip(start);
        return reader;
    }

    /** The first line from {@code index} on that has something in it. */
    private static int notEmpty(String text, List<Integer> starts, int index) {
        int i = index;
        while (i + 1 < starts.size() && "\r\n".indexOf(text.charAt(starts.get(i))) >= 0) i++;
        return i;
    }

    private static List<Integer> lineStarts(String text) {
        List<Integer> starts = new ArrayList<>();
        int start = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c != '\n' && (c != '\r' || i + 1 < text.length() && text.charAt(i + 1) == '\n')) continue;
            starts.add(start);
            start = i + 1;
        }
        if (start < text.length()) starts.add(start);
        return starts;
    }

    /** The clean copy for PP: one separator, no short rows, nothing before the header. */
    String toCsv() throws IOException {
        StringBuilder text = new StringBuilder();
        try (CSVPrinter printer = new CSVPrinter(text, CSVFormat.DEFAULT.builder().setDelimiter(delimiter).get())) {
            if (header) printer.printRecord(names);
            for (String[] row : rows) printer.printRecord((Object[]) row);
        }
        return text.toString();
    }

    List<String> values(int column) {
        return rows.stream().map(row -> row[column].trim()).filter(value -> !value.isEmpty()).toList();
    }
}
