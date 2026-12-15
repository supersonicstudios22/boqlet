package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.support.ContactMessages;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.ObjectMapper;

/**
 * The public contact form against the database (V66): a person's message is kept with how it was checked and where it
 * came from, and queued to the operator (`BOQLET_CONTACT_TO` over the support address); a bot's is answered the same
 * and dropped; five an hour per source address; deleted after 12 months. Sign-up attribution: the sign-up page's utm_*
 * and ref go with the emailed link and land on the account its password makes; a reset link carries none.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=https://booqlet.test",
        "boqlet.auth.invitation-secret=contact-form-test-signing-secret-2026", "BOQLET_CONTACT_TO=operator@example.test"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ContactAndAttributionTest {
    private static final String ORIGIN = "https://booqlet.test";
    private static final String SECRET = "contact-form-test-signing-secret-2026";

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
    @Autowired ContactMessages contactMessages;
    @Autowired com.boqlet.api.identity.LinkTokens links;

    @Test
    void aContactMessageIsKeptQueuedToTheOperatorThrottledAndForgotten() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        db.update("UPDATE platform_settings SET support_email = 'support@example.test'");
        http.perform(get("/api/v1/contact")).andExpect(status().isOk()).andExpect(jsonPath("$.formToken").isString());

        // Not from the app's origin: refused before anything else.
        http.perform(contact(message("ana@example.test"), 5000, "https://elsewhere.test")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("invalid_origin"));

        // A person's message: kept, with where it came from, and queued to BOOQLET_CONTACT_TO only.
        var body = message("ana@example.test");
        body.put("attribution", Map.of("utmSource", "newsletter", "utmCampaign", "winter"));
        http.perform(contact(body, 5000, ORIGIN)).andExpect(status().isAccepted());
        var stored = db.queryForMap("SELECT id, topic, human_check, attribution->>'utmSource' AS source, consented_at FROM contact_messages");
        assertThat(stored.get("topic")).isEqualTo("demo");
        assertThat(stored.get("human_check")).isEqualTo("off");
        assertThat(stored.get("source")).isEqualTo("newsletter");
        assertThat(stored.get("consented_at")).isNotNull();
        assertThat(db.queryForList("SELECT recipient FROM email_outbox WHERE kind = 'contact_message' AND entity_id = ?", String.class,
                stored.get("id"))).containsExactly("operator@example.test");
        var listed = contactMessages.list("open");
        assertThat(listed).singleElement().satisfies(m -> {
            assertThat(m.getEmail()).isEqualTo("ana@example.test");
            assertThat(m.getAttribution().getUtmCampaign()).isEqualTo("winter");
        });

        // A bot's message (the hidden field, or sent within 3 s of the form being issued) is answered the same and dropped.
        var bot = message("bot@example.test");
        bot.put("website", "https://spam.example.test");
        http.perform(contact(bot, 5000, ORIGIN)).andExpect(status().isAccepted());
        http.perform(contact(message("fast@example.test"), 500, ORIGIN)).andExpect(status().isAccepted());
        assertThat(db.queryForObject("SELECT count(*) FROM contact_messages", Long.class)).isOne();

        // Field errors name the field; consent is required.
        var noConsent = message("ben@example.test");
        noConsent.put("consent", false);
        http.perform(contact(noConsent, 5000, ORIGIN)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_body")).andExpect(jsonPath("$.details.field").value("consent"));

        // Five requests an hour per source address (every request counts, the refused ones too), then 429 with Retry-After.
        http.perform(contact(message("cleo@example.test"), 5000, ORIGIN)).andExpect(status().isAccepted());
        var throttled = http.perform(contact(message("dan@example.test"), 5000, ORIGIN)).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("rate_limited")).andReturn().getResponse();
        assertThat(throttled.getHeader("Retry-After")).isNotBlank();
        assertThat(db.queryForObject("SELECT count(*) FROM contact_messages", Long.class)).isEqualTo(2);

        // Handled, then forgotten after 12 months with any email not yet sent.
        UUID id = (UUID) stored.get("id");
        assertThat(contactMessages.handle(null, id, true).getHandledAt()).isNotNull();
        assertThat(contactMessages.list("open")).singleElement().satisfies(m -> assertThat(m.getEmail()).isEqualTo("cleo@example.test"));
        assertThat(contactMessages.list("handled")).singleElement().satisfies(m -> assertThat(m.getId()).isEqualTo(id));
        db.update("UPDATE contact_messages SET created_at = now() - interval '13 months'");
        org.springframework.test.util.ReflectionTestUtils.invokeMethod(contactMessages, "forgetOld");
        assertThat(db.queryForObject("SELECT count(*) FROM contact_messages", Long.class)).isZero();
        assertThat(db.queryForObject("""
                SELECT count(*) FROM email_outbox WHERE kind = 'contact_message' AND sent_at IS NULL AND canceled_at IS NULL
                """, Long.class)).isZero();
        db.update("UPDATE platform_settings SET support_email = NULL");
        db.update("DELETE FROM native_auth_limits");
    }

    @Test
    void theSignUpPagesAttributionLandsOnTheAccount() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        db.update("UPDATE platform_settings SET public_sign_up = true");
        String email = "attributed@example.test";
        var body = new LinkedHashMap<String, Object>();
        body.put("email", email);
        body.put("formToken", formToken("sign-up", 5000));
        body.put("attribution", Map.of("utmSource", "linkedin", "utmMedium", "social", "ref", "partner-7"));
        http.perform(post("/api/v1/auth/sign-up").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andExpect(status().isAccepted());
        assertThat(db.queryForObject("SELECT attribution->>'utmSource' FROM native_setup_links WHERE email = ?", String.class, email))
                .isEqualTo("linkedin");

        // An attribution value over 100 characters is refused.
        var tooLong = new LinkedHashMap<String, Object>(body);
        tooLong.put("email", "too-long@example.test");
        tooLong.put("formToken", formToken("sign-up", 5000));
        tooLong.put("attribution", Map.of("utmCampaign", "x".repeat(101)));
        http.perform(post("/api/v1/auth/sign-up").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(tooLong))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.field").value("attribution.utmCampaign"));

        List<Map<String, Object>> mails = db.queryForList("SELECT entity_id FROM email_outbox WHERE recipient = ? AND kind = 'account_link'", email);
        String token = links.token((UUID) mails.getFirst().get("entity_id"));
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", "a long attribution test password", "name", "Attributed",
                        "acceptTerms", true)))).andExpect(status().isNoContent());
        var attribution = db.queryForMap("""
                SELECT signup_attribution->>'utmSource' AS source, signup_attribution->>'utmMedium' AS medium,
                       signup_attribution->>'ref' AS ref FROM users WHERE email = ?
                """, email);
        assertThat(attribution).containsEntry("source", "linkedin").containsEntry("medium", "social").containsEntry("ref", "partner-7");

        // A sign-up without attribution keeps none.
        String plain = "plain-sign-up@example.test";
        body.put("email", plain);
        body.put("formToken", formToken("sign-up", 5000));
        body.remove("attribution");
        http.perform(post("/api/v1/auth/sign-up").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andExpect(status().isAccepted());
        assertThat(db.queryForObject("SELECT attribution IS NULL FROM native_setup_links WHERE email = ?", Boolean.class, plain)).isTrue();
        db.update("UPDATE platform_settings SET public_sign_up = false");
        db.update("DELETE FROM native_auth_limits");
    }

    private static Map<String, Object> message(String email) {
        var body = new LinkedHashMap<String, Object>();
        body.put("name", "Ana Example");
        body.put("email", email);
        body.put("company", "Example Engineering");
        body.put("topic", "demo");
        body.put("message", "We would like to see boqlet on one of our models.");
        body.put("locale", "en");
        body.put("consent", true);
        body.put("page", "/en/contact");
        return body;
    }

    private MockHttpServletRequestBuilder contact(Map<String, Object> body, long ageMillis, String origin) throws Exception {
        var withToken = new LinkedHashMap<>(body);
        withToken.put("formToken", formToken("contact", ageMillis));
        return post("/api/v1/contact").header("Origin", origin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(withToken));
    }

    /** The shape `FormTokens` issues: `{issuedAt}.{nonce}.{HMAC-SHA256(purpose + "-form:" + issuedAt.nonce)}`. */
    private static String formToken(String purpose, long ageMillis) throws Exception {
        String body = (System.currentTimeMillis() - ageMillis) + "." + UUID.randomUUID();
        var mac = javax.crypto.Mac.getInstance("HmacSHA256");
        mac.init(new javax.crypto.spec.SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return body + "." + java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString(mac.doFinal((purpose + "-form:" + body).getBytes(StandardCharsets.US_ASCII)));
    }
}
