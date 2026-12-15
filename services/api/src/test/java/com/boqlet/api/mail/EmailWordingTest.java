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
        var en = EmailDelivery.wording("revision.review_requested", params, "en");
        assertThat(en.subject()).isEqualTo("A BoQ is ready for your review: Tender A · Duplex");
        // QA BUG-079: the body names who asks, as the bell does.
        assertThat(en.body()).isEqualTo("Lea asks you to review a BoQ: Tender A · Duplex.\n\n2 questions open.\n\nMessage: Please check the walls");
        var sr = EmailDelivery.wording("revision.review_requested", params, "sr");
        assertThat(sr.subject()).isEqualTo("Predmer čeka vaš pregled: Tender A · Duplex");
        assertThat(sr.body()).startsWith("Lea traži vaš pregled predmera: Tender A · Duplex.")
                .contains("\n\nOtvorenih pitanja: 2.\n\nPoruka: Please check the walls");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":1}"), "en").body())
                .isEqualTo("A BoQ is ready for your review: Tender A.\n\n1 question open.");
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"openQuestions\":0}"), "en").body())
                .endsWith("\n\nNo questions open.");
        // A notice sent before G-009 has no count: it says nothing about questions rather than "0".
        assertThat(EmailDelivery.wording("revision.review_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\"}"), "en").body())
                .isEqualTo("A BoQ is ready for your review: Tender A.");
    }

    /** QA BUG-079: a review's outcome says who decided and, for changes, what the reviewer asked for. */
    @Test
    void aReviewOutcomeNamesTheReviewerAndCarriesTheComment() throws Exception {
        var params = json.readTree("""
                {"boq":"Tender","revision":"A","label":"A","by":"Ana","project":"Duplex","comment":"Please re-check the opening deduction."}
                """);
        var changes = EmailDelivery.wording("revision.changes_requested", params, "en");
        assertThat(changes.subject()).isEqualTo("Changes were requested on a BoQ: Tender A · Duplex");
        assertThat(changes.body()).isEqualTo("Ana requested changes on a BoQ: Tender A · Duplex.\n\nComment: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.changes_requested", params, "sr").body())
                .isEqualTo("Ana traži izmene predmera: Tender A · Duplex.\n\nKomentar: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.approved", params, "en").body())
                .isEqualTo("Ana approved a BoQ: Tender A · Duplex.\n\nComment: Please re-check the opening deduction.");
        assertThat(EmailDelivery.wording("revision.approved", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\",\"by\":\"Ana\"}"), "sr").body())
                .isEqualTo("Predmer je odobren (Ana): Tender A.");
        // Any other notice keeps its subject as the first sentence.
        assertThat(EmailDelivery.wording("boq.confirmed", params, "en").body()).startsWith("A BoQ was confirmed: Tender A · Duplex.");
        // A notice without the person (an older one) reads as before.
        assertThat(EmailDelivery.wording("revision.changes_requested", json.readTree("{\"boq\":\"Tender\",\"revision\":\"A\"}"), "en").body())
                .isEqualTo("Changes were requested on a BoQ: Tender A.");
    }

    @Test
    void confirmAndReopenSubjectsEndInTheProject() throws Exception {
        var params = json.readTree("{\"boq\":\"Tender\",\"revision\":\"B\",\"project\":\"Duplex\",\"reason\":\"Brief\"}");
        assertThat(EmailDelivery.wording("boq.confirmed", params, "en").subject()).isEqualTo("A BoQ was confirmed: Tender B · Duplex");
        assertThat(EmailDelivery.wording("boq.reopened", params, "en").subject()).isEqualTo("A BoQ was reopened: Tender B · Duplex");
        assertThat(EmailDelivery.wording("revision.approved", params, "sr").subject()).isEqualTo("Predmer je odobren: Tender B · Duplex");
    }

    /** German and Croatian emails say the same things in their words (a plan notice, a review, a failed model). */
    @Test
    void germanAndCroatianSayTheSame() throws Exception {
        var review = json.readTree("""
                {"boq":"Tender","revision":"A","by":"Lea","project":"Duplex","openQuestions":2,"message":"Bitte Wände prüfen"}
                """);
        var de = EmailDelivery.wording("revision.review_requested", review, "de");
        assertThat(de.subject()).isEqualTo("Ein LV wartet auf Ihre Prüfung: Tender A · Duplex");
        assertThat(de.body()).isEqualTo("Lea bittet Sie, ein LV zu prüfen: Tender A · Duplex.\n\n2 offene Rückfragen.\n\nNachricht: Bitte Wände prüfen");
        assertThat(EmailDelivery.wording("revision.review_requested", review, "hr").body())
                .isEqualTo("Lea traži vaš pregled troškovnika: Tender A · Duplex.\n\nOtvorenih pitanja: 2.\n\nPoruka: Bitte Wände prüfen");
        var ending = json.readTree("""
                {"plan":"Studio","kind":"trial","days":1,"endsAt":"2026-12-20T00:00:00Z","fallback":"Free"}
                """);
        assertThat(EmailDelivery.wording("plan.ending", ending, "en").body()).isEqualTo(
                "Your Studio trial ends in 1 day (2026-12-20, UTC); then you are on Free. To keep it, ask for the plan on the billing page.");
        assertThat(EmailDelivery.wording("plan.ending", ending, "de").body()).startsWith("Ihre Testphase von Studio endet in 1 Tag (2026-12-20, UTC)");
        assertThat(EmailDelivery.wording("plan.ending", ending, "sr").body())
                .isEqualTo("Probni period plana Studio ističe za 1 d. (2026-12-20, UTC); zatim prelazite na Free.");
        var failed = json.readTree("{\"model\":\"Garage\",\"version\":2,\"fileName\":\"g.ifc\",\"code\":\"corrupt_file\"}");
        assertThat(EmailDelivery.wording("job.failed", failed, "en").body()).isEqualTo("Garage v2 (g.ifc) could not be processed: file damaged.");
        assertThat(EmailDelivery.wording("job.failed", failed, "de").body()).isEqualTo("Garage v2 (g.ifc) konnte nicht verarbeitet werden: Datei beschädigt.");
        assertThat(EmailDelivery.wording("job.failed", failed, "hr").subject()).isEqualTo("Obrada nije uspjela: Garage v2 (g.ifc)");
        assertThat(EmailDelivery.wording("something.new", json.readTree("{}"), "de").subject()).isEqualTo("Sie haben eine neue Benachrichtigung");
    }

    @Test
    void namesTheRoleInTheInvitationsLanguage() {
        assertThat(EmailDelivery.role(MailTexts.of("en"), "library_editor")).isEqualTo("a library editor");
        assertThat(EmailDelivery.role(MailTexts.of("sr"), "owner")).isEqualTo("vlasnik");
        assertThat(EmailDelivery.role(MailTexts.of("hr"), "library_editor")).isEqualTo("urednik knjižnice");
        assertThat(EmailDelivery.role(MailTexts.of("de"), "unknown")).isEqualTo("Mitglied");
    }

    @Test
    void saysWhyAModelFailedInAFewWords() {
        assertThat(EmailDelivery.reason("truncated_file", "en")).isEqualTo("file cut short");
        assertThat(EmailDelivery.reason("corrupt_file", "en")).isEqualTo("file damaged");
        assertThat(EmailDelivery.reason("archive_entries", "en")).isEqualTo("archive without exactly one IFC");   // BUG-020
        assertThat(EmailDelivery.reason("archive_entries", "sr")).isEqualTo("arhiva nema tačno jedan IFC");
        assertThat(EmailDelivery.reason("engine_unavailable", "en")).isEmpty();
        assertThat(EmailDelivery.reason("", "en")).isEmpty();
        assertThat(EmailDelivery.reason("too_large", "de")).isEqualTo("Datei zu groß");
    }
}
