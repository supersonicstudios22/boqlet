package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Map;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-018: the names preview and the scope preview of a model version resolve names with the project's default
 * dictionaries (and its project dictionary) when the request leaves `dictionaryVersionIds` out, as the contract says.
 * The generated request started the field as an empty list, so "left out" read as "none" and every name came back
 * unresolved. Left out or null is the project's dictionaries; an empty list is still none (the Library's names tab
 * with every layer switched off).
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + PreviewDictionariesTest.ORIGIN,
        "boqlet.auth.invitation-secret=preview-dictionaries-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class PreviewDictionariesTest {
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
    /** The engine resolves the names; the test reads which dictionaries it was given. */
    @MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private UUID version;
    private int defaults;
    private volatile Map<String, ?> sent;

    @BeforeEach
    void aReadyModelVersion() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        when(worker.rpc(anyString(), anyMap(), any())).thenAnswer(call -> {
            sent = call.getArgument(1);
            boolean names = "names".equals(call.getArgument(0));
            return json.readValue(names ? "{\"names\":[]}" : "{\"elements\":0,\"exclude\":[],\"include\":[]}", call.<Class<?>>getArgument(2));
        });
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("preview-" + tag + "@example.test", "Preview Lead");
        String org = Lenient.text(send("/api/v1/orgs", "{\"name\":\"Preview Firm\",\"slug\":\"preview-" + tag + "\"}", 201).path("id"));
        var project = send("/api/v1/orgs/" + org + "/projects", "{\"name\":\"Preview\"}", 201);
        defaults = project.path("defaults").path("dictionaryVersionIds").size();
        assertThat(defaults).as("a new project starts with default dictionaries").isPositive();
        // The project's own dictionary comes with them once it has a published version.
        defaults += db.queryForObject("""
                SELECT count(*) FROM presets d JOIN projects p ON p.project_dictionary_id = d.id
                WHERE p.id = ?::uuid AND d.latest_published_version_id IS NOT NULL
                """, Integer.class, Lenient.text(project.path("id")));
        UUID model = UUID.randomUUID();
        version = UUID.randomUUID();
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "preview-" + tag + "@example.test");
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Model', 'architecture')", model, Lenient.text(project.path("id")));
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'model.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz"}', ?)
                """, version, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", version, model);
    }

    @Test
    void theNamesPreviewUsesTheProjectsDictionariesWhenNoneAreNamed() throws Exception {
        String path = "/api/v1/model-versions/" + version + "/names";
        send(path, "{}", 200);
        assertThat(dictionaries()).as("left out: the project's dictionaries").hasSize(defaults);
        send(path, "{\"dictionaryVersionIds\":null}", 200);
        assertThat(dictionaries()).as("null: the project's dictionaries").hasSize(defaults);
        send(path, "{\"dictionaryVersionIds\":[]}", 200);
        assertThat(dictionaries()).as("an empty list: none").isEmpty();
    }

    @Test
    void theScopePreviewUsesTheProjectsDictionariesWhenNoneAreNamed() throws Exception {
        String path = "/api/v1/model-versions/" + version + "/scope-preview";
        send(path, "{\"scope\":{}}", 200);
        assertThat(dictionaries()).as("left out: the project's dictionaries").hasSize(defaults);
        send(path, "{\"scope\":{},\"dictionaryVersionIds\":[]}", 200);
        assertThat(dictionaries()).as("an empty list: none").isEmpty();
    }

    private List<?> dictionaries() {
        return (List<?>) sent.get("dictionaries");
    }

    private JsonNode send(String path, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(post(path).content(body), session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
