package com.boqlet.api.billing;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** The platform's settings (P57, F19 §9): one row the platform admin edits in the console. */
@Service
public class PlatformConfig {
    private static final String COLUMNS = "currency, public_sign_up, session_idle_minutes, support_email, bsdd_lookup_allowed, name_suggestions_allowed";
    private final JdbcTemplate database;

    PlatformConfig(JdbcTemplate database) {
        this.database = database;
    }

    /**
     * `sessionIdleMinutes`: how long a session may stay idle (review D-13; an org may shorten it, `session_idle()`);
     * `supportEmail`: the support address on every page, or null (review D-11);
     * `bsddLookupAllowed`, `nameSuggestionsAllowed`: orgs may switch those name sources on (review E-29, D210).
     */
    public record Values(String currency, boolean publicSignUp, int sessionIdleMinutes, String supportEmail,
                         boolean bsddLookupAllowed, boolean nameSuggestionsAllowed) {}

    public Values read() {
        return database.queryForObject("SELECT " + COLUMNS + " FROM platform_settings", PlatformConfig::map);
    }

    /** Reads the settings for an update in the caller's transaction: changes to them are serialised. */
    public Values lock() {
        return database.queryForObject("SELECT " + COLUMNS + " FROM platform_settings FOR UPDATE", PlatformConfig::map);
    }

    public void write(Values values) {
        database.update("""
                UPDATE platform_settings SET currency = ?, public_sign_up = ?, session_idle_minutes = ?, support_email = ?,
                    bsdd_lookup_allowed = ?, name_suggestions_allowed = ?, updated_at = now()
                """, values.currency(), values.publicSignUp(), values.sessionIdleMinutes(), values.supportEmail(),
                values.bsddLookupAllowed(), values.nameSuggestionsAllowed());
    }

    public boolean publicSignUp() { return read().publicSignUp(); }

    private static Values map(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Values(row.getString(1), row.getBoolean(2), row.getInt(3), row.getString(4), row.getBoolean(5), row.getBoolean(6));
    }
}
