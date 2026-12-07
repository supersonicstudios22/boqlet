package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.ObjectMapper;

/** Review D-48: deleting one's own account (refusals, what is removed) and the rewrite of stored names. */
class AccountDeletionTest {
    private final ObjectMapper json = Lenient.mapper();
    private final UUID user = UUID.randomUUID();
    private final List<String> updates = new ArrayList<>();

    /** A JdbcTemplate whose selects answer `rows(sql)` (each row a column → value map) and whose updates are recorded. */
    private JdbcTemplate database(Function<String, List<Map<String, Object>>> rows, boolean otherAdmins) {
        return mock(JdbcTemplate.class, invocation -> {
            String method = invocation.getMethod().getName();
            Object[] args = invocation.getArguments();
            if (method.equals("query") && args.length > 1 && args[1] instanceof RowMapper<?> mapper) {
                var out = new ArrayList<Object>();
                int index = 0;
                for (var row : rows.apply((String) args[0])) out.add(mapper.mapRow(resultSet(row), index++));
                return out;
            }
            if (method.equals("queryForObject")) return otherAdmins;
            if (method.equals("update")) {
                updates.add((String) args[0]);
                return 1;
            }
            return Mockito.RETURNS_DEFAULTS.answer(invocation);
        });
    }

    private static ResultSet resultSet(Map<String, Object> row) {
        var values = new ArrayList<>(row.values());
        return mock(ResultSet.class, invocation -> {
            if (invocation.getArguments().length == 0) return Mockito.RETURNS_DEFAULTS.answer(invocation);
            Object key = invocation.getArgument(0);
            return key instanceof Integer column ? values.get(column - 1) : row.get((String) key);
        });
    }

    private AccountDeletion deletion(JdbcTemplate database) {
        return new AccountDeletion(database, mock(AuditWriter.class), json);
    }

    private static Map<String, Object> account(String email, String role) {
        var row = new java.util.LinkedHashMap<String, Object>();
        row.put("email", email);
        row.put("platform_role", role);
        return row;
    }

    @Test
    void theAccountsEmailConfirmsInAnyCase() {
        var database = database(sql -> sql.contains("FROM users WHERE id = ?") ? List.of(account("ana@example.com", null)) : List.of(), true);
        assertThatThrownBy(() -> deletion(database).delete(user, null, "someone@example.com"))
                .isInstanceOfSatisfying(ApiException.class, failure -> {
                    assertThat(failure.status()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(failure.body().code()).isEqualTo("confirm_email_mismatch");
                });
        assertThat(updates).isEmpty();
        deletion(database).delete(user, null, " ANA@example.com ");
        assertThat(updates).isNotEmpty();
    }

    @Test
    void theOnlyOwnerOfAnOrganisationIsRefusedWithTheOrganisations() {
        UUID org = UUID.randomUUID();
        var database = database(sql -> {
            if (sql.contains("FROM users WHERE id = ?")) return List.of(account("ana@example.com", null));
            if (sql.contains("NOT EXISTS")) return List.of(Map.of("id", org, "name", "Studio", "slug", "studio"));
            return List.of();
        }, true);
        assertThatThrownBy(() -> deletion(database).delete(user, null, "ana@example.com"))
                .isInstanceOfSatisfying(ApiException.class, failure -> {
                    assertThat(failure.status()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(failure.body().code()).isEqualTo("last_owner");
                    assertThat(failure.body().details().toString()).contains("studio").contains(org.toString());
                });
        assertThat(updates).isEmpty();
    }

    @Test
    void thePlatformsOnlyAdminIsRefused() {
        var database = database(sql -> sql.contains("FROM users WHERE id = ?") ? List.of(account("ana@example.com", "admin")) : List.of(), false);
        assertThatThrownBy(() -> deletion(database).delete(user, null, "ana@example.com"))
                .isInstanceOfSatisfying(ApiException.class, failure -> assertThat(failure.body().code()).isEqualTo("last_platform_admin"));
    }

    @Test
    void deletingRemovesAccessAndAnonymisesTheRow() {
        var database = database(sql -> sql.contains("FROM users WHERE id = ?") ? List.of(account("ana@example.com", null)) : List.of(), true);
        deletion(database).delete(user, null, "ana@example.com");
        assertThat(updates).anyMatch(sql -> sql.contains("DELETE FROM sessions"))
                .anyMatch(sql -> sql.contains("UPDATE sessions SET status = 'ended'"))
                .anyMatch(sql -> sql.contains("DELETE FROM native_credentials"))
                .anyMatch(sql -> sql.contains("DELETE FROM native_setup_links"))
                .anyMatch(sql -> sql.contains("DELETE FROM memberships"))
                .anyMatch(sql -> sql.contains("DELETE FROM notifications"))
                .anyMatch(sql -> sql.contains("UPDATE email_outbox SET canceled_at"))
                .anyMatch(sql -> sql.contains("UPDATE users SET name = ?") && sql.contains("deleted_at = now()"));
        // The active session ends (queuing its revocation at the provider) before the history is removed.
        assertThat(updates.indexOf(updates.stream().filter(sql -> sql.contains("UPDATE sessions")).findFirst().orElseThrow()))
                .isLessThan(updates.indexOf(updates.stream().filter(sql -> sql.contains("DELETE FROM sessions")).findFirst().orElseThrow()));
    }

    @Test
    void thePlaceholderAddressIsUniqueAndCantReceiveMail() {
        assertThat(AccountDeletion.placeholderEmail(user)).isEqualTo("deleted-" + user + "@deleted.invalid");
    }

    @Test
    void storedPersonReferencesWithTheIdAreRenamedAndLoseTheirEmail() throws Exception {
        var frozen = json.readTree("""
                {"runId":"r","adjustments":{"overrides":[
                  {"lineKey":"a","createdBy":{"id":"%1$s","name":"Ana Petrović","email":"ana@example.com"}},
                  {"lineKey":"b","createdBy":{"id":"other","name":"Bo"}}],
                 "manualItems":[{"item":{"id":"%1$s"},"createdBy":{"id":"%1$s","name":"Ana Petrović"}}]}}
                """.formatted(user));
        assertThat(AccountDeletion.anonymise(frozen, user.toString())).isTrue();
        var overrides = frozen.path("adjustments").path("overrides");
        assertThat(Lenient.text(overrides.get(0).path("createdBy").path("name"))).isEqualTo("Deleted user");
        assertThat(overrides.get(0).path("createdBy").has("email")).isFalse();
        assertThat(Lenient.text(overrides.get(1).path("createdBy").path("name"))).isEqualTo("Bo");
        var manual = frozen.path("adjustments").path("manualItems").get(0);
        assertThat(Lenient.text(manual.path("createdBy").path("name"))).isEqualTo("Deleted user");
        // An object with the id but no name (an item's own id here) is not a person reference.
        assertThat(manual.path("item").has("name")).isFalse();
        assertThat(frozen.toString()).doesNotContain("Ana");
        assertThat(AccountDeletion.anonymise(frozen, user.toString())).isFalse();
    }

    @Test
    void aSetupStartedByThePersonNamesThemDeleted() throws Exception {
        var setup = json.readTree("""
                {"status":"in_progress","startedBy":{"id":"%s","name":"Ana","email":"ana@example.com"}}""".formatted(user));
        assertThat(AccountDeletion.anonymise(setup, user.toString())).isTrue();
        assertThat(Lenient.text(setup.path("startedBy").path("name"))).isEqualTo(AccountDeletion.DELETED_NAME);
        assertThat(setup.path("startedBy").has("email")).isFalse();
    }
}
