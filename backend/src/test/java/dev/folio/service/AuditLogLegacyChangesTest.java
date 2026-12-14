package dev.folio.service;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.service.AuditLogService.AuditEntry;
import dev.folio.service.AuditLogService.ChangeDetail;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Entries written before per-operation details existed are rebuilt from their joined summary. */
class AuditLogLegacyChangesTest {

    private static AuditEntry legacy(String summary, List<String> ops) {
        return new AuditEntry(Instant.EPOCH, "CHANGESET_APPLIED", summary, null, List.of(), "agent", ops, null);
    }

    @Test
    void rebuildsOneDetailPerOperationWithTargetAndPriceCount() {
        AuditEntry e = AuditLogService.withLegacyChanges(legacy(
            "3 changes: Updated instrument 'Walt Disney Co., The' (0e9e); Deleted 4348 price(s) of 'Walt Disney Co., The'; "
                + "Created category 'Tech' in taxonomy 'Branchen'",
            List.of("instrument.update", "instrument.deletePrices", "category.create")));
        List<ChangeDetail> c = e.changes();
        assertEquals(3, c.size());
        assertEquals("instrument.update", c.get(0).op());
        assertEquals("Walt Disney Co., The", c.get(0).target());
        assertNull(c.get(0).count());
        assertEquals("Walt Disney Co., The", c.get(1).target());
        assertEquals(4348, c.get(1).count());
        assertEquals("Tech", c.get(2).target());
    }

    @Test
    void leavesDetailsEmptyWhenPartsAndOperationsDoNotLineUp() {
        AuditEntry e = AuditLogService.withLegacyChanges(legacy(
            "2 changes: Updated instrument 'A' (1)", List.of("instrument.update", "transactions.create", "x.y")));
        assertTrue(e.changes().isEmpty());
        assertTrue(AuditLogService.withLegacyChanges(legacy("Saved rules", List.of())).changes().isEmpty());
    }

    @Test
    void mapsOlderActionsWithoutOperationNames() {
        AuditEntry rules = AuditLogService.withLegacyChanges(new AuditEntry(Instant.EPOCH, "ACCOUNTING_RULES_UPDATED",
            "Saved file accounting rules (3909 chars)", null, List.of(), "mcp", List.of(), null));
        assertEquals("rules.save", rules.changes().get(0).op());
        assertNull(rules.changes().get(0).target());
        AuditEntry account = AuditLogService.withLegacyChanges(new AuditEntry(Instant.EPOCH, "ACCOUNT_UPDATED",
            "Marked inactive: Commerzbank VerKto (5a19)", null, List.of(), "web-ui", List.of(), null));
        assertEquals("account.update", account.changes().get(0).op());
        assertEquals("Commerzbank VerKto", account.changes().get(0).target());
        assertEquals(List.of("retired"), account.changes().get(0).fields());
    }
}
