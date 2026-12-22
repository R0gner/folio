package dev.folio.service;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.LiveModels.LiveSettings;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Whether Folio loads live quotes: one switch for the whole server, on until somebody turns it off. */
public final class LiveSettingsService {

    private static final Logger log = LoggerFactory.getLogger(LiveSettingsService.class);
    private static final ObjectMapper MAPPER =
        new ObjectMapper().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);

    /** A switch has no edit to lose, so it is saved without a revision: the last press wins. */
    private final SettingsStore<LiveSettings> store;
    private volatile @Nullable LiveSettings current;

    public LiveSettingsService(Path dataDir) {
        this.store = SettingsStore.of(dataDir.resolve("live-quotes").resolve("settings.json"), "live quote settings",
            new SettingsStore.Codec<>() {
                @Override
                public LiveSettings decode(byte[] bytes) {
                    try {
                        return MAPPER.readValue(bytes, LiveSettings.class);
                    } catch (IOException e) {
                        // Not the default: whoever turned live quotes off must not get requests to sources again.
                        log.warn("Live quotes stay off, their settings cannot be read: {}", e.getMessage());
                        return new LiveSettings(false);
                    }
                }

                @Override
                public byte[] encode(LiveSettings value) throws IOException {
                    return MAPPER.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
                }

                @Override
                public LiveSettings empty() {
                    return new LiveSettings(true);
                }
            });
    }

    public LiveSettings get() {
        LiveSettings known = current;
        if (known != null) return known;
        try {
            return current = store.read().value();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public boolean enabled() {
        return get().enabled();
    }

    public LiveSettings setEnabled(boolean enabled) throws IOException {
        return store.update(null, old -> new LiveSettings(enabled), saved -> current = saved).value();
    }
}
