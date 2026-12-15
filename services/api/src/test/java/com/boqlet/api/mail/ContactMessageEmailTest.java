package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.sql.ResultSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

/** The operator's copy of a contact form message: who, about what, the message, where they came from; Reply-To the sender. No database. */
class ContactMessageEmailTest {
    @SuppressWarnings("unchecked")
    private static JdbcTemplate row(Map<String, String> values) throws Exception {
        var result = mock(ResultSet.class);
        when(result.getString(anyString())).thenAnswer(call -> values.get(call.<String>getArgument(0)));
        var database = mock(JdbcTemplate.class);
        when(database.query(anyString(), any(RowMapper.class), any(Object[].class)))
                .thenAnswer(call -> List.of(call.<RowMapper<Object>>getArgument(1).mapRow(result, 0)));
        return database;
    }

    @Test
    void theOperatorCanAnswerByReplying() throws Exception {
        var values = new java.util.HashMap<String, String>(Map.of("name", "Ana Example", "email", "ana@example.com", "company", "Example Engineering",
                "topic", "demo", "message", "We would like a demo.", "page", "/en/contact", "locale", "en", "source", "newsletter",
                "campaign", "winter"));
        var text = ContactMessageEmail.text(row(values), "https://booqlet.test", UUID.randomUUID());
        assertThat(text.subject()).isEqualTo("Contact (demo): Ana Example | boqlet");
        assertThat(text.replyTo()).isEqualTo("ana@example.com");
        assertThat(text.body()).startsWith("Ana Example (ana@example.com), Example Engineering wrote about demo:\n\nWe would like a demo.")
                .contains("Page: https://booqlet.test/en/contact").contains("Came from: newsletter / winter")
                .contains("https://booqlet.test/admin/support");
    }

    @Test
    void optionalPartsAreLeftOut() throws Exception {
        var values = new java.util.HashMap<String, String>(Map.of("name", "Ben", "email", "ben@example.com", "topic", "other", "message", "Hi"));
        var text = ContactMessageEmail.text(row(values), "https://booqlet.test", UUID.randomUUID());
        assertThat(text.body()).startsWith("Ben (ben@example.com) wrote about other:\n\nHi").doesNotContain("Page:").doesNotContain("Came from:")
                .doesNotContain("Language:");
    }
}
