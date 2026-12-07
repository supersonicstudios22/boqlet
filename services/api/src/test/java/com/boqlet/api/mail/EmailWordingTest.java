package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/** Review C-49: an email names what it is about ("Garage v2 (garage.ifc)") and why a model failed. */
class EmailWordingTest {
    private final ObjectMapper json = Lenient.mapper();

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
        // QA BUG-079: the body names who asks, as the bell does.
        assertThat(en.body()).isEqualTo("Lea asks you to review a BoQ: Tender A · Duplex.\n\n2 questions open.\n\nMessage: Please check the walls");
        var sr = EmailDelivery.wording("revision.review_requested", params, true);
        assertThat(sr.subject()).isEqualTo("Predmer čeka vaš pregled: Tender A · Duplex");
        assertThat(sr.body()).startsWith("Lea traži vaš pregled predmera: Tender A · Duplex.")
                .contains("\n\nOtvorenih pitanja: 2.\n\nPoruka: Please check the walls");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":1}"), false).body())
                .isEqualTo("A BoQ is ready for your review: Tender A.\n\n1 question open.");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":0}"), false).body())
                .endsWith("\n\nNo questions open.");
        // A notice sent before G-009 has no count: it says nothing about questions rather than "0".
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\"}"), false).body())
                .isEqualTo("A BoQ is ready for your review: Tender A.");
    }

    /** QA BUG-079: a review's outcome says who decided and, for changes, what the reviewer asked for. */
    @Test
    void aReviewOutcomeNamesTheReviewerAndCarriesTheComment() throws Exception {
        var params = json.readTree("""
                {"boq":"Tender","revision":"A","label":"A","by":"Ana","project":"Duplex","comment":"Please re-check the opening deduction."}
                """);
        var changes = EmailDelivery.wording("revision.changes_requested", params, false);
        assertThat(changes.subject()).isEqualTo("Changes were requested on a BoQ: Tender A · Duplex");
        assertThat(changes.body()).isEqualTo("Ana requested changes on a BoQ: Tender A · Duplex.\n\nComment: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.changes_requested", params, true).body())
                .isEqualTo("Ana traži izmene predmera: Tender A · Duplex.\n\nKomentar: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.approved", params, false).body())
                .isEqualTo("Ana approved a BoQ: Tender A · Duplex.\n\nComment: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.approved", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"by\":\"Ana\"}"), true).body())
                .isEqualTo("Predmer je odobren (Ana): Tender A.");
        // Any other notice keeps its subject as the first sentence.
        assertThat(EmailDelivery.wording("boq.confirmed", params, false).body()).startsWith("A BoQ was confirmed: Tender A · Duplex.");
        // A notice without the person (an older one) reads as before.
        assertThat(EmailDelivery.wording("revision.changes_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\"}"), false).body())
                .isEqualTo("Changes were requested on a BoQ: Tender A.");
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
        assertThat(EmailDelivery.reason("archive_entries", false)).isEqualTo("archive without exactly one IFC");   // BUG-020
        assertThat(EmailDelivery.reason("archive_entries", true)).isEqualTo("arhiva nema tačno jedan IFC");
        assertThat(EmailDelivery.reason("engine_unavailable", false)).isEmpty();
    }
}
