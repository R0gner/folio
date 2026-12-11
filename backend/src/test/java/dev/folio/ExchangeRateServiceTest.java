package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.service.CalculationService;
import dev.folio.service.ExchangeRateService;
import java.lang.reflect.Method;
import java.nio.file.Path;
import java.util.Optional;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.impl.ECBExchangeRateProvider;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** PP's ECB provider must persist into Folio's data dir, not the (missing) OSGi state location. */
class ExchangeRateServiceTest {

    @TempDir
    Path dataDir;

    @Test
    void ecbProviderStoresRatesInTheDataDir() throws Exception {
        try (ExchangeRateService fx = new ExchangeRateService(dataDir, new CalculationService(null, null), false, 22)) {
            fx.start();
            ECBExchangeRateProvider ecb = ExchangeRateProviderFactory.getProviders().stream()
                .filter(ECBExchangeRateProvider.class::isInstance).map(ECBExchangeRateProvider.class::cast)
                .findFirst().orElseThrow();
            Method storage = ECBExchangeRateProvider.class.getDeclaredMethod("getStorageFile");
            storage.setAccessible(true);
            @SuppressWarnings("unchecked")
            Optional<Path> file = (Optional<Path>) storage.invoke(ecb);
            assertEquals(Optional.of(dataDir.resolve("exchange-rates").resolve("ecb_exchange_rates.pb")), file);
        }
    }
}
