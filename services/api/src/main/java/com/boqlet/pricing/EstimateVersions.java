package com.boqlet.pricing;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.extension.CoreEvents;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * F20 section 2 "Follows the BoQ": the module listens to the core event for a saved version and freezes its own copy
 * of the estimate for it (F09 knows nothing about estimates). Delivered after the core's commit, on its own task; a
 * failure here is logged and never reaches the core.
 */
@Component
class EstimateVersions {
    /** The core event's name (docs/architecture/modules.md "Core events"). */
    static final String VERSION_SAVED = "version" + ".saved";
    private static final Logger LOG = LoggerFactory.getLogger(EstimateVersions.class);
    private final Estimates estimates;

    EstimateVersions(Estimates estimates) {
        this.estimates = estimates;
    }

    @EventListener
    void on(CoreEvents.Event event) {
        if (!VERSION_SAVED.equals(event.name())) return;
        JsonNode data = event.data();
        UUID boq = id(data, "boqId");
        UUID revision = id(data, "revisionId");
        if (boq == null || revision == null) return;
        try {
            estimates.freeze(event.orgId(), boq, revision, id(data, "runId"));
        } catch (RuntimeException failure) {
            LOG.error("The estimate of BoQ {} could not be frozen for version {}", boq, revision, failure);
        }
    }

    static UUID id(JsonNode data, String field) {
        if (data == null || !data.hasNonNull(field)) return null;
        try {
            return UUID.fromString(Lenient.text(data.get(field)));
        } catch (IllegalArgumentException wrong) {
            return null;
        }
    }
}
