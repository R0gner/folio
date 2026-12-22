package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import name.abuchen.portfolio.model.Client;

/** Independent copies of a loaded portfolio: previews of a write, and reports with live quotes. */
final class WorkingCopies {

    private final PortfolioClientAdapter adapter;

    WorkingCopies(PortfolioClientAdapter adapter) {
        this.adapter = adapter;
    }

    /**
     * Loads an independent Client from the exact bytes Folio last loaded or saved. The SHA-256 check makes
     * sure a copy never comes from an external edit the watcher has not reloaded yet.
     */
    Client load(ManagedPortfolio managed) throws IOException {
        byte[] bytes;
        try {
            bytes = Files.readAllBytes(managed.path());
        } catch (NoSuchFileException e) {
            throw new OptimisticLockConflictException(ErrorCode.FILE_MISSING, java.util.Map.of("file", managed.fileId()),
                "Portfolio file '" + managed.fileId()
                + "' no longer exists on disk (externally deleted or renamed). Refusing to write.");
        }
        if (!PersistenceService.sha256(bytes).equals(managed.loadedSha256())) {
            throw PersistenceService.externalChange(managed,
                "(disk content differs from loaded state); retry after it has been reloaded.");
        }
        if (managed.password() == null || managed.password().length == 0) {
            Client loaded = adapter.tryLoadCompressedBinary(bytes);
            if (loaded != null) {
                return loaded;
            }
        }
        Path dir = Files.createTempDirectory("folio-changeset-");
        Path copy = dir.resolve(managed.path().getFileName());
        try {
            Files.write(copy, bytes);
            return adapter.load(copy, managed.password());
        } finally {
            Files.deleteIfExists(copy);
            Files.deleteIfExists(dir);
        }
    }
}
