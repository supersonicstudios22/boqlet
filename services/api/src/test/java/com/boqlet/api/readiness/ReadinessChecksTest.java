package com.boqlet.api.readiness;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.HumanVerification;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.contract.model.StartReadinessCheckRequest;
import com.boqlet.contract.model.UploadInstructions;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The public readiness check's gate, without a database: the flag, the file checks, the human check and the throttles
 * in their order. The SQL (queue, purge) runs against PostgreSQL in {@code ReadinessCheckFlowTest}.
 */
class ReadinessChecksTest {
    private final JdbcTemplate database = mock(JdbcTemplate.class);
    private final ObjectStorage storage = mock(ObjectStorage.class);
    private final RateLimits limits = mock(RateLimits.class);
    private final HumanVerification humans = mock(HumanVerification.class);
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();

    private ReadinessChecks checks(boolean enabled) {
        return new ReadinessChecks(database, mock(TransactionTemplate.class), new StoredJson(Lenient.mapper()), storage,
                mock(Jobs.class), limits, humans, meters, enabled, 50, 3, 200, 2, 50, Duration.ofHours(1));
    }

    private static StartReadinessCheckRequest file(String name, long size) {
        return new StartReadinessCheckRequest(name, size);
    }

    private static String code(Throwable failure) {
        return ((ApiException) failure).body().code();
    }

    @Test
    void everyRouteIsNotFoundWhileTheFlagIsOff() {
        var off = checks(false);
        assertThatThrownBy(() -> off.start(file("a.ifc", 10), "1.2.3.4"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> off.get(ReadinessChecks.newToken(), "1.2.3.4")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> off.complete(ReadinessChecks.newToken(), "1.2.3.4")).isInstanceOf(ApiException.class);
        off.dispatch();                                     // a no-op: nothing is queued while off
        verify(humans, never()).verify(any(), any(), any());
        verify(limits, never()).take(anyString(), anyInt(), any());
    }

    @Test
    void onlyAnIfcFileUpToTheLimitIsAccepted() {
        var on = checks(true);
        assertThatThrownBy(() -> on.start(file("model.ifczip", 10), "a")).satisfies(e -> assertThat(code(e)).isEqualTo("not_ifc"));
        assertThatThrownBy(() -> on.start(file("model.ifc", 50_000_001), "a")).satisfies(e -> {
            assertThat(code(e)).isEqualTo("file_too_large");
            assertThat(((ApiException) e).body().details()).containsEntry("maxMb", 50);
        });
        assertThatThrownBy(() -> on.start(file(" ", 10), "a")).satisfies(e -> assertThat(code(e)).isEqualTo("invalid_body"));
        assertThatThrownBy(() -> on.start(file("model.ifc", 0), "a")).satisfies(e -> assertThat(code(e)).isEqualTo("invalid_body"));
        verify(humans, never()).verify(any(), any(), any());
    }

    @Test
    void theHumanCheckComesBeforeTheThrottleAndARefusalUsesNoSlot() {
        when(humans.verify("readiness", "bad", "1.2.3.4")).thenReturn(HumanVerification.Outcome.FAILED);
        var request = file("model.ifc", 1000).challengeResponse("bad");
        assertThatThrownBy(() -> checks(true).start(request, "1.2.3.4")).satisfies(e -> {
            assertThat(((ApiException) e).status()).isEqualTo(HttpStatus.FORBIDDEN);
            assertThat(code(e)).isEqualTo("human_check_failed");
        });
        verify(limits, never()).take(anyString(), anyInt(), any());
        assertThat(meters.counter("boqlet.readiness.checks", "outcome", "refused_human_check").count()).isEqualTo(1);
    }

    @Test
    void startsAreThrottledPerAddressByItsHashAndInAll() {
        when(humans.verify(any(), any(), any())).thenReturn(HumanVerification.Outcome.PASSED);
        doThrow(RateLimits.tooMany(1200)).when(limits).take(eq("readiness:" + ReadinessChecks.sha256("1.2.3.4")), eq(3), eq(Duration.ofHours(1)));
        assertThatThrownBy(() -> checks(true).start(file("model.ifc", 1000), "1.2.3.4"))
                .satisfies(e -> assertThat(((ApiException) e).status()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        verify(storage, never()).upload(anyString(), anyLong());
        assertThat(meters.counter("boqlet.readiness.checks", "outcome", "throttled").count()).isEqualTo(1);
    }

    @Test
    void aFullQueueRefusesNewChecks() {
        when(humans.verify(any(), any(), any())).thenReturn(HumanVerification.Outcome.PASSED);
        when(database.queryForObject(anyString(), eq(Integer.class))).thenReturn(50);
        assertThatThrownBy(() -> checks(true).start(file("model.ifc", 1000), "1.2.3.4")).satisfies(e -> {
            assertThat(((ApiException) e).status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            assertThat(code(e)).isEqualTo("readiness_busy");
        });
        verify(limits).take(eq("readiness:all"), eq(200), eq(Duration.ofHours(1)));
        verify(storage, never()).upload(anyString(), anyLong());
    }

    @Test
    void aStartedCheckGetsASignedUploadForItsOwnKeyAndAnUnguessableHandle() {
        when(humans.verify(any(), any(), any())).thenReturn(HumanVerification.Outcome.PASSED);
        when(database.queryForObject(anyString(), eq(Integer.class))).thenReturn(0);
        when(storage.upload(anyString(), eq(1000L))).thenReturn(new ObjectStorage.Upload(null,
                new UploadInstructions(UploadInstructions.MethodEnum.PUT, "https://storage.test/put")));
        var started = checks(true).start(file("model.ifc", 1000), "1.2.3.4");
        assertThat(started.getId()).matches("[A-Za-z0-9_-]{43}");
        assertThat(started.getMaxMb()).isEqualTo(50);
        verify(storage).upload(org.mockito.ArgumentMatchers.matches("readiness/[0-9a-f-]{36}/incoming"), eq(1000L));
        // Only the handle's hash is stored, never the handle.
        verify(database).update(anyString(), any(UUID.class), eq(ReadinessChecks.sha256(started.getId())), eq("model.ifc"), eq(1000L));
    }

    @Test
    void aHandleThatIsNotOneIsNotFound() {
        assertThatThrownBy(() -> checks(true).get("../../etc", "a"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void settingsMustBePositiveAndTheRetentionAtMostADay() {
        assertThatThrownBy(() -> new ReadinessChecks(database, mock(TransactionTemplate.class), new StoredJson(Lenient.mapper()),
                storage, mock(Jobs.class), limits, humans, meters, true, 50, 3, 200, 0, 50, Duration.ofHours(1)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new ReadinessChecks(database, mock(TransactionTemplate.class), new StoredJson(Lenient.mapper()),
                storage, mock(Jobs.class), limits, humans, meters, true, 50, 3, 200, 2, 50, Duration.ofDays(2)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(checks(true).settings().maxBytes()).isEqualTo(50_000_000L);
    }
}
