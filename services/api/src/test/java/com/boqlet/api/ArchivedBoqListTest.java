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
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * `GET /projects/{id}/boqs` and archived BoQs (F04 §6). QA BUG-007: the list left archived BoQs out with no way to
 * ask for them, so the app's "Show archived" never appeared and an archived BoQ could not be found or restored.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ArchivedBoqListTest.ORIGIN,
        "boqlet.auth.invitation-secret=archived-boq-list-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ArchivedBoqListTest {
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
    private Cookie session;
    private String project;
    private String kept;
    private String archived;

    @BeforeEach
    void twoBoqsOneArchived() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("archive-" + tag + "@example.test", "Archive Lead");
        String org = Lenient.text(send(post("/api/v1/orgs"), "{\"name\":\"Archive Firm\",\"slug\":\"archive-" + tag + "\"}", 201).path("id"));
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Archive\"}", 201).path("id"));
        kept = Lenient.text(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}", 201).path("id"));
        archived = Lenient.text(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Abandoned variant\"}", 201).path("id"));
        send(post("/api/v1/boqs/" + archived + "/archive"), null, 200);
    }

    @Test
    void theListLeavesArchivedBoqsOutUnlessAskedFor() throws Exception {
        assertThat(the(list(""), "id")).containsExactly(kept);
        assertThat(the(list("?includeArchived=false"), "id")).containsExactly(kept);
    }

    @Test
    void withIncludeArchivedTheArchivedBoqIsListedAndFlagged() throws Exception {
        var all = list("?includeArchived=true");

        assertThat(all).hasSize(2);
        assertThat(Lenient.text(all.get(0).path("id"))).isEqualTo(kept);
        assertThat(Lenient.asBoolean(all.get(0).path("archived"))).isFalse();
        assertThat(Lenient.text(all.get(1).path("id"))).isEqualTo(archived);
        assertThat(Lenient.asBoolean(all.get(1).path("archived"))).isTrue();
        assertThat(Lenient.asBoolean(all.get(1).path("currentRevision").path("permissions").path("editBoqs"))).isFalse();
    }

    @Test
    void aRestoredBoqIsBackInTheList() throws Exception {
        send(patch("/api/v1/boqs/" + archived), "{\"archived\":false}", 200);

        assertThat(the(list(""), "name")).containsExactly("Tender", "Abandoned variant");
    }

    /** One field of every listed BoQ, in the list's order. */
    private static java.util.List<String> the(JsonNode boqs, String field) {
        var values = new java.util.ArrayList<String>();
        boqs.forEach(boq -> values.add(Lenient.text(boq.path(field))));
        return values;
    }

    private JsonNode list(String query) throws Exception {
        return send(get("/api/v1/projects/" + project + "/boqs" + query), null, 200);
    }

    private JsonNode send(MockHttpServletRequestBuilder request, String body, int expected) throws Exception {
        var response = http.perform(body == null ? signIn.as(request, session) : signIn.as(request, session).content(body)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
