package com.boqlet.api.worker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.node.JsonNodeFactory;

/** A readiness check's job belongs to no organisation: its envelope has no `orgId` (and no null that Map.of refuses). */
class ReadinessEnvelopeTest {
    @Test
    void aJobWithoutAnOrganisationHasNoOrgIdInItsEnvelope() {
        var attempt = new Jobs.Attempt(UUID.randomUUID(), "readiness", null, null, UUID.randomUUID(), null, "readiness/c/",
                JsonNodeFactory.instance.objectNode().put("sourceKey", "readiness/c/source.ifc"), 1, 2, "1", null, false);
        assertThat(attempt.envelope()).doesNotContainKey("orgId").containsEntry("type", "readiness")
                .containsEntry("outputPrefix", "readiness/c/attempt-1/");
        UUID org = UUID.randomUUID();
        var owned = new Jobs.Attempt(UUID.randomUUID(), "parse", org, null, UUID.randomUUID(), UUID.randomUUID(), "orgs/o/m/",
                JsonNodeFactory.instance.objectNode(), 1, 3, "1", null, true);
        assertThat(owned.envelope()).containsEntry("orgId", org);
    }
}
