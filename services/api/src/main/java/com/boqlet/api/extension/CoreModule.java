package com.boqlet.api.extension;

import com.boqlet.contract.model.AdminOverviewTilesValue;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiFunction;

public interface CoreModule {
    String key();

    default Map<String, Object> profile(UUID user) { return Map.of(); }
    default String accountKind(UUID user) { return null; }
    default Map<String, AdminOverviewTilesValue> metrics(LocalDate from, LocalDate to) { return Map.of(); }
    default Map<String, EmailTemplate> notificationTemplates() { return Map.of(); }
    default Set<String> auditActions() { return Set.of(); }
    default Map<String, EntitlementType> entitlementKeys() { return Map.of(); }
    default List<ScheduledTask> scheduledTasks() { return List.of(); }

    /**
     * Rates for the yellow Rate column of a run's working workbook (F12), per line key, in the run's line units;
     * empty when the module has none for this person (D-60). Called while the export is scheduled, as `actor`.
     */
    default Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) { return Map.of(); }

    /**
     * `account.kinds`: the address a module's emailed invitation was sent to, by the SHA-256 (hex) of its token, while the
     * invitation may still make an account there (native sign-up's set-password accepts it, as it does an org
     * invitation's); null when the token isn't one of the module's. Called inside the set-password transaction.
     */
    default String accountInvitation(String tokenHash) { return null; }

    /** `area.routes`: the first URL segments the module's areas take; no org may take one as its address. */
    default Set<String> reservedSlugs() { return Set.of(); }

    enum EntitlementType { NUMBER, BOOLEAN }

    record EmailTemplate(String category, BiFunction<String, JsonNode, EmailText> render) {}
    record EmailText(String subject, String body) {}
    record ScheduledTask(String name, Duration interval, Runnable action) {}
}
