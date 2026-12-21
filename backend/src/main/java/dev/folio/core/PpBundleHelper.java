package dev.folio.core;

import java.lang.reflect.Proxy;
import java.nio.file.Path;
import java.util.Optional;
import java.util.Set;
import java.util.jar.JarFile;
import org.osgi.framework.Bundle;
import org.osgi.framework.Version;
import org.osgi.framework.connect.FrameworkUtilHelper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Answers {@code FrameworkUtil.getBundle(...)} for the few PP core classes that need their own bundle: the PP
 * quote service sends its version as User-Agent ("PortfolioPerformance/0.91.0"), the dividend uploaders likewise.
 * Without OSGi the call returns null and every fetch fails with an NPE. PortfolioLog throws without a bundle
 * when a feed logs that it has no latest quote; with one it prints to the console ({@link RedactingPrintStream}).
 * Registered via META-INF/services.
 */
public final class PpBundleHelper implements FrameworkUtilHelper {

    private static final Logger log = LoggerFactory.getLogger(PpBundleHelper.class);

    private static final Set<String> CLASSES = Set.of(
        "name.abuchen.portfolio.PortfolioLog",
        "name.abuchen.portfolio.online.impl.PortfolioPerformanceFeed",
        "name.abuchen.portfolio.online.impl.DivvyDiaryUploader",
        "name.abuchen.portfolio.online.impl.MyDividends24Uploader");

    private static volatile Bundle bundle;

    @Override
    public Optional<Bundle> getBundle(Class<?> classFromBundle) {
        if (classFromBundle == null || !CLASSES.contains(classFromBundle.getName())) return Optional.empty();
        Bundle b = bundle;
        if (b == null) {
            b = coreBundle(classFromBundle);
            bundle = b;
        }
        return Optional.of(b);
    }

    /** A read-only stand-in carrying PP core's symbolic name and version from its jar manifest. */
    private static Bundle coreBundle(Class<?> anyCoreClass) {
        String name = "name.abuchen.portfolio";
        Version version = Version.emptyVersion;
        try {
            Path jar = Path.of(anyCoreClass.getProtectionDomain().getCodeSource().getLocation().toURI());
            try (JarFile file = new JarFile(jar.toFile())) {
                var attrs = file.getManifest().getMainAttributes();
                version = Version.parseVersion(attrs.getValue("Bundle-Version"));
                String sn = attrs.getValue("Bundle-SymbolicName");
                if (sn != null) name = sn.split(";")[0].trim();
            }
        } catch (Exception | Error e) {
            log.warn("Could not read PP core's bundle version: {}", e.toString());
        }
        final String symbolicName = name;
        final Version v = version;
        return (Bundle) Proxy.newProxyInstance(Bundle.class.getClassLoader(), new Class<?>[] { Bundle.class },
            (proxy, method, args) -> switch (method.getName()) {
                case "getVersion" -> v;
                case "getSymbolicName" -> symbolicName;
                case "getState" -> Bundle.RESOLVED;
                case "getBundleId" -> -1L;
                case "toString" -> symbolicName + "_" + v + " (Folio stand-in)";
                case "hashCode" -> System.identityHashCode(proxy);
                case "equals" -> proxy == args[0];
                case "compareTo" -> 0;
                default -> defaultValue(method.getReturnType());
            });
    }

    private static Object defaultValue(Class<?> type) {
        if (!type.isPrimitive() || type == void.class) return null;
        if (type == boolean.class) return false;
        if (type == long.class) return 0L;
        if (type == int.class) return 0;
        return 0;
    }
}
