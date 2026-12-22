package dev.folio.fixtures;

import dev.folio.core.PortfolioClientAdapter;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import name.abuchen.portfolio.model.Client;

/**
 * folio-fixtures: writes the named test scenarios as real PP files (saved by PP's own ClientFactory, so PP
 * desktop opens them). Deterministic for a given seed and reference date.
 *
 * <pre>
 * folio-fixtures --list
 * folio-fixtures &lt;preset&gt; --out &lt;file&gt; [--seed N] [--format xml|portfolio] [--as-of YYYY-MM-DD] [--scale X]
 *     [--amount-factor N] [--password PW]
 * folio-fixtures &lt;preset&gt;[,&lt;preset&gt;...] --out-dir &lt;dir&gt; [same options]
 * </pre>
 */
public final class FixturesCli {

    private static final String USAGE = """
        Usage:
          folio-fixtures --list
          folio-fixtures <preset> --out <file> [--seed N] [--format xml|portfolio] [--as-of YYYY-MM-DD] [--scale X]
          folio-fixtures <preset>[,<preset>...] --out-dir <dir> [--seed N] [--format xml|portfolio] [--as-of ...] [--scale X]

        --format   xml (default; or taken from the --out extension) or portfolio (PP binary, compressed)
        --seed     random seed (default %d); same seed + as-of = byte-identical XML
        --as-of    last date of generated data (default %s)
        --scale    size factor for large/huge (default 1)
        --password encrypts the file with this password (needs format portfolio)
        --amount-factor  whole number that multiplies all amounts and share counts; prices and ids stay (default 1)
        """.formatted(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF);

    public static void main(String[] args) {
        try {
            System.exit(run(args));
        } catch (IllegalArgumentException e) {
            System.err.println("folio-fixtures: " + e.getMessage());
            System.err.print(USAGE);
            System.exit(2);
        } catch (IOException e) {
            System.err.println("folio-fixtures: " + e.getMessage());
            System.exit(1);
        }
    }

    static int run(String[] args) throws IOException {
        String presetArg = null;
        Path out = null;
        Path outDir = null;
        String format = null;
        long seed = Presets.DEFAULT_SEED;
        LocalDate asOf = Presets.DEFAULT_AS_OF;
        double scale = 1;
        int amountFactor = 1;
        String password = null;
        for (int i = 0; i < args.length; i++) {
            String a = args[i];
            switch (a) {
                case "--list" -> {
                    for (Presets.Preset p : Presets.all()) System.out.printf("%-16s %s%n", p.name(), p.description());
                    return 0;
                }
                case "-h", "--help" -> {
                    System.out.print(USAGE);
                    return 0;
                }
                case "--out" -> out = Path.of(value(args, ++i, a));
                case "--out-dir" -> outDir = Path.of(value(args, ++i, a));
                case "--format" -> format = value(args, ++i, a).toLowerCase(Locale.ROOT);
                case "--seed" -> seed = Long.parseLong(value(args, ++i, a));
                case "--as-of" -> asOf = LocalDate.parse(value(args, ++i, a));
                case "--scale" -> scale = Double.parseDouble(value(args, ++i, a));
                case "--password" -> password = value(args, ++i, a);
                case "--amount-factor" -> amountFactor = Integer.parseInt(value(args, ++i, a));
                default -> {
                    if (a.startsWith("-") || presetArg != null) throw new IllegalArgumentException("unexpected argument " + a);
                    presetArg = a;
                }
            }
        }
        if (amountFactor < 1) throw new IllegalArgumentException("--amount-factor must be 1 or more");
        if (presetArg == null) throw new IllegalArgumentException("missing preset (see --list)");
        List<Presets.Preset> presets = new ArrayList<>();
        for (String name : presetArg.split(",")) {
            presets.add(Presets.find(name.trim()).orElseThrow(
                () -> new IllegalArgumentException("unknown preset '" + name.trim() + "' (see --list)")));
        }
        if ((out == null) == (outDir == null)) throw new IllegalArgumentException("give exactly one of --out or --out-dir");
        if (out != null && presets.size() > 1) throw new IllegalArgumentException("--out takes one preset; use --out-dir");
        if (format == null) format = out != null && out.toString().endsWith(".portfolio") ? "portfolio" : "xml";
        if (!format.equals("xml") && !format.equals("portfolio")) throw new IllegalArgumentException("unknown format " + format);
        if (password != null && !format.equals("portfolio")) throw new IllegalArgumentException("--password needs --format portfolio");

        for (Presets.Preset p : presets) {
            Path target = out != null ? out : outDir.resolve(p.name() + "." + format);
            write(p, target, format.equals("xml"), seed, asOf, scale, amountFactor, password);
        }
        return 0;
    }

    private static void write(Presets.Preset preset, Path target, boolean xml, long seed, LocalDate asOf, double scale,
                              int amountFactor, String password) throws IOException {
        long t0 = System.nanoTime();
        Client client = preset.build(seed, asOf, scale);
        if (amountFactor > 1) AmountScaler.scale(client, amountFactor);
        long t1 = System.nanoTime();
        Path parent = target.toAbsolutePath().getParent();
        if (parent != null) Files.createDirectories(parent);
        if (password == null) new PortfolioClientAdapter().saveNew(client, target, xml);
        else new PortfolioClientAdapter().saveNew(client, target, password.toCharArray());
        long t2 = System.nanoTime();
        System.out.printf(Locale.ROOT, "%s -> %s (%,d bytes; build %d ms, save %d ms) %s%n", preset.name(), target,
            Files.size(target), (t1 - t0) / 1_000_000, (t2 - t1) / 1_000_000, ClientStats.of(client).summary());
    }

    private static String value(String[] args, int i, String flag) {
        if (i >= args.length) throw new IllegalArgumentException(flag + " needs a value");
        return args[i];
    }

    private FixturesCli() {}
}
