package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * `POST /revisions/{id}/reopen` (Withdraw, F09) under the org option "only the chosen reviewers" (review D-28, DEC-61).
 * QA BUG-009: an approver the version was not sent to could not approve or request changes, but could still end the
 * review by Withdraw, without even the comment Request changes needs. Withdraw is the submitter's side's (the
 * submitter, estimators, leads) and the asked reviewers'; a reviewer who was not asked is refused like the other two.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ReviewWithdrawTest.ORIGIN,
        "boqlet.auth.invitation-secret=review-withdraw-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ReviewWithdrawTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;

    private NativeSignIn signIn;
    private String tag;
    private String org;
    private String project;
    private String revision;
    private Cookie owner;
    private Cookie estimator;
    private Cookie chosen;
    private Cookie notChosen;

    /** An org with approval on, a BoQ whose working version the estimator sent to one of the project's two approvers. */
    @BeforeEach
    void aVersionInReview() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        tag = UUID.randomUUID().toString().substring(0, 8);
        owner = signIn.browser("owner-" + tag + "@example.test", "Review Owner");
        org = Lenient.text(send(owner, post("/api/v1/orgs"), "{\"name\":\"Review Firm\",\"slug\":\"review-" + tag + "\"}", 201).path("id"));
        db.update("UPDATE subscriptions SET plan_id = 'team' WHERE org_id = ?::uuid", org);
        project = Lenient.text(send(owner, post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Review\"}", 201).path("id"));
        String boq = Lenient.text(send(owner, post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}", 201).path("id"));
        revision = db.queryForObject("SELECT current_revision_id::text FROM boqs WHERE id = ?::uuid", String.class, boq);
        estimator = member("estimator", "estimator");
        chosen = member("chosen", "approver");
        notChosen = member("other", "approver");
        policy(true);
        inReview();
    }

    @Test
    void anApproverWhoWasNotChosenCannotWithdrawTheReview() throws Exception {
        assertThat(Lenient.asBoolean(permissions(notChosen).path("withdraw"))).as("withdraw offered to the approver who was not asked").isFalse();

        var refused = reopen(notChosen);

        assertThat(refused.getStatus()).as(refused.getContentAsString()).isEqualTo(403);
        var error = json.readTree(refused.getContentAsString());
        assertThat(Lenient.text(error.path("code"))).isEqualTo("not_chosen_reviewer");
        assertThat(Lenient.text(error.path("details").path("required"))).isEqualTo("approver");
        assertThat(status()).isEqualTo("in_review");
    }

    /** An approved version is no different: the approver who was not asked doesn't undo the approval either. */
    @Test
    void anApproverWhoWasNotChosenCannotWithdrawAnApprovedVersion() throws Exception {
        db.update("UPDATE boq_revisions SET status = 'approved', approved_by = ?, approved_at = now() WHERE id = ?::uuid", user("chosen"), revision);

        assertThat(Lenient.asBoolean(permissions(notChosen).path("withdraw"))).isFalse();
        assertThat(reopen(notChosen).getStatus()).isEqualTo(403);
        assertThat(status()).isEqualTo("approved");
    }

    @Test
    void theChosenReviewerAndTheSubmittersSideStillWithdraw() throws Exception {
        for (Cookie who : new Cookie[]{chosen, estimator, owner}) {
            assertThat(Lenient.asBoolean(permissions(who).path("withdraw"))).isTrue();
            var done = reopen(who);
            assertThat(done.getStatus()).as(done.getContentAsString()).isEqualTo(200);
            assertThat(status()).isEqualTo("draft");
            inReview();
        }
    }

    /** The default (the option off, F09 §4): any approver of the project withdraws, as before. */
    @Test
    void withTheOptionOffAnyApproverWithdraws() throws Exception {
        policy(false);

        assertThat(Lenient.asBoolean(permissions(notChosen).path("withdraw"))).isTrue();
        assertThat(reopen(notChosen).getStatus()).isEqualTo(200);
        assertThat(status()).isEqualTo("draft");
    }

    private void policy(boolean onlyChosen) throws Exception {
        send(owner, patch("/api/v1/orgs/" + org), "{\"settings\":{\"approvalRequired\":true,\"onlyChosenReviewers\":" + onlyChosen + "}}", 200);
    }

    /** The working version as `POST /revisions/{id}/submit` leaves it: in review, sent to the chosen approver. */
    private void inReview() {
        db.update("""
                UPDATE boq_revisions SET status = 'in_review', reviewers = ARRAY[?]::uuid[], submitted_by = ?, submitted_at = now(),
                    approved_by = NULL, approved_at = NULL WHERE id = ?::uuid
                """, user("chosen"), user("estimator"), revision);
    }

    /** A new person of the org with a role on the project (as an accepted invitation leaves them). */
    private Cookie member(String name, String role) throws Exception {
        Cookie cookie = signIn.browser(name + "-" + tag + "@example.test", name);
        db.update("INSERT INTO memberships (org_id, user_id, role) VALUES (?::uuid, ?, 'member')", org, user(name));
        db.update("INSERT INTO project_members (org_id, project_id, user_id, role) VALUES (?::uuid, ?::uuid, ?, ?)", org, project, user(name), role);
        return cookie;
    }

    private UUID user(String name) {
        return db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, name + "-" + tag + "@example.test");
    }

    private String status() {
        return db.queryForObject("SELECT status FROM boq_revisions WHERE id = ?::uuid", String.class, revision);
    }

    private JsonNode permissions(Cookie who) throws Exception {
        return send(who, get("/api/v1/revisions/" + revision), null, 200).path("permissions");
    }

    private MockHttpServletResponse reopen(Cookie who) throws Exception {
        return http.perform(signIn.as(post("/api/v1/revisions/" + revision + "/reopen"), who)).andReturn().getResponse();
    }

    private JsonNode send(Cookie who, MockHttpServletRequestBuilder request, String body, int expected) throws Exception {
        var response = http.perform(body == null ? signIn.as(request, who) : signIn.as(request, who).content(body)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
