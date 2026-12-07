package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.ParamRename;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-071: {@code POST /presets/rename-param} onto a slot the document already has answers {@code 409 id_taken};
 * it used to answer 200 with the two keys of {@code params} collapsed into one (a slot lost, its uses reading the
 * other slot). The engine is not asked. A free name still goes to the engine.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + RenameParamTakenTest.ORIGIN,
        "boqlet.auth.invitation-secret=rename-param-taken-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class RenameParamTakenTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @org.springframework.test.context.bean.override.mockito.MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    @Test
    void renamingASlotOntoAnotherSlotOfTheDocumentIsIdTaken() throws Exception {
        newOrg("slots");
        String doc = "{\"params\":{\"wall_unit\":{\"type\":\"choice\"},\"wall_surface\":{\"type\":\"choice\"}},"
                + "\"items\":[{\"id\":\"walls\",\"quantity\":\"p.wall_unit\"}]}";
        var refused = refused(send(post("/api/v1/presets/rename-param"),
                "{\"doc\":" + doc + ",\"from\":\"wall_unit\",\"to\":\"wall_surface\"}"), 409, "id_taken");
        assertThat(refused.path("message").asText()).contains("wall_surface");
        verifyNoInteractions(worker);

        when(worker.rpc(eq("rename-param"), any(), eq(ParamRename.class))).thenReturn(new ParamRename());
        ok(send(post("/api/v1/presets/rename-param"), "{\"doc\":" + doc + ",\"from\":\"wall_unit\",\"to\":\"wall_measure\"}"), 200);
        ok(send(post("/api/v1/presets/rename-param"), "{\"doc\":" + doc + ",\"from\":\"wall_unit\",\"to\":\"wall_unit\"}"), 200);
        verify(worker, times(2)).rpc(eq("rename-param"), any(), eq(ParamRename.class));
    }

    private String newOrg(String name) throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        session = signIn.browser(name + "-" + tag + "@example.test", "Test Person");
        return ok(send(post("/api/v1/orgs"), "{\"name\":\"Test Firm\",\"slug\":\"" + name + "-" + tag + "\"}"), 201).path("id").asText();
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return http.perform(signIn.as(body == null ? request : request.content(body), session)).andReturn().getResponse();
    }

    private JsonNode ok(MockHttpServletResponse response, int expected) throws Exception {
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }

    private JsonNode refused(MockHttpServletResponse response, int status, String code) throws Exception {
        var error = ok(response, status);
        assertThat(error.path("code").asText()).as(response.getContentAsString()).isEqualTo(code);
        return error;
    }
}
