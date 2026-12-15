package com.boqlet.api.http;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The readiness check's POSTs are the only public POSTs besides sign-in (RequestPaths.publicAction). */
class PublicActionPathsTest {
    @Test
    void startAndCompleteOfAReadinessCheckArePublic() {
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks")).isTrue();
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks/abc_DEF-123/complete")).isTrue();
    }

    @Test
    void nothingElseUnderPublicIsAPublicPost() {
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks/")).isFalse();
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks//complete")).isFalse();
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks/a/b/complete")).isFalse();
        assertThat(RequestPaths.publicAction("/api/v1/public/readiness-checks/a/cancel")).isFalse();
        assertThat(RequestPaths.publicAction("/api/v1/public/shares/abc")).isFalse();
        assertThat(RequestPaths.publicAction("/api/v1/orgs")).isFalse();
    }
}
