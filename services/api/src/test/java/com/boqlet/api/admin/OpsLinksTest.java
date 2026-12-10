package com.boqlet.api.admin;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.OpsLink;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Review D-57: the ops dashboard links of the platform settings: named, absolute http(s), at most ten. */
class OpsLinksTest {
    @Test
    void keepsNamedWebAddressesTrimmed() {
        assertThat(OpsLinks.valid(List.of(new OpsLink(" Logs ", " https://logs.example.com/boqlet "), new OpsLink("Metrics", "http://grafana.internal:3000/d/x"))))
                .containsExactly(new OpsLink("Logs", "https://logs.example.com/boqlet"), new OpsLink("Metrics", "http://grafana.internal:3000/d/x"));
        assertThat(OpsLinks.valid(null)).isEmpty();
    }

    @Test
    void refusesWhatIsNotADashboardLink() {
        for (var bad : List.of(new OpsLink("", "https://logs.example.com"), new OpsLink("x".repeat(61), "https://logs.example.com"),
                new OpsLink("Logs", "javascript:alert(1)"), new OpsLink("Logs", "/admin/health"), new OpsLink("Logs", "https://"),
                new OpsLink("Logs", "https://logs example.com"))) {
            assertThatThrownBy(() -> OpsLinks.valid(List.of(bad))).as(bad.toString()).isInstanceOf(ApiException.class);
        }
        assertThatThrownBy(() -> OpsLinks.valid(Collections.nCopies(11, new OpsLink("Logs", "https://logs.example.com"))))
                .isInstanceOf(ApiException.class);
    }
}
