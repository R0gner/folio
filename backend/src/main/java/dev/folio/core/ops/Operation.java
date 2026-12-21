package dev.folio.core.ops;

import java.util.function.Function;
import name.abuchen.portfolio.model.Client;

/**
 * One domain write against the Portfolio Performance model, e.g. {@code account.create}.
 * An operation only maps and validates: locking, dry runs, snapshots, atomic saves, rollback and audit
 * are the executor's job, so every operation gets them identically.
 *
 * <p>{@link #apply} mutates {@code client} and must throw a {@link dev.folio.core.CoreErrors} exception for invalid input.
 * The executor runs it twice per commit: once on a throwaway copy ({@link OpContext#preview()} = true) to
 * validate the whole changeset, and once on the live client.
 */
public interface Operation<I> {

    String name();

    String description();

    Class<I> inputType();

    OpOutcome apply(Client client, I input, OpContext ctx);

    /**
     * Fetches what the operation needs from the network, null when it needs nothing. The executor runs it before
     * it takes any lock and hands the result to every {@link #apply} as {@link OpContext#prepared()}. Refs in the
     * input are not bound yet.
     */
    default Function<I, Object> preparation() {
        return null;
    }

    /** Audit action recorded when this operation is committed on its own. */
    default String auditAction() {
        return name().toUpperCase(java.util.Locale.ROOT).replace('.', '_');
    }

    @FunctionalInterface
    interface Body<I> {
        OpOutcome apply(Client client, I input, OpContext ctx);
    }

    static <I> Operation<I> of(String name, String description, Class<I> inputType, Body<I> body) {
        return of(name, description, inputType, null, body);
    }

    static <I> Operation<I> of(String name, String description, Class<I> inputType, String auditAction, Body<I> body) {
        return of(name, description, inputType, auditAction, null, body);
    }

    static <I> Operation<I> of(String name, String description, Class<I> inputType, String auditAction,
                               Function<I, Object> preparation, Body<I> body) {
        record Simple<I>(String name, String description, Class<I> inputType, String audit,
                         Function<I, Object> preparation, Body<I> body) implements Operation<I> {
            @Override
            public OpOutcome apply(Client client, I input, OpContext ctx) {
                return body.apply(client, input, ctx);
            }

            @Override
            public String auditAction() {
                return audit != null ? audit : Operation.super.auditAction();
            }
        }
        return new Simple<>(name, description, inputType, auditAction, preparation, body);
    }
}
