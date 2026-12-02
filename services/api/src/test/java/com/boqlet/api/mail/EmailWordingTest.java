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
    void aReviewRequestNamesTheProjectTheOpenQuestionsAndTheMessage() throws Exception {
        var params = json.readTree("""
                {"boq":"Tender","revision":"A","label":"A","by":"Lea","project":"Duplex","openQuestions":2,"message":"Please check the walls"}
                """);
        var en = EmailDelivery.wording("revision.review_requested", params, false);
        assertThat(en.subject()).isEqualTo("A BoQ is ready for your review: Tender A · Duplex");
        assertThat(en.body()).isEqualTo("A BoQ is ready for your review: Tender A · Duplex.\n\n2 questions open.\n\nMessage: Please check the walls");
        var sr = EmailDelivery.wording("revision.review_requested", params, true);
        assertThat(sr.subject()).isEqualTo("Predmer čeka vaš pregled: Tender A · Duplex");
        assertThat(sr.body()).contains("\n\nOtvorenih pitanja: 2.\n\nPoruka: Please check the walls");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":1}"), false).body())
                .isEqualTo("A BoQ is ready for your review: Tender A.\n\n1 question open.");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":0}"), false).body())
                .endsWith("\n\nNo questions open.");
        // A notice sent before G-009 has no count: it says nothing about questions rather than "0".
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\"}"), false).body())
                .isEqualTo("A BoQ is ready for your review: Tender A.");
    }

    @Test
    void confirmAndReopenSubjectsEndInTheProject() throws Exception {
        var params = json.readTree("{\"boq\":\"Tender\",\"revision\":\"B\",\"project\":\"Duplex\",\"reason\":\"Brief\"}");
        assertThat(EmailDelivery.wording("boq.confirmed", params, false).subject()).isEqualTo("A BoQ was confirmed: Tender B · Duplex");
        assertThat(EmailDelivery.wording("boq.reopened", params, false).subject()).isEqualTo("A BoQ was reopened: Tender B · Duplex");
        assertThat(EmailDelivery.wording("revision.approved", params, true).subject()).isEqualTo("Predmer je odobren: Tender B · Duplex");
    }

    @Test
    void saysWhyAModelFailedInAFewWords() {
        assertThat(EmailDelivery.reason("truncated_file", false)).isEqualTo("file cut short");
        assertThat(EmailDelivery.reason("corrupt_file", false)).isEqualTo("file damaged");
        assertThat(EmailDelivery.reason("engine_unavailable", false)).isEmpty();
    }
}
