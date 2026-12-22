package dev.folio;

import static com.tngtech.archunit.base.DescribedPredicate.describe;
import static com.tngtech.archunit.base.DescribedPredicate.not;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.belongToAnyOf;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;

import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaConstructorCall;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import dev.folio.core.CoreErrors;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PpBinaryZipWriter;
import dev.folio.core.QuoteDownload;
import dev.folio.core.live.LiveClient;
import dev.folio.core.ops.AccountOps;
import dev.folio.core.ops.TransactionOps;
import dev.folio.service.AuditLogService;
import dev.folio.service.MutationExecutor;
import dev.folio.service.PersistenceService;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.RotatingLogFile;
import dev.folio.service.SettingsStore;
import dev.folio.service.WriteService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectWriter;
import java.io.FileOutputStream;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.ClientSettings;
import name.abuchen.portfolio.model.Security;
import org.junit.jupiter.api.Test;

/**
 * AGENTS.md section 2 backend rules as bytecode checks. A failure names the rule; fix the code, never widen an
 * allowlist without the reason next to it.
 */
class ArchitectureTest {

    private static final JavaClasses MAIN = new ClassFileImporter()
        .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
        .importPackages("dev.folio");

    @Test
    void layersDependOnlyDownward() {
        layeredArchitecture().consideringOnlyDependenciesInLayers()
            .layer("api").definedBy("dev.folio.api..")
            .layer("service").definedBy("dev.folio.service..")
            .layer("core").definedBy("dev.folio.core..")
            .whereLayer("api").mayNotBeAccessedByAnyLayer()
            .whereLayer("service").mayOnlyBeAccessedByLayers("api")
            .whereLayer("core").mayOnlyBeAccessedByLayers("api", "service")
            .check(MAIN);
    }

    @Test
    void onlyApiKnowsJavalin() {
        noClasses().that().resideInAnyPackage("dev.folio.service..", "dev.folio.core..")
            .should().dependOnClassesThat().resideInAnyPackage("io.javalin..", "org.eclipse.jetty..")
            .check(MAIN);
    }

    /**
     * api/ never touches Portfolio Performance types, so it cannot mutate a {@code Client} (or read one outside a
     * lock): everything PP goes through service/ and core/. Stricter than "no mutating calls", and needs no list of
     * mutators.
     */
    @Test
    void apiHasNoPortfolioPerformanceTypes() {
        noClasses().that().resideInAPackage("dev.folio.api..")
            .should().dependOnClassesThat().resideInAPackage("name.abuchen.portfolio..")
            .check(MAIN);
    }

    /** Save primitives of the persistence protocol: who may call each (see verify-folio-persistence Coverage Record). */
    @Test
    void savePrimitivesOnlyFromTheModeledWritePaths() {
        onlyCalledFrom(PersistenceService.class, Set.of("saveAtomically"),
            MutationExecutor.class, QuoteUpdateService.class).check(MAIN);
        onlyCalledFrom(PersistenceService.class, Set.of("createPreWriteSnapshot", "discardSnapshotIfUnchanged"),
            MutationExecutor.class).check(MAIN);
        onlyCalledFrom(PersistenceService.class, Set.of("restoreBackup", "deleteFile"), WriteService.class).check(MAIN);
        onlyCalledFrom(PortfolioClientAdapter.class, Set.of("save"), PersistenceService.class).check(MAIN);
        // createFile: a brand-new file via temp file + non-replacing rename, never an existing one
        // FixturesCli: dev tool that writes brand-new test files, never a served portfolio.
        onlyCalledFrom(PortfolioClientAdapter.class, Set.of("saveNew"), WriteService.class, dev.folio.fixtures.FixturesCli.class).check(MAIN);
        onlyCalledFrom(ClientFactory.class, Set.of("save", "saveAs"), PortfolioClientAdapter.class).check(MAIN);
    }

    /**
     * Raw file writes stay in the classes below, so no new code path can replace a portfolio or settings file
     * unguarded. Settings beside the portfolios (rules, quote source keys, error log) go through SettingsStore:
     * revision check, validate-then-apply, atomic replace (#317, #343).
     */
    @Test
    void rawFileWritesOnlyInKnownClasses() {
        DescribedPredicate<JavaClass> workingCopies = describe("WorkingCopies",
            c -> c.getName().equals("dev.folio.service.WorkingCopies")); // working copy in a fresh temp directory
        DescribedPredicate<JavaClass> allowed = workingCopies.or(belongToAnyOf(
            PersistenceService.class, // the save protocol itself
            SettingsStore.class, // the one write path for settings documents
            WriteService.class, // createFile: new file only, non-replacing rename
            PortfolioImportAdapter.class, // uploaded import documents in temp files
            PpBinaryZipWriter.class, // PP's compressed binary format into the save protocol's temp file (ADR 0004)
            AuditLogService.class, RotatingLogFile.class, // append-only logs
            // Renames Folio's own per-file state (audit, snapshots, rules) once at startup (#88)
            dev.folio.service.FileIdMigration.class));
        Set<String> writes = Set.of("write", "writeString", "move", "copy", "newOutputStream", "newBufferedWriter");
        noClasses().that(not(allowed))
            .should().callMethodWhere(describe("a file write on java.nio.file.Files",
                (JavaMethodCall call) -> call.getTargetOwner().isEquivalentTo(Files.class)
                    && writes.contains(call.getName())))
            .orShould().callMethodWhere(describe("FileChannel.open",
                (JavaMethodCall call) -> call.getTargetOwner().isEquivalentTo(FileChannel.class)
                    && call.getName().equals("open")))
            .orShould().callMethodWhere(describe("a Jackson writeValue to a file",
                (JavaMethodCall call) -> call.getName().equals("writeValue")
                    && (call.getTargetOwner().isAssignableTo(ObjectMapper.class)
                        || call.getTargetOwner().isAssignableTo(ObjectWriter.class))
                    && call.getTarget().getRawParameterTypes().get(0).isEquivalentTo(java.io.File.class)))
            .orShould().callConstructor(FileOutputStream.class, java.io.File.class, boolean.class)
            .orShould().callConstructor(FileOutputStream.class, String.class)
            .orShould().callConstructor(FileOutputStream.class, java.io.File.class)
            .check(MAIN);
    }

    /**
     * Account and booking lifecycle errors are visible in the web UI, so they carry an {@link dev.folio.core.ErrorCode}
     * and params; low-level field validation ({@code Inputs.required}) stays uncoded for API/MCP clients.
     */
    @Test
    void accountAndTransactionOperationsUseCodedErrors() {
        DescribedPredicate<JavaClass> coreErrors = belongToAnyOf(
            CoreErrors.CoreValidationException.class, CoreErrors.CoreDuplicateException.class,
            CoreErrors.CoreNotFoundException.class);
        noClasses().that(belongToAnyOf(AccountOps.class, TransactionOps.class))
            .should().callConstructorWhere(describe("an uncoded core error",
                (JavaConstructorCall call) -> coreErrors.test(call.getTargetOwner())
                    && call.getTarget().getRawParameterTypes().size() == 1))
            .because("write errors shown in the UI need an ErrorCode so errors.<code> can translate them")
            .check(MAIN);
    }

    /** PP adds a missing settings list on access, which must not happen in a read (they run side by side). */
    @Test
    void settingsListsOnlyThroughConfigurationSets() {
        noClasses().that().doNotHaveFullyQualifiedName("dev.folio.core.ops.ConfigurationSets")
            .should().callMethodWhere(describe("ClientSettings.getConfigurationSet",
                (JavaMethodCall call) -> call.getTargetOwner().isEquivalentTo(ClientSettings.class)
                    && call.getName().equals("getConfigurationSet")))
            .check(MAIN);
    }

    /** Live quotes stay out of the loaded portfolio: only the update of closing prices may store a latest quote. */
    @Test
    void latestQuotesOnlyFromTheQuoteUpdateAndTheLiveCopy() {
        noClasses().that(not(belongToAnyOf(QuoteDownload.class, LiveClient.class)))
            .should().callMethodWhere(describe("Security.setLatest",
                (JavaMethodCall call) -> call.getTargetOwner().isEquivalentTo(Security.class)
                    && call.getName().equals("setLatest")))
            .check(MAIN);
        // The copy is made in one place, so a live quote can only reach a client nobody saves.
        noClasses().that().doNotHaveFullyQualifiedName("dev.folio.service.LivePortfolios")
            .should().callConstructor(LiveClient.class, Client.class).check(MAIN);
    }

    /** API DTOs are records: the core/model holders and every member type declared in api/ (except exceptions). */
    @Test
    void apiDtosAreRecords() {
        DescribedPredicate<JavaClass> recordOrEnum = describe("a record or enum", c -> c.isRecord() || c.isEnum());
        classes().that().resideInAPackage("dev.folio.core.model..").and().areMemberClasses()
            .should(be(recordOrEnum)).check(MAIN);
        classes().that().resideInAPackage("dev.folio.api..").and().areMemberClasses()
            // sealed interfaces (e.g. ImportStreamLine) are unions; their permitted records are checked themselves
            .and().areNotInterfaces()
            .and().areNotAssignableTo(Throwable.class)
            .and().areNotAssignableTo(org.eclipse.jetty.server.Handler.class)
            .should(be(recordOrEnum)).check(MAIN);
    }

    /** Whatever a DTO record carries (fields, generic arguments) that is a Folio type is itself a record or enum. */
    @Test
    void dtoRecordsOnlyNestRecords() {
        classes().that().resideInAnyPackage("dev.folio.core.model..", "dev.folio.api..").and(isRecord())
            .should(new ArchCondition<>("only carry Folio types that are records or enums") {
                @Override
                public void check(JavaClass dto, ConditionEvents events) {
                    for (JavaField field : dto.getFields()) {
                        if (field.getModifiers().contains(JavaModifier.STATIC)) continue;
                        for (JavaClass type : field.getType().getAllInvolvedRawTypes()) {
                            JavaClass base = type.isArray() ? type.getBaseComponentType() : type;
                            if (resideInAPackage("dev.folio..").test(base) && !base.isRecord() && !base.isEnum()) {
                                events.add(SimpleConditionEvent.violated(dto,
                                    dto.getName() + "." + field.getName() + " carries " + base.getName()
                                        + ", which is not a record"));
                            }
                        }
                    }
                }
            }).check(MAIN);
    }

    private static ArchRule onlyCalledFrom(Class<?> owner, Set<String> methods, Class<?>... callers) {
        return noClasses().that(not(belongToAnyOf(callers)).and(not(belongToAnyOf(owner))))
            .should().callMethodWhere(describe(owner.getSimpleName() + "." + methods,
                (JavaMethodCall call) -> call.getTargetOwner().isEquivalentTo(owner) && methods.contains(call.getName())))
            .because("only the paths modeled by check-persistence.mjs may write a portfolio file");
    }

    private static DescribedPredicate<JavaClass> isRecord() {
        return describe("are records", JavaClass::isRecord);
    }

    private static ArchCondition<JavaClass> be(DescribedPredicate<JavaClass> predicate) {
        return new ArchCondition<>("be " + predicate.getDescription()) {
            @Override
            public void check(JavaClass item, ConditionEvents events) {
                if (!predicate.test(item)) {
                    events.add(SimpleConditionEvent.violated(item, item.getName() + " should be " + predicate.getDescription()));
                }
            }
        };
    }
}
