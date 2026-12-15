import net.ltgt.gradle.errorprone.errorprone
import java.io.File
import java.io.FileOutputStream
import java.net.URI
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

plugins {
    java
    application
    id("net.ltgt.errorprone") version "5.2.0"
    id("info.solidsoft.pitest") version "1.19.0"
}

group = "dev.folio"
version = "0.1.0"

java {
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
}

repositories {
    mavenCentral()
}

val ppVersion: String by project
val ppSha256: String by project
val ppLibsDir = layout.projectDirectory.dir("pp-libs")

val requiredPpJarPrefixes = listOf(
    "name.abuchen.portfolio_",
    "name.abuchen.portfolio.pdfbox3_",
    "bcpg_",
    "bcprov_",
    "bcutil_",
    "com.google.gson_",
    "com.google.guava_",
    "com.google.guava.failureaccess_",
    "com.google.protobuf_",
    "com.googlecode.json-simple_",
    "jakarta.annotation-api_",
    "jakarta.inject.jakarta.inject-api_",
    "json-path_",
    "net.minidev.accessors-smart_",
    "net.minidev.json-smart_",
    "org.apache.commons.commons-codec_",
    "org.apache.commons.commons-csv_",
    "org.apache.commons.commons-io_",
    "org.apache.commons.commons-logging_",
    "org.apache.commons.math3_",
    "org.apache.httpcomponents.client5.httpclient5_",
    "org.apache.httpcomponents.core5.httpcore5_",
    "org.apache.httpcomponents.core5.httpcore5-h2_",
    "org.apache.pdfbox_3.",
    "org.apache.pdfbox.fontbox_3.",
    "org.apache.pdfbox.io_3.",
    "org.apache.servicemix.bundles.xpp3_",
    "org.apache.servicemix.bundles.xstream_",
    "org.eclipse.core.contenttype_",
    "org.eclipse.core.jobs_",
    "org.eclipse.core.net_",
    "org.eclipse.core.runtime_",
    "org.eclipse.e4.core.di.annotations_",
    "org.eclipse.e4.core.di.extensions_",
    "org.eclipse.equinox.app_",
    "org.eclipse.equinox.common_",
    "org.eclipse.equinox.preferences_",
    "org.eclipse.equinox.registry_",
    "org.eclipse.equinox.security_",
    "org.eclipse.osgi_",
    "org.eclipse.osgi.util_",
    "org.jsoup_",
    "org.osgi.service.component_",
    "org.osgi.service.component.annotations_",
    "org.osgi.service.prefs_",
    "wrapped.com.auth0.java-jwt_"
)

fun sha256Hex(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
        val buffer = ByteArray(8192)
        var read = input.read(buffer)
        while (read != -1) {
            digest.update(buffer, 0, read)
            read = input.read(buffer)
        }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
}

fun stripJarSignatures(inputJar: File, outputJar: File) {
    ZipFile(inputJar).use { zip ->
        ZipOutputStream(FileOutputStream(outputJar)).use { out ->
            val entries = zip.entries()
            while (entries.hasMoreElements()) {
                val entry = entries.nextElement()
                val name = entry.name
                val isSignature = name.startsWith("META-INF/") && (
                    name.endsWith(".SF", ignoreCase = true) ||
                    name.endsWith(".RSA", ignoreCase = true) ||
                    name.endsWith(".DSA", ignoreCase = true) ||
                    name.endsWith(".EC", ignoreCase = true)
                )
                if (isSignature) continue

                val newEntry = ZipEntry(name)
                newEntry.time = entry.time
                out.putNextEntry(newEntry)
                if (!entry.isDirectory) {
                    zip.getInputStream(entry).use { it.copyTo(out) }
                }
                out.closeEntry()
            }
        }
    }
}

val downloadPpLibs by tasks.registering {
    group = "build setup"
    description = "Downloads, verifies (SHA-256), extracts, and strips signatures from pinned Portfolio Performance core JARs."

    val markerFile = ppLibsDir.file(".version").asFile
    val expectedMarker = "$ppVersion:$ppSha256:pdfbox3"

    outputs.dir(ppLibsDir)
    outputs.upToDateWhen {
        markerFile.exists() && markerFile.readText().trim() == expectedMarker &&
            (ppLibsDir.asFile.listFiles { f -> f.extension == "jar" }?.isNotEmpty() == true)
    }

    doLast {
        val cacheDir = layout.buildDirectory.dir("pp-cache").get().asFile
        cacheDir.mkdirs()
        val archiveFile = File(cacheDir, "PortfolioPerformance-$ppVersion-linux.gtk.x86_64.tar.gz")

        if (!archiveFile.exists() || sha256Hex(archiveFile) != ppSha256) {
            val url = "https://github.com/portfolio-performance/portfolio/releases/download/$ppVersion/PortfolioPerformance-$ppVersion-linux.gtk.x86_64.tar.gz"
            logger.lifecycle("Downloading Portfolio Performance $ppVersion from $url ...")
            URI(url).toURL().openStream().use { input ->
                FileOutputStream(archiveFile).use { output ->
                    input.copyTo(output)
                }
            }
            val actualHash = sha256Hex(archiveFile)
            if (actualHash != ppSha256) {
                archiveFile.delete()
                throw GradleException(
                    "SHA-256 mismatch for Portfolio Performance $ppVersion archive! " +
                        "Expected $ppSha256, got $actualHash"
                )
            }
        }

        val targetDir = ppLibsDir.asFile
        if (targetDir.exists()) {
            targetDir.listFiles()?.forEach { it.deleteRecursively() }
        }
        targetDir.mkdirs()

        val stagingDir = File(cacheDir, "extracted-$ppVersion")
        stagingDir.deleteRecursively()
        stagingDir.mkdirs()

        copy {
            from(tarTree(resources.gzip(archiveFile)))
            include("portfolio/plugins/*.jar")
            eachFile {
                path = name
            }
            includeEmptyDirs = false
            into(stagingDir)
        }

        var count = 0
        stagingDir.listFiles { f -> f.extension == "jar" }?.forEach { jar ->
            val matches = requiredPpJarPrefixes.any { prefix -> jar.name.startsWith(prefix) }
            if (matches) {
                stripJarSignatures(jar, File(targetDir, jar.name))
                count++
            }
        }

        stagingDir.deleteRecursively()
        if (count == 0) {
            throw GradleException("No Portfolio Performance core JARs were extracted from $archiveFile")
        }
        markerFile.writeText(expectedMarker)
        logger.lifecycle("Prepared $count signature-stripped Portfolio Performance $ppVersion JARs in ${targetDir.absolutePath}")
    }
}

dependencies {
    implementation(fileTree(ppLibsDir) { include("*.jar") })

    errorprone("com.google.errorprone:error_prone_core:2.53.0")

    implementation("io.javalin:javalin:6.7.0")
    implementation("com.github.ben-manes.caffeine:caffeine:3.3.1")
    implementation("com.fasterxml.jackson.core:jackson-databind:2.23.0")
    implementation("com.fasterxml.jackson.datatype:jackson-datatype-jsr310:2.23.0")
    implementation("org.slf4j:slf4j-simple:2.0.20")

    testImplementation("org.junit.jupiter:junit-jupiter:5.14.5")
    testImplementation("com.tngtech.archunit:archunit-junit5:1.5.1")
    testImplementation("net.jqwik:jqwik:1.10.2")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

application {
    mainClass.set("dev.folio.FolioApplication")
}

// Downloads every Maven dependency without compiling, so the Docker build can cache
// them in a layer that only changes with the build files.
val resolveDependencies by tasks.registering {
    group = "build setup"
    description = "Resolves the compile and runtime classpaths (Docker layer caching)."
    dependsOn(downloadPpLibs)
    val classpaths = listOf(configurations.compileClasspath, configurations.runtimeClasspath, configurations.annotationProcessor)
    doLast { classpaths.forEach { it.get().resolve() } }
}

tasks.compileJava {
    dependsOn(downloadPpLibs)
    options.encoding = "UTF-8"
    // Error Prone: its default ERROR checks plus a few high-signal ones for money math, I/O and
    // locales. Warnings stay off so the log shows only what fails the build. NullAway is a follow-up.
    options.errorprone {
        // `-PskipErrorProne` (Docker image build): CI's Backend job already ran the checks.
        enabled.set(!project.hasProperty("skipErrorProne"))
        disableAllWarnings.set(true)
        error(
            "BigDecimalEquals",
            "DefaultCharset",
            "IntLongMath",
            "LongDoubleConversion",
            "MissingCasesInEnumSwitch",
            "NarrowCalculation",
            "StringCaseLocaleUsage",
        )
    }
}

// Tests stay unchecked: they are not shipped and the check costs compile time.
tasks.compileTestJava {
    options.errorprone.enabled.set(false)
}

// Verification depth: every PR runs the quick variant; `-Pdeep` (nightly-backend.yml) runs the same property
// tests with many more tries and a fresh seed. `-PupdateGolden` rewrites src/test/resources/golden/.
val deepVerification = providers.gradleProperty("deep").isPresent

tasks.withType<Test>().configureEach {
    useJUnitPlatform()
    dependsOn(downloadPpLibs)
    systemProperty("folio.fixtures.dir", rootProject.projectDir.resolve("../fixtures").canonicalPath)
    // Non-ASCII file names (FileIdTransliterationTest) need a UTF-8 file name encoding, as in the Docker image.
    environment("LC_ALL", "C.UTF-8")
    // Model invariants after every committed write (dev.folio.core.Invariants); off in production.
    systemProperty("folio.invariants", "true")
    systemProperty("folio.verify.deep", deepVerification.toString())
    // Replays a WriteRoundTripTest failure from nightly: `-Pdeep -ProundTripSeed=<seed>` (the test prints it).
    providers.gradleProperty("roundTripSeed").orNull?.let { systemProperty("folio.roundtrip.seed", it) }
}

tasks.test {
    if (providers.gradleProperty("updateGolden").isPresent) {
        systemProperty("folio.golden.update", rootProject.projectDir.resolve("src/test/resources/golden").path)
        outputs.upToDateWhen { false }
    }
}

tasks.named<CreateStartScripts>("startScripts") {
    applicationName = "folio-backend"
}

// The REST contract generated from the Java routes and records: docs/openapi.json and the web UI's
// frontend/src/api/generated.ts. OpenApiContractTest (part of `test`) fails while either is stale.
val openApiFiles = listOf("../docs/openapi.json", "../frontend/src/api/generated.ts").map { file(it) }

tasks.test {
    inputs.files(openApiFiles).withPropertyName("openApiFiles")
}

val openApi by tasks.registering(Test::class) {
    group = "build"
    description = "Regenerates docs/openapi.json and frontend/src/api/generated.ts from the Java API."
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    systemProperty("folio.openapi.write", "true")
    filter { includeTestsMatching("dev.folio.OpenApiContractTest") }
    outputs.upToDateWhen { false }
}

// folio-fixtures: second start script in the same distribution (bin/folio-fixtures), generating the PP test
// scenarios of fixtures/README.md. `./gradlew fixtures --args="--list"` runs it without installDist.
val fixturesStartScripts by tasks.registering(CreateStartScripts::class) {
    applicationName = "folio-fixtures"
    mainClass.set("dev.folio.fixtures.FixturesCli")
    classpath = tasks.named<CreateStartScripts>("startScripts").get().classpath
    outputDir = layout.buildDirectory.dir("fixtures-scripts").get().asFile
}

distributions.named("main") {
    contents { from(fixturesStartScripts) { into("bin") } }
}

tasks.register<JavaExec>("fixtures") {
    group = "application"
    description = "Generates PP test scenario files (folio-fixtures); pass arguments with --args."
    mainClass.set("dev.folio.fixtures.FixturesCli")
    classpath = sourceSets.main.get().runtimeClasspath
    workingDir = rootProject.projectDir.resolve("..")
}

// Mutation testing of the write core (nightly-backend.yml, not per PR): `./gradlew pitest`, report in
// build/reports/pitest/. Not a gate yet; the score is the baseline to raise.
pitest {
    pitestVersion.set("1.30.2")
    junit5PluginVersion.set("1.2.3")
    targetClasses.set(listOf(
        "dev.folio.service.MutationExecutor",
        "dev.folio.service.PersistenceService",
        "dev.folio.core.Invariants",
        "dev.folio.core.PortfolioWriteAdapter",
        "dev.folio.core.ops.*",
    ))
    targetTests.set(listOf("dev.folio.*"))
    // Network-bound tests (quote feeds, ECB) cannot kill mutants of the write core and fail offline.
    excludedTestClasses.set(listOf("dev.folio.PpQuoteServiceTest", "dev.folio.ExchangeRateServiceTest"))
    threads.set(Runtime.getRuntime().availableProcessors())
    outputFormats.set(listOf("HTML", "XML"))
    timestampedReports.set(false)
    jvmArgs.set(listOf(
        "-Dfolio.fixtures.dir=" + rootProject.projectDir.resolve("../fixtures").canonicalPath,
        "-Dfolio.invariants=true",
    ))
}
