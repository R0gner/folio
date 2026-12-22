package dev.folio.core.ops;

import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.search.OfferResolver;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Every write Folio offers, by name. REST ({@code POST /files/{id}/changes}) and MCP
 * ({@code folio_apply_changes}) both dispatch through this catalog, so an operation added here is
 * reachable from both without further wiring.
 */
public final class OperationCatalog {

    private final Map<String, Operation<?>> byName = new LinkedHashMap<>();

    /** @param offers asked only when an operation runs; turns the offer ids of the security search into securities */
    public OperationCatalog(PortfolioWriteAdapter writeAdapter, PortfolioImportAdapter importAdapter,
                            Supplier<? extends OfferResolver> offers) {
        List<Operation<?>> ops = new ArrayList<>();
        ops.addAll(FileOps.all());
        ops.addAll(AccountOps.all());
        ops.addAll(InstrumentOps.all(writeAdapter));
        ops.add(CreateFromSearch.operation(offers));
        ops.add(SetQuoteSource.operation(offers));
        ops.addAll(TransactionOps.all(writeAdapter));
        ops.addAll(TaxonomyOps.all());
        ops.addAll(WatchlistOps.all());
        ops.addAll(ReportingPeriodOps.all());
        ops.addAll(ClientFilterOps.all());
        ops.addAll(PlanOps.all());
        ops.addAll(AttributeOps.all());
        ops.addAll(ImportOps.all(importAdapter));
        for (Operation<?> op : ops) {
            if (byName.put(op.name(), op) != null) {
                throw new IllegalStateException("Duplicate operation " + op.name());
            }
        }
    }

    public List<Operation<?>> all() {
        return Collections.unmodifiableList(new ArrayList<>(byName.values()));
    }

    public Operation<?> find(String name) {
        return name == null ? null : byName.get(name.trim());
    }

    @SuppressWarnings("unchecked")
    public <I> Operation<I> get(String name) {
        Operation<?> op = byName.get(name);
        if (op == null) throw new IllegalArgumentException("Unknown operation " + name);
        return (Operation<I>) op;
    }
}
