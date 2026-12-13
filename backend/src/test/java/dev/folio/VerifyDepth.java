package dev.folio;

import net.jqwik.api.lifecycle.AroundPropertyHook;
import net.jqwik.api.lifecycle.PropertyAttributes;
import net.jqwik.api.lifecycle.PropertyExecutionResult;
import net.jqwik.api.lifecycle.PropertyExecutor;
import net.jqwik.api.lifecycle.PropertyLifecycleContext;

/**
 * One switch for quick vs. deep verification. Per PR ({@code ./gradlew test}) a property runs its default tries
 * (junit-platform.properties) with a fixed seed, so CI is deterministic. Nightly ({@code -Pdeep}, sets
 * {@code folio.verify.deep}) runs {@link #DEEP_TRIES} with a fresh seed; a failure prints the seed to replay.
 */
public final class VerifyDepth implements AroundPropertyHook {

    public static final boolean DEEP = Boolean.getBoolean("folio.verify.deep");
    static final int DEEP_TRIES = 2000;
    private static final String PR_SEED = "20261213";

    @Override
    public PropertyExecutionResult aroundProperty(PropertyLifecycleContext context, PropertyExecutor property) {
        PropertyAttributes attributes = context.attributes();
        if (DEEP) {
            attributes.setTries(DEEP_TRIES);
        } else if (attributes.seed().isEmpty()) {
            attributes.setSeed(PR_SEED);
        }
        return property.execute();
    }

    @Override
    public int aroundPropertyProximity() {
        return -100; // outermost: attributes must be set before jqwik reads them
    }
}
