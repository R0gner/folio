package dev.folio.service;

import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * Copies everything written to stdout/stderr (Folio's log and PP core's fallback output) into
 * {@code <dataDir>/logs/folio.log}, rotated by size, so the log survives container redeploys.
 * The console output stays as it is ({@code docker logs}).
 */
public final class RotatingLogFile extends OutputStream {

    private final Path file;
    private final long maxBytes;
    private final int keep;
    private OutputStream out;
    private long size;

    private RotatingLogFile(Path file, long maxBytes, int keep) throws IOException {
        this.file = file;
        this.maxBytes = maxBytes;
        this.keep = keep;
        Files.createDirectories(file.getParent());
        open();
    }

    /** Tees System.out and System.err into the file; keeps the console streams on any error. */
    public static void install(Path dataDir) {
        try {
            RotatingLogFile sink = new RotatingLogFile(dataDir.resolve("logs").resolve("folio.log"), 5L << 20, 5);
            System.setOut(new PrintStream(new Tee(System.out, sink), true, StandardCharsets.UTF_8));
            System.setErr(new PrintStream(new Tee(System.err, sink), true, StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException e) {
            System.err.println("Folio: log file disabled: " + e);
        }
    }

    private void open() throws IOException {
        out = new FileOutputStream(file.toFile(), true);
        size = Files.size(file);
    }

    @Override
    public synchronized void write(int b) throws IOException {
        write(new byte[] { (byte) b }, 0, 1);
    }

    @Override
    public synchronized void write(byte[] b, int off, int len) throws IOException {
        if (size + len > maxBytes) rotate();
        out.write(b, off, len);
        size += len;
    }

    @Override
    public synchronized void flush() throws IOException {
        out.flush();
    }

    private void rotate() throws IOException {
        out.close();
        for (int i = keep - 1; i >= 1; i--) {
            Path from = file.resolveSibling(file.getFileName() + "." + i);
            if (Files.exists(from)) {
                Files.move(from, file.resolveSibling(file.getFileName() + "." + (i + 1)), StandardCopyOption.REPLACE_EXISTING);
            }
        }
        Files.move(file, file.resolveSibling(file.getFileName() + ".1"), StandardCopyOption.REPLACE_EXISTING);
        open();
    }

    /** Writes to the console and the file; a failing file never blocks console output. */
    private static final class Tee extends OutputStream {
        private final OutputStream console;
        private final OutputStream file;

        Tee(OutputStream console, OutputStream file) {
            this.console = console;
            this.file = file;
        }

        @Override
        public void write(int b) throws IOException {
            console.write(b);
            try {
                file.write(b);
            } catch (IOException ignored) {
                // disk full etc.: console still works
            }
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            console.write(b, off, len);
            try {
                file.write(b, off, len);
            } catch (IOException ignored) {
                // disk full etc.: console still works
            }
        }

        @Override
        public void flush() throws IOException {
            console.flush();
            try {
                file.flush();
            } catch (IOException ignored) {
                // ignore
            }
        }
    }
}
