package com.boqlet.api.readiness;

import com.boqlet.api.worker.JobHandler;
import com.boqlet.api.worker.Jobs;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** The engine's side of a readiness check (job type {@code readiness}): its report or its error goes to the check. */
@Component
class ReadinessJob implements JobHandler {
    private final ReadinessChecks checks;

    ReadinessJob(@org.springframework.context.annotation.Lazy ReadinessChecks checks) {
        this.checks = checks;
    }

    @Override
    public String type() {
        return ReadinessChecks.TYPE;
    }

    @Override
    public void running(Jobs.Attempt attempt) {
        checks.running(attempt.subject());
    }

    /** Nothing of the job's output is exposed through the job: the report is read through the check's token only. */
    @Override
    public Map<String, Object> finished(Jobs.Attempt attempt, String status, JsonNode result) {
        checks.finished(attempt.subject(), status, result);
        return Map.of();
    }
}
