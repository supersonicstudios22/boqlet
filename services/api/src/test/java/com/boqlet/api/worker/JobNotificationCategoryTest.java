package com.boqlet.api.worker;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Review C-49: failures are emailed; a ready model only after a parse one waited for (over 2 minutes, F13). */
class JobNotificationCategoryTest {
    @Test
    void failuresAlwaysAndReadyModelsAfterALongParse() {
        assertThat(Jobs.category("job.failed", 0)).isEqualTo("jobs");
        assertThat(Jobs.category("model_version.ready", 3 * 60_000)).isEqualTo("jobs");
        assertThat(Jobs.category("model_version.ready", 90_000)).isNull();
        assertThat(Jobs.category("model_version.ready", Jobs.READY_EMAIL_AFTER_MS)).isNull();
        assertThat(Jobs.category("job.succeeded", 10 * 60_000)).isNull();
        assertThat(Jobs.category("run.needs_input", 0)).isNull();
    }
}
