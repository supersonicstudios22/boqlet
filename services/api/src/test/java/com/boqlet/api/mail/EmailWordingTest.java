package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

/** Review C-49: an email names what it is about ("Garage v2 (garage.ifc)") and why a model failed. */
class EmailWordingTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void namesTheModelVersionAndFileOrTheBoq() throws Exception {
        assertThat(EmailDelivery.about(json.readTree("{\"model\":\"Garage\",\"version\":2,\"fileName\":\"S13-truncated.ifc\"}")))
                .isEqualTo("Garage v2 (S13-truncated.ifc)");
        assertThat(EmailDelivery.about(json.readTree("{\"boq\":\"Tender\",\"revision\":\"B\"}"))).isEqualTo("Tender B");
        assertThat(EmailDelivery.about(json.readTree("{}"))).isEmpty();
    }

    @Test
    void saysWhyAModelFailedInAFewWords() {
        assertThat(EmailDelivery.reason("truncated_file", false)).isEqualTo("file cut short");
        assertThat(EmailDelivery.reason("corrupt_file", false)).isEqualTo("file damaged");
        assertThat(EmailDelivery.reason("engine_unavailable", false)).isEmpty();
    }
}
