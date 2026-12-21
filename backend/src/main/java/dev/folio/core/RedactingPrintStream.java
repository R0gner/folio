package dev.folio.core;

import java.io.PrintStream;

/**
 * Masks API keys in console output. PP core logs provider errors itself (PortfolioLog prints to the console
 * without OSGi), and those can echo the request URL with the key.
 */
public final class RedactingPrintStream extends PrintStream {

    private RedactingPrintStream(PrintStream target) {
        super(target, true, target.charset());
    }

    /** Wraps System.out and System.err. */
    public static void install() {
        System.setOut(new RedactingPrintStream(System.out));
        System.setErr(new RedactingPrintStream(System.err));
    }

    /** Every println and stack trace of a PrintStream subclass ends up here. */
    @Override
    public void print(String s) {
        super.print(QuoteSourceCatalog.redact(String.valueOf(s)));
    }
}
