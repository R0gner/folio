package dev.folio.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.CoreModels.BenchmarkSecurity;
import dev.folio.core.model.CoreModels.BenchmarksResponse;
import dev.folio.core.model.Nullable;
import dev.folio.core.report.BenchmarkReports;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;

/**
 * The securities a file's performance chart is compared with, kept beside the portfolio file so that every device
 * shows the same ones. A plain choice of the view: the last one wins, and an unreadable document counts as none.
 */
public final class BenchmarkService {

    /** What {@code benchmarks/<fileId>.json} holds. */
    private record Document(List<String> securityUuids) {
        private Document {
            securityUuids = securityUuids == null ? List.of() : securityUuids.stream().filter(Objects::nonNull).toList();
        }
    }

    private static final ObjectMapper MAPPER =
        new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    private static final SettingsStore.Codec<Document> CODEC = new SettingsStore.Codec<>() {
        @Override
        public Document decode(byte[] bytes) {
            try {
                Document doc = MAPPER.readValue(bytes, Document.class);
                return doc == null ? empty() : doc;
            } catch (IOException e) {
                return empty();
            }
        }

        @Override
        public byte[] encode(Document value) throws IOException {
            return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
        }

        @Override
        public Document empty() {
            return new Document(List.of());
        }
    };

    private final PortfolioRegistry registry;

    public BenchmarkService(PortfolioRegistry registry) {
        this.registry = registry;
    }

    /** Without securities that were deleted since. */
    public BenchmarksResponse get(String fileId) throws IOException {
        registry.require(fileId);
        List<String> stored = store(registry.dataDir(), fileId).read().value().securityUuids();
        return registry.readLocked(fileId, managed -> new BenchmarksResponse(fileId, managed.client().getSecurities().stream()
            .filter(s -> stored.contains(s.getUUID()))
            .map(s -> new BenchmarkSecurity(s.getUUID(), s.getName()))
            .sorted(java.util.Comparator.comparingInt(b -> stored.indexOf(b.securityUuid())))
            .limit(BenchmarkReports.MAX)
            .toList()));
    }

    /** Replaces the choice, in the order given. */
    public BenchmarksResponse save(String fileId, @Nullable List<String> securityUuids) throws IOException {
        if (securityUuids == null) throw new ValidationException("'securityUuids' is required.");
        List<String> chosen = securityUuids.stream().distinct().toList();
        ManagedPortfolio managed = registry.require(fileId);
        // Held so that a file being deleted does not get its choice back.
        managed.lock().readLock().lock();
        try {
            if (managed.isDeleted()) registry.require(fileId);
            BenchmarkReports.resolve(managed.client(), chosen);
            store(registry.dataDir(), fileId).update(null, old -> new Document(chosen));
        } catch (CoreValidationException e) {
            throw new ValidationException(e.code(), e.params(), e.getMessage());
        } finally {
            managed.lock().readLock().unlock();
        }
        return get(fileId);
    }

    /** The conflict code is never used: no caller passes an expected version. */
    static SettingsStore<Document> store(Path dataDir, String fileId) {
        return SettingsStore.of(FileSidecars.benchmarksFile(dataDir, fileId), "benchmarks", CODEC, false,
            ErrorCode.FILE_CHANGED);
    }
}
