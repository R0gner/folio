package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.service.PlanAutoBookingService;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.InvestmentPlan;
import org.junit.jupiter.api.Test;

/** PP's "create transactions automatically": Folio books due executions itself, once, with a backup. */
class PlanAutoBookingTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    void booksDuePlansWithTheAutoFlagOnceAndLeavesOthersAlone() throws Exception {
        try (WriteHarness h = WriteHarness.of(WriteHarness.presetXml("edge-basic"))) {
            String cash = h.live().getAccounts().get(0).getUUID();
            String start = LocalDate.now().minusMonths(2).withDayOfMonth(1).toString();
            h.apply(List.of(
                change("plan.create", """
                    {"name":"Auto","type":"DEPOSIT","accountUuid":"%s","start":"%s","amount":50,"autoGenerate":true}""".formatted(cash, start)),
                change("plan.create", """
                    {"name":"Manual","type":"DEPOSIT","accountUuid":"%s","start":"%s","amount":20}""".formatted(cash, start))));
            PlanAutoBookingService service = new PlanAutoBookingService(h.registry, h.writes.executor(), false);
            int backups = h.backupCount();

            assertEquals(1, service.runOnce());
            assertEquals(3, plan(h, "Auto").getTransactions().size());
            assertEquals(0, plan(h, "Manual").getTransactions().size());
            assertTrue(h.backupCount() > backups, "a pre-write snapshot guards the automatic write");
            assertEquals(3, h.reloadFromDisk().getPlans().stream()
                .filter(p -> p.getName().equals("Auto")).findFirst().orElseThrow().getTransactions().size());

            // Nothing due any more: no booking, no write, no snapshot.
            long revision = h.revision();
            int after = h.backupCount();
            assertEquals(0, service.runOnce());
            assertEquals(revision, h.revision());
            assertEquals(after, h.backupCount());
        }
    }

    @Test
    void doesNotBookASecurityPlanWhoseSecurityIsRetired() throws Exception {
        try (WriteHarness h = WriteHarness.of(WriteHarness.presetXml("edge-basic"))) {
            String security = h.live().getSecurities().get(0).getUUID();
            String depot = h.live().getPortfolios().get(0).getUUID();
            String cash = h.live().getAccounts().get(0).getUUID();
            String start = LocalDate.now().minusMonths(2).withDayOfMonth(1).toString();
            h.apply(List.of(
                change("plan.create", """
                    {"name":"Auto security","securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s",
                     "start":"%s","amount":50,"autoGenerate":true}"""
                    .formatted(security, depot, cash, start)),
                change("instrument.update", "{\"uuid\":\"" + security + "\",\"retired\":true}")));
            PlanAutoBookingService service = new PlanAutoBookingService(h.registry, h.writes.executor(), false);
            long revision = h.revision();
            int backups = h.backupCount();

            assertEquals(0, service.runOnce());
            assertEquals(0, plan(h, "Auto security").getTransactions().size());
            assertEquals(revision, h.revision());
            assertEquals(backups, h.backupCount());

            h.apply(List.of(change("instrument.update", "{\"uuid\":\"" + security + "\",\"retired\":false}")));
            assertEquals(1, service.runOnce());
            assertTrue(plan(h, "Auto security").getTransactions().size() >= 2);
        }
    }

    @Test
    void readOnlyNeverBooks() throws Exception {
        try (WriteHarness h = WriteHarness.of(WriteHarness.presetXml("edge-basic"))) {
            assertEquals(0, new PlanAutoBookingService(h.registry, h.writes.executor(), true).runOnce());
        }
    }

    private static InvestmentPlan plan(WriteHarness h, String name) {
        return h.live().getPlans().stream().filter(p -> name.equals(p.getName())).findFirst().orElseThrow();
    }

    private static ChangeRequest change(String op, String input) throws Exception {
        return new ChangeRequest(op, null, JSON.readTree(input));
    }
}
