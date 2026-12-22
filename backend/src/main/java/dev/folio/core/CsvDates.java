package dev.folio.core;

import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter.FieldFormat;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.datatransfer.csv.CSVExtractor;

/**
 * Date formats of a CSV column. PP takes the first of its formats that reads the first value, leniently, so
 * "15.06.2026" becomes year 15 and "2025-02-29" becomes 1 March. Here a format has to read the values strictly, and
 * when two of them read the same values as different days ("01/02/2025") the caller hears about both.
 */
final class CsvDates {

    /** PP's own formats, strict. */
    private static final List<FieldFormat> FORMATS = formats();

    private CsvDates() {}

    private static List<FieldFormat> formats() {
        CSVExtractor extractor = new CSVImporter(new Client(), null).getExtractors().stream()
            .filter(e -> e.getField("date") != null).findFirst().orElseThrow();
        List<FieldFormat> strict = new ArrayList<>();
        for (FieldFormat format : extractor.getField("date").getAvailableFieldFormats()) {
            if (!(format.getFormat() instanceof SimpleDateFormat shared)) continue;
            SimpleDateFormat copy = (SimpleDateFormat) shared.clone();
            copy.setLenient(false);
            strict.add(new FieldFormat(format.getCode(), format.toString(), copy));
        }
        return List.copyOf(strict);
    }

    /** The format with PP's code, for one import (a date format is not safe to share); null if there is none. */
    static FieldFormat strict(String code) {
        return FORMATS.stream().filter(f -> f.getCode().equals(code)).findFirst()
            .map(f -> new FieldFormat(f.getCode(), f.toString(), (SimpleDateFormat) f.getFormat().clone())).orElse(null);
    }

    static boolean isDate(String value) {
        return !readings(List.of(value.trim())).isEmpty();
    }

    /**
     * Codes of the formats that read most of the values, one for every way to understand them, best first. More than
     * one: the values do not say which is meant. None: these are no dates.
     */
    static List<String> readings(List<String> values) {
        Map<List<LocalDate>, String> found = new LinkedHashMap<>();
        int most = 1;
        for (FieldFormat shared : FORMATS) {
            SimpleDateFormat format = (SimpleDateFormat) shared.getFormat().clone();
            List<LocalDate> dates = new ArrayList<>(values.size());
            int read = 0;
            for (String value : values) {
                LocalDate date = date(format, value);
                dates.add(date);
                if (date != null) read++;
            }
            if (read > most) found.clear();
            if (read >= most) {
                most = read;
                found.putIfAbsent(dates, shared.getCode());
            }
        }
        return List.copyOf(found.values());
    }

    private static LocalDate date(SimpleDateFormat format, String value) {
        ParsePosition end = new ParsePosition(0);
        Date parsed = format.parse(value, end);
        // PP drops what follows, which is fine for a time only.
        if (parsed == null || end.getIndex() < value.length() && " T,".indexOf(value.charAt(end.getIndex())) < 0) return null;
        LocalDate date = LocalDate.ofInstant(parsed.toInstant(), ZoneId.systemDefault());
        // "01.02.25" is not the year 25.
        return date.getYear() < 1900 || date.getYear() > 2200 ? null : date;
    }
}
