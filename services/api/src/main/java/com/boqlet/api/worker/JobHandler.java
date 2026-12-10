package com.boqlet.api.worker;

import java.util.Map;
import tools.jackson.databind.JsonNode;

public interface JobHandler {
    String type();

    default void running(Jobs.Attempt attempt) {}

    /** The returned fields are the only worker output exposed to API callers. */
    Map<String, Object> finished(Jobs.Attempt attempt, String status, JsonNode result);
}
