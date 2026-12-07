package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.boq.BsddSearch;
import com.boqlet.api.boq.NameSuggester;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Reviews D-06b and D-07: terms proposed for an unknown name from bSDD and the operator's name suggester.
 * With the org's opt-ins off nothing is called; bSDD answers are cached per name; a suggester that isn't
 * configured is `unconfigured`; a failing source is `unavailable` and the other still answers. Proposals are
 * only returned: nothing is written as a decision.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=https://booqlet.test",
        "boqlet.auth.invitation-secret=name-proposals-test-signing-secret-2026"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class NameProposalsTest {
    private static final String ORIGIN = "https://booqlet.test";
    private static final String PASSWORD = "a long name proposals password";
    private static final SecureRandom RANDOM = new SecureRandom();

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
    @MockitoBean BsddSearch bsdd;
    @MockitoBean NameSuggester suggester;
    @MockitoBean WorkerClient worker;

    private Cookie session;
    private UUID org;
    private UUID project;

    @BeforeEach
    void projectOfAnOrg() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        // Review E-29 (D210): the platform allows both sources; the test that it doesn't turns them off itself.
        db.update("UPDATE platform_settings SET bsdd_lookup_allowed = true, name_suggestions_allowed = true");
        String email = "proposals-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
        String token = token();
        var hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        db.update("INSERT INTO native_setup_links VALUES (?, ?, now() + interval '1 hour', 'setup')", email, hash);
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Proposer", "acceptTerms", true))))
                .andExpect(status().isNoContent());
        session = http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email, "password", PASSWORD, "deviceLabel", "Test"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        String slug = "names-" + Long.toString(RANDOM.nextLong() & Long.MAX_VALUE, 36).substring(0, 6);
        org = id(http.perform(post("/api/v1/orgs").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Names Firm\",\"slug\":\"" + slug + "\"}")).andExpect(status().isCreated()));
        project = id(http.perform(post("/api/v1/orgs/" + org + "/projects").header("Origin", ORIGIN).cookie(session)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Names\"}")).andExpect(status().isCreated()));
    }

    @Test
    void withBothOptInsOffNothingLeavesBoqlet() throws Exception {
        propose("type_name", "Wall-Ext_102Bwk").andExpect(status().isOk())
                .andExpect(jsonPath("$.proposals.length()").value(0))
                .andExpect(jsonPath("$.sources.bsdd").value("off")).andExpect(jsonPath("$.sources.ai").value("off"));
        verify(bsdd, never()).classes(anyString());
        verify(suggester, never()).suggest(anyString(), anyString(), anyString(), anyList());
        verify(worker, never()).rpc(anyString(), anyMap(), any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void bsddIsAskedOnceAndCachedAndProposalsAreOnlyReturned() throws Exception {
        settings("{\"bsddLookup\":true}");
        when(bsdd.classes("Wall-Ext_102Bwk")).thenReturn(List.of(
                new BsddSearch.BsddClass("Wall", "IfcWall", "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/IfcWall",
                        "IFC", List.of("IfcWall"))));
        when(worker.rpc(eq("name-proposals"), anyMap(), any())).thenAnswer(call -> json.readValue("""
                {"proposals":[{"term":"wall","source":"bsdd","evidence":{"name":"Wall","code":"IfcWall",
                 "uri":"https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/IfcWall","dictionary":"IFC"}}]}
                """, (Class<Object>) call.getArgument(2)));

        propose("type_name", "Wall-Ext_102Bwk").andExpect(status().isOk())
                .andExpect(jsonPath("$.sources.bsdd").value("used")).andExpect(jsonPath("$.sources.ai").value("off"))
                .andExpect(jsonPath("$.proposals[0].term").value("wall"))
                .andExpect(jsonPath("$.proposals[0].evidence.code").value("IfcWall"));
        var request = ArgumentCaptor.forClass(Map.class);
        verify(worker).rpc(eq("name-proposals"), request.capture(), any());
        assertThat(request.getValue()).containsEntry("field", "type_name").containsEntry("raw", "Wall-Ext_102Bwk");
        assertThat((List<?>) request.getValue().get("bsdd")).hasSize(1);
        assertThat((List<?>) request.getValue().get("ai")).isEmpty();

        // The same name again (any case): from the cache, bSDD isn't called a second time.
        propose("type_name", "wall-ext_102bwk").andExpect(status().isOk()).andExpect(jsonPath("$.sources.bsdd").value("cached"));
        verify(bsdd, times(1)).classes(anyString());
        // Proposed, not applied: no decision was written.
        assertThat(db.queryForObject("SELECT count(*) FROM decisions WHERE project_id = ?", Long.class, project)).isZero();
    }

    @Test
    void aSuggesterThatIsNotConfiguredAndABsddThatFailsAreSaidSo() throws Exception {
        settings("{\"bsddLookup\":true,\"aiNameSuggestions\":true}");
        when(suggester.configured()).thenReturn(false);
        when(bsdd.classes(anyString())).thenThrow(new java.io.IOException("bSDD answered 503"));
        propose("material", "Ziegel MZ 12").andExpect(status().isOk())
                .andExpect(jsonPath("$.proposals.length()").value(0))
                .andExpect(jsonPath("$.sources.bsdd").value("unavailable")).andExpect(jsonPath("$.sources.ai").value("unconfigured"));
        verify(suggester, never()).suggest(anyString(), anyString(), anyString(), anyList());
        // A failure is not cached: the next request asks again.
        clearInvocations(bsdd);
        propose("material", "Ziegel MZ 12").andExpect(status().isOk());
        verify(bsdd, times(1)).classes("Ziegel MZ 12");
    }

    @Test
    void theSuggesterGetsTheNameAndTheTermListOfTheFieldsCategory() throws Exception {
        settings("{\"aiNameSuggestions\":true}");
        when(suggester.configured()).thenReturn(true);
        when(suggester.suggest(eq("Ziegel MZ 12"), eq("material"), eq("material"), anyList()))
                .thenReturn(List.of(new NameSuggester.Suggestion("masonry.brick", 0.82, "Ziegel is German for brick")));
        when(worker.rpc(eq("name-proposals"), anyMap(), any())).thenReturn(null);
        propose("material", "Ziegel MZ 12").andExpect(status().isOk()).andExpect(jsonPath("$.sources.ai").value("used"));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<NameSuggester.Term>> terms = ArgumentCaptor.forClass(List.class);
        verify(suggester).suggest(eq("Ziegel MZ 12"), eq("material"), eq("material"), terms.capture());
        assertThat(terms.getValue()).isNotEmpty().extracting(NameSuggester.Term::id).contains("masonry.brick").doesNotContain("wall");
        verify(bsdd, never()).classes(anyString());
    }

    @Test
    void aSourceThePlatformHasNotAllowedIsNeitherSwitchedOnNorAsked() throws Exception {
        settings("{\"bsddLookup\":true}");
        db.update("UPDATE platform_settings SET bsdd_lookup_allowed = false, name_suggestions_allowed = false");
        // The org sees what the platform allows (its settings page disables the toggles).
        http.perform(get("/api/v1/orgs/" + org).header("Origin", ORIGIN).cookie(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.platformAllows.bsddLookup").value(false))
                .andExpect(jsonPath("$.platformAllows.aiNameSuggestions").value(false));
        // Switching a source on is refused; one already on may stay in a request that changes something else.
        http.perform(patch("/api/v1/orgs/" + org).header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"settings\":{\"aiNameSuggestions\":true}}")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("not_allowed_by_platform"))
                .andExpect(jsonPath("$.details.setting").value("aiNameSuggestions"));
        settings("{\"bsddLookup\":true,\"fourEyes\":false}");
        // The lookup is refused: nothing leaves boqlet, and the sources say why.
        propose("type_name", "Wall-Ext_102Bwk").andExpect(status().isOk())
                .andExpect(jsonPath("$.proposals.length()").value(0))
                .andExpect(jsonPath("$.sources.bsdd").value("not_allowed")).andExpect(jsonPath("$.sources.ai").value("not_allowed"));
        verify(bsdd, never()).classes(anyString());
        verify(suggester, never()).suggest(anyString(), anyString(), anyString(), anyList());
        verify(worker, never()).rpc(anyString(), anyMap(), any());
    }

    @Test
    void aBadFieldOrNameIsRefused() throws Exception {
        propose("colour", "Red").andExpect(status().isBadRequest());
        propose("type_name", " ").andExpect(status().isBadRequest());
    }

    private ResultActions propose(String field, String raw) throws Exception {
        return http.perform(post("/api/v1/projects/" + project + "/name-proposals").header("Origin", ORIGIN).cookie(session)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("field", field, "raw", raw))));
    }

    private void settings(String body) throws Exception {
        http.perform(patch("/api/v1/orgs/" + org).header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"settings\":" + body + "}")).andExpect(status().isOk());
    }

    private UUID id(ResultActions result) throws Exception {
        return UUID.fromString(Lenient.text(json.readTree(result.andReturn().getResponse().getContentAsString()).path("id")));
    }

    private static String token() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}
