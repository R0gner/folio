package dev.folio.core;

import java.util.stream.Stream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;

/**
 * The named lists in a file's settings. PP's {@code getConfigurationSet} adds a missing list to a plain
 * {@code HashMap}; reads run side by side under the read lock, so they must not go through it unchecked.
 */
public final class ConfigurationSets {

    private ConfigurationSets() {}

    /** The entries of a list, none when the file does not have it. Leaves the client unchanged. */
    public static Stream<Configuration> read(Client client, String key) {
        return client.getSettings().hasConfigurationSet(key) ? forUpdate(client, key).getConfigurations() : Stream.empty();
    }

    /** The list itself, added when missing: only for operations, which run alone on a working copy. */
    public static ConfigurationSet forUpdate(Client client, String key) {
        return client.getSettings().getConfigurationSet(key);
    }
}
