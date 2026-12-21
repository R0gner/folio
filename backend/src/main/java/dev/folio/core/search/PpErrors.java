package dev.folio.core.search;

import dev.folio.core.RedactingPrintStream;
import dev.folio.core.model.Nullable;
import java.io.PrintStream;
import java.util.concurrent.Callable;
import name.abuchen.portfolio.online.RateLimitExceededException;
import name.abuchen.portfolio.util.WebAccess.WebAccessException;
import org.eclipse.core.runtime.IStatus;

/**
 * Makes the errors visible that PP's search providers swallow: most of them log a failed request
 * ({@code PortfolioLog.error}) and return an empty list, so a rate limit would look like "no hits". Outside
 * Eclipse that log is {@code System.out.println(IStatus)} and the stack trace of its exception, which is where they
 * are picked up, per thread.
 */
final class PpErrors {

    private static final int TOO_MANY_REQUESTS = 429;
    private static final ThreadLocal<Exception[]> SWALLOWED = new ThreadLocal<>();

    private PpErrors() {}

    /** Runs {@code call} and rethrows the error it swallowed, unless it found something anyway. */
    static <T extends java.util.Collection<?>> T surface(Callable<T> call) throws Exception {
        install();
        Exception[] slot = new Exception[1];
        SWALLOWED.set(slot);
        try {
            T result = call.call();
            if (slot[0] != null && (result == null || result.isEmpty())) throw slot[0];
            return result;
        } finally {
            SWALLOWED.remove();
        }
    }

    static boolean isRateLimit(@Nullable Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof RateLimitExceededException
                || (t instanceof WebAccessException w && w.getHttpErrorCode() == TOO_MANY_REQUESTS)) return true;
        }
        return false;
    }

    /** Checked on every call: the log file and test runners replace System.out after class loading. */
    private static synchronized void install() {
        if (!(System.out instanceof Tap)) System.setOut(new Tap(System.out));
    }

    private static final class Tap extends RedactingPrintStream {

        Tap(PrintStream console) {
            super(console);
        }

        @Override
        public void println(Object x) {
            Exception[] slot = SWALLOWED.get();
            if (slot != null) {
                if (x instanceof IStatus status && status.getException() instanceof Exception e) {
                    if (slot[0] == null) slot[0] = e;
                    return;
                }
                // The stack trace of an error just picked up; whoever asked reports it.
                if (slot[0] != null) return;
            }
            super.println(x);
        }
    }
}
