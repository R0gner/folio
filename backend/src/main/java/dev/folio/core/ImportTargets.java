package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.model.ImportModels.ImportOptions;
import dev.folio.core.model.ImportModels.ImportTarget;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.datatransfer.ImportAction;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;

/**
 * Depot and cash accounts of every document of an import. As in PP's import review a booking goes to an
 * account in its own currency; nobody has to name one that is the only choice.
 */
final class ImportTargets {

    private final Client client;
    private final ImportOptions options;

    ImportTargets(Client client, ImportOptions options) {
        this.client = client;
        this.options = options;
    }

    /** The target naming the document, else the one naming its bank, else the import's own. */
    Target of(String document, String bank) {
        List<ImportTarget> targets = options.targets() == null ? List.of() : options.targets();
        ImportTarget chosen = targets.stream().filter(t -> document.equals(t.document())).findFirst()
            .or(() -> targets.stream().filter(t -> t.document() == null && bank != null && bank.equals(t.bank())).findFirst())
            .orElse(null);
        String portfolioUuid = chosen != null ? chosen.portfolioUuid() : options.portfolioUuid();
        List<String> accountUuids = new ArrayList<>();
        if (chosen != null && chosen.accountUuids() != null) accountUuids.addAll(chosen.accountUuids());
        if (chosen == null && trimToNull(options.accountUuid()) != null) accountUuids.add(options.accountUuid());
        return new Target(portfolio(portfolioUuid), accountUuids.stream().map(this::account).toList());
    }

    private Portfolio portfolio(String uuid) {
        if (trimToNull(uuid) == null) return firstOrNull(portfolios());
        return client.getPortfolios().stream().filter(p -> uuid.trim().equals(p.getUUID())).findFirst()
            .orElseThrow(() -> new CoreValidationException(ErrorCode.ACCOUNT_NOT_FOUND, Map.of(), "Unknown portfolioUuid: " + uuid));
    }

    private Account account(String uuid) {
        return client.getAccounts().stream().filter(a -> uuid != null && uuid.trim().equals(a.getUUID())).findFirst()
            .orElseThrow(() -> new CoreValidationException(ErrorCode.ACCOUNT_NOT_FOUND, Map.of(), "Unknown accountUuid: " + uuid));
    }

    private List<Portfolio> portfolios() {
        return client.getActivePortfolios().isEmpty() ? client.getPortfolios() : client.getActivePortfolios();
    }

    private List<Account> accounts() {
        return client.getActiveAccounts().isEmpty() ? client.getAccounts() : client.getActiveAccounts();
    }

    private static <T> T firstOrNull(List<T> list) {
        return list.isEmpty() ? null : list.get(0);
    }

    /** Null from any of the getters: the file has nothing that fits. */
    final class Target implements ImportAction.Context {
        private final Portfolio portfolio;
        private final List<Account> preferred;

        private Target(Portfolio portfolio, List<Account> chosen) {
            this.portfolio = portfolio;
            this.preferred = new ArrayList<>(chosen);
            if (portfolio != null && portfolio.getReferenceAccount() != null) preferred.add(portfolio.getReferenceAccount());
        }

        @Override
        public Account getAccount(String currency) {
            return first(currency, null);
        }

        @Override
        public Account getSecondaryAccount(String currency) {
            return first(currency, getAccount(currency));
        }

        private Account first(String currency, Account except) {
            List<Account> candidates = new ArrayList<>(preferred);
            candidates.addAll(accounts());
            return candidates.stream().filter(a -> a != except && a.getCurrencyCode().equals(currency)).findFirst().orElse(null);
        }

        @Override
        public Portfolio getPortfolio() {
            return portfolio;
        }

        @Override
        public Portfolio getSecondaryPortfolio() {
            return portfolios().stream().filter(p -> p != portfolio).findFirst().orElse(null);
        }
    }
}
