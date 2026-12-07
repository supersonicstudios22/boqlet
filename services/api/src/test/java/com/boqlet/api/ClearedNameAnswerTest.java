package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * A name answer and its entry in the project dictionary (F05 §3 and §6: `answer:<field>:<raw>`, written with the
 * answer unless the request says no). QA BUG-008: clearing the answer left the entry, so the next run still read the
 * name from the project dictionary and never asked again. The entry follows the answer: gone when the answer is
 * cleared, and when it is replaced by one that isn't written to the dictionary.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ClearedNameAnswerTest.ORIGIN,
        "boqlet.auth.invitation-secret=cleared-name-answer-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ClearedNameAnswerTest {
    static final String ORIGIN = "https://booqlet.test";
    private static final String WALL = "name:material:Brick, common";
    private static final String ROOM = "name:space_name:Room";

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
    /** The engine checks a dictionary before it is published; here every document is fine. */
    @MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private String project;

    @BeforeEach
    void aProject() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        when(worker.rpc(eq("check"), anyMap(), any())).thenAnswer(call -> json.readValue("{\"ok\":true,\"problems\":[]}", call.<Class<?>>getArgument(2)));
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("names-" + tag + "@example.test", "Names Lead");
        String org = Lenient.text(send(post("/api/v1/orgs"), "{\"name\":\"Names Firm\",\"slug\":\"names-" + tag + "\"}", 201).path("id"));
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Names\"}", 201).path("id"));
    }

    @Test
    void clearingANameAnswerRemovesItsProjectDictionaryEntry() throws Exception {
        answer(ROOM, "\"non_physical\"", true);
        String decision = answer(WALL, "\"non_physical\"", true);
        assertThat(entries()).contains("answer:material:Brick, common", "answer:space_name:Room");
        int before = versions();

        clear(decision);

        assertThat(entries()).as("the cleared answer's entry").doesNotContain("answer:material:Brick, common")
                .as("another answer's entry").contains("answer:space_name:Room");
        assertThat(versions()).as("a new published version of the project dictionary").isEqualTo(before + 1);
    }

    /** An open draft of the project dictionary got the entry with the answer (A-43); publishing it must not bring it back. */
    @Test
    void clearingRemovesTheEntryFromAnOpenDraftToo() throws Exception {
        String dictionary = db.queryForObject("SELECT project_dictionary_id::text FROM projects WHERE id = ?::uuid", String.class, project);
        String published = db.queryForObject("""
                SELECT v.doc::text FROM presets d JOIN preset_versions v ON v.id = d.latest_published_version_id WHERE d.id = ?::uuid
                """, String.class, dictionary);
        send(put("/api/v1/presets/" + dictionary + "/draft"), "{\"doc\":" + published + "}", 200);
        String decision = answer(WALL, "\"non_physical\"", true);
        assertThat(ids(draft())).contains("answer:material:Brick, common");

        clear(decision);

        assertThat(ids(draft())).doesNotContain("answer:material:Brick, common");
    }

    @Test
    void replacingANameAnswerByLeaveItRemovesTheEntry() throws Exception {
        answer(WALL, "\"non_physical\"", true);

        answer(WALL, "null", true);

        assertThat(entries()).doesNotContain("answer:material:Brick, common");
    }

    /** A new answer that is kept out of the dictionary doesn't leave the earlier answer's term there. */
    @Test
    void replacingANameAnswerWithoutTheDictionaryRemovesTheEarlierEntry() throws Exception {
        answer(WALL, "\"non_physical\"", true);

        answer(WALL, "\"" + otherTerm() + "\"", false);

        assertThat(entries()).doesNotContain("answer:material:Brick, common");
    }

    @Test
    void clearingAnAnswerThatWroteNoEntryPublishesNothing() throws Exception {
        String decision = answer(WALL, "\"non_physical\"", false);
        int before = versions();

        clear(decision);

        assertThat(versions()).isEqualTo(before);
    }

    /**
     * QA BUG-028: the dictionary already has an entry for the name (hand-written, another term). The engine takes
     * the first entry that matches, so the answer's entry, appended, was dead: the name kept its old term. It is
     * put first, in the published version and in an open draft.
     */
    @Test
    void anAnswersEntryComesBeforeTheDictionarysOlderEntryForTheName() throws Exception {
        String dictionary = db.queryForObject("SELECT project_dictionary_id::text FROM projects WHERE id = ?::uuid", String.class, project);
        db.update("""
                UPDATE preset_versions v SET doc = jsonb_set(doc, '{entries}', doc->'entries' || CAST(? AS jsonb))
                FROM presets d WHERE d.id = ?::uuid AND v.id = d.latest_published_version_id
                """, "[{\"id\":\"hand\",\"field\":\"material\",\"match\":{\"exact\":\"brick, common\"},\"term\":\"" + otherTerm() + "\"},"
                + "{\"id\":\"other\",\"field\":\"material\",\"match\":{\"exact\":\"Stone\"},\"term\":\"" + otherTerm() + "\"}]", dictionary);
        String published = db.queryForObject("""
                SELECT v.doc::text FROM presets d JOIN preset_versions v ON v.id = d.latest_published_version_id WHERE d.id = ?::uuid
                """, String.class, dictionary);
        send(put("/api/v1/presets/" + dictionary + "/draft"), "{\"doc\":" + published + "}", 200);

        answer(WALL, "\"non_physical\"", true);

        assertThat(entries()).as("the published version: the answer first, nothing lost")
                .startsWith("answer:material:Brick, common").contains("hand", "other");
        assertThat(ids(draft())).as("the open draft").startsWith("answer:material:Brick, common").contains("hand", "other");

        // A changed answer keeps its place before the older entry.
        answer(ROOM, "\"non_physical\"", true);
        answer(WALL, "\"" + otherTerm() + "\"", true);
        assertThat(entries().indexOf("answer:material:Brick, common")).isLessThan(entries().indexOf("hand"));
    }

    /** A term of the vocabulary other than `non_physical`, as the system dictionary uses one. */
    private String otherTerm() {
        return db.queryForObject("""
                SELECT e->>'term' FROM preset_versions v, jsonb_array_elements(v.doc->'entries') e
                WHERE e->>'field' = 'material' AND e->>'term' <> 'non_physical' LIMIT 1
                """, String.class);
    }

    private String answer(String question, String answer, boolean dictionary) throws Exception {
        var saved = send(post("/api/v1/projects/" + project + "/decisions"), "{\"decisions\":[{\"questionId\":\"" + question
                + "\",\"kind\":\"unknown_name\",\"answer\":" + answer + "}],\"addToProjectDictionary\":" + dictionary + "}", 200);
        return Lenient.text(saved.path("decisions").get(0).path("id"));
    }

    private void clear(String decision) throws Exception {
        var response = http.perform(signIn.as(delete("/api/v1/decisions/" + decision), session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(204);
    }

    private List<String> entries() throws Exception {
        return ids(json.readTree(db.queryForObject("""
                SELECT v.doc::text FROM projects p JOIN presets d ON d.id = p.project_dictionary_id
                JOIN preset_versions v ON v.id = d.latest_published_version_id WHERE p.id = ?::uuid
                """, String.class, project)));
    }

    private JsonNode draft() throws Exception {
        return json.readTree(db.queryForObject("""
                SELECT v.doc::text FROM projects p JOIN presets d ON d.id = p.project_dictionary_id
                JOIN preset_versions v ON v.id = d.draft_version_id WHERE p.id = ?::uuid
                """, String.class, project));
    }

    private static List<String> ids(JsonNode doc) {
        var ids = new ArrayList<String>();
        doc.path("entries").forEach(entry -> ids.add(Lenient.text(entry.path("id"))));
        return ids;
    }

    private int versions() {
        return db.queryForObject("""
                SELECT count(*) FROM preset_versions v JOIN projects p ON p.project_dictionary_id = v.preset_id
                WHERE p.id = ?::uuid AND v.status = 'published'
                """, Integer.class, project);
    }

    private JsonNode send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session).content(body)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
