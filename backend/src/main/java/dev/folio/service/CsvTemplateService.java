package dev.folio.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.CsvModels.CsvTemplate;
import dev.folio.core.model.CsvModels.CsvTemplatesDocument;
import dev.folio.core.model.Nullable;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** The user's CSV templates: one list for the whole server, as a bank's file has nothing to do with a portfolio. */
public final class CsvTemplateService {

    static final int MAX_TEMPLATES = 100;
    static final int MAX_NAME = 80;
    static final int MAX_COLUMNS = 200;

    private static final Logger log = LoggerFactory.getLogger(CsvTemplateService.class);
    private static final int SCHEMA = 1;
    private static final ObjectMapper MAPPER =
        new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    /** Saved without a revision: a template is replaced as a whole, the last one wins. */
    private final SettingsStore<CsvTemplatesDocument> store;

    public CsvTemplateService(Path dataDir) {
        this.store = SettingsStore.of(dataDir.resolve("csv-templates.json"), "CSV templates",
            new SettingsStore.Codec<>() {
                @Override
                public CsvTemplatesDocument decode(byte[] bytes) throws IOException {
                    CsvTemplatesDocument doc = MAPPER.readValue(bytes, CsvTemplatesDocument.class);
                    if (doc == null || doc.schema() != SCHEMA || doc.templates() == null) throw new IOException("unknown schema");
                    return doc;
                }

                @Override
                public byte[] encode(CsvTemplatesDocument value) throws IOException {
                    return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
                }

                @Override
                public CsvTemplatesDocument empty() {
                    return new CsvTemplatesDocument(SCHEMA, List.of());
                }
            });
    }

    /** The newest first. An import goes on without them when they cannot be read; saving one then fails. */
    public List<CsvTemplate> list() {
        try {
            return store.read().value().templates();
        } catch (IOException e) {
            log.warn("CSV templates cannot be read: {}", e.getMessage());
            return List.of();
        }
    }

    /** Adds a template, or replaces the one of this name. */
    public List<CsvTemplate> save(String name, @Nullable CsvMapping mapping) {
        String key = name == null ? "" : name.trim();
        if (key.isEmpty() || key.length() > MAX_NAME) {
            throw new ValidationException("A template name needs 1 to " + MAX_NAME + " characters.");
        }
        if (PortfolioImportAdapter.isPreset(key)) {
            throw new ValidationException("'" + key + "' is the name of a CSV preset. Choose another one.");
        }
        if (mapping == null || mapping.columns() == null || mapping.columns().stream().noneMatch(c -> c != null && c.field() != null)) {
            throw new ValidationException("A template needs at least one column with a field.");
        }
        if (mapping.columns().size() > MAX_COLUMNS || mapping.columns().contains(null)
            || mapping.types() != null && (mapping.types().size() > MAX_COLUMNS || mapping.types().contains(null))) {
            throw new ValidationException("A template can have at most " + MAX_COLUMNS + " columns and as many types.");
        }
        return change(templates -> {
            templates.removeIf(t -> t.name().equalsIgnoreCase(key));
            if (templates.size() >= MAX_TEMPLATES) throw new ValidationException("There can be at most " + MAX_TEMPLATES + " templates.");
            templates.addFirst(new CsvTemplate(key, mapping));
        });
    }

    public List<CsvTemplate> delete(String name) {
        return change(templates -> templates.removeIf(t -> t.name().equalsIgnoreCase(name.trim())));
    }

    private List<CsvTemplate> change(java.util.function.Consumer<List<CsvTemplate>> edit) {
        try {
            return store.update(null, old -> {
                List<CsvTemplate> templates = new ArrayList<>(old.templates());
                edit.accept(templates);
                return new CsvTemplatesDocument(SCHEMA, List.copyOf(templates));
            }).value().templates();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
