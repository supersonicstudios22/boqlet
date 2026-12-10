package com.boqlet.api.model;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** TF-037: a failed model version answers a code of state-machines.md's list, never a job's own code. */
class ParseJobErrorsTest {
    private final ObjectMapper json = Lenient.mapper();

    @Test
    void jobCodesBecomeVersionCodesAndKeepTheirCause() throws Exception {
        var timeout = ParseJob.versionError(json.readTree("{\"code\":\"engine_timeout\",\"message\":\"The worker exceeded the job timeout.\",\"retryable\":false}"));
        assertThat(Lenient.text(timeout.path("code"))).isEqualTo("parse_timeout");
        assertThat(Lenient.text(timeout.path("cause"))).isEqualTo("engine_timeout");
        assertThat(Lenient.asBoolean(timeout.path("retryable"))).isFalse();
        for (String code : new String[] {"worker_lost", "ingestion_failed", "engine_unavailable", "engine_process_failed", "engine_error", "invalid_input", ""}) {
            var mapped = ParseJob.versionError(json.readTree("{\"code\":\"" + code + "\",\"message\":\"m\"}"));
            assertThat(Lenient.text(mapped.path("code"))).as(code).isEqualTo("parse_error");
            assertThat(Lenient.text(mapped.path("cause"))).isEqualTo(code);
        }
        for (String code : ParseJob.VERSION_ERRORS) {
            var kept = ParseJob.versionError(json.readTree("{\"code\":\"" + code + "\",\"message\":\"m\"}"));
            assertThat(Lenient.text(kept.path("code"))).isEqualTo(code);
            assertThat(kept.has("cause")).isFalse();
        }
        assertThat(Lenient.text(ParseJob.versionError(null).path("code"))).isEqualTo("parse_error");
        assertThat(Lenient.text(ParseJob.versionError(null).path("message"))).isNotBlank();
    }

    /** BUG-020: a job's stored error with the engine's `details` reads as a Job's error (it answered 500 on every read of the job). */
    @Test
    void aStoredJobErrorWithDetailsIsRead() {
        var stored = new com.boqlet.api.db.StoredJson(json);
        var error = stored.read("{\"code\":\"truncated_file\",\"message\":\"m\",\"retryable\":false,\"details\":{\"line\":16216,\"byte\":1000000}}",
                com.boqlet.contract.model.JobError.class);
        assertThat(error.getCode()).isEqualTo("truncated_file");
        assertThat(error.getDetails()).containsEntry("line", 16216).containsEntry("byte", 1000000);
    }

    /** BUG-020: the page said "cut short" without the line and byte, and "not an IFC file" for an archive of two models. */
    @Test
    void aVersionErrorAnswersTheValuesOfItsMessageAndAnArchiveItsOwnCode() throws Exception {
        var cut = ParseJob.versionError(json.readTree(
                "{\"code\":\"truncated_file\",\"message\":\"The file stops at line 16,216 (byte 1,000,000)\",\"retryable\":false,"
                        + "\"details\":{\"line\":16216,\"byte\":1000000}}"));
        assertThat(Models.errorDetails(cut)).containsEntry("retryable", false).containsEntry("line", 16216).containsEntry("byte", 1000000);
        var archive = ParseJob.versionError(json.readTree(
                "{\"code\":\"archive_entries\",\"message\":\"m\",\"retryable\":false,\"details\":{\"files\":2,\"ifcFiles\":2}}"));
        assertThat(Lenient.text(archive.path("code"))).isEqualTo("archive_entries");
        assertThat(Models.errorDetails(archive)).containsEntry("files", 2).containsEntry("ifcFiles", 2).doesNotContainKey("cause");
        // the API's own keys win over a job's, and a job without details answers as before
        var mapped = ParseJob.versionError(json.readTree(
                "{\"code\":\"engine_error\",\"message\":\"m\",\"retryable\":true,\"details\":{\"retryable\":false,\"cause\":\"x\",\"nested\":{}}}"));
        assertThat(Models.errorDetails(mapped)).containsExactlyInAnyOrderEntriesOf(java.util.Map.of("retryable", true, "cause", "engine_error"));
    }
}
