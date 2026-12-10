package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Review D-13: the coarse place of a session from its User-Agent. */
class UserAgentsTest {
    @Test
    void namesTheBrowserAndSystem() {
        assertThat(UserAgents.client("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"))
                .isEqualTo(new UserAgents.Client("Chrome", "Windows"));
        assertThat(UserAgents.client("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"))
                .isEqualTo(new UserAgents.Client("Edge", "Windows"));
        assertThat(UserAgents.client("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"))
                .isEqualTo(new UserAgents.Client("Safari", "macOS"));
        assertThat(UserAgents.client("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1"))
                .isEqualTo(new UserAgents.Client("Chrome", "iOS"));
        assertThat(UserAgents.client("Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0"))
                .isEqualTo(new UserAgents.Client("Firefox", "Linux"));
        assertThat(UserAgents.client("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"))
                .isEqualTo(new UserAgents.Client("Chrome", "Android"));
    }

    @Test
    void anUnknownAgentNamesNothing() {
        assertThat(UserAgents.client(null)).isEqualTo(new UserAgents.Client(null, null));
        assertThat(UserAgents.client("curl/8.5.0")).isEqualTo(new UserAgents.Client(null, null));
        assertThat(UserAgents.client("python-requests/2.32 (Windows)")).isEqualTo(new UserAgents.Client(null, "Windows"));
    }
}
