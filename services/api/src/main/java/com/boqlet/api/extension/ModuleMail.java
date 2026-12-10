package com.boqlet.api.extension;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * A module's own email to any address (`notifications.kinds`): an invitation to an account kind, or a notice to someone
 * who isn't an org member. Queued in the core's outbox in the caller's transaction; the core's sender renders it when it
 * is due with the module's template for `kind` (`CoreModule.notificationTemplates`), in the recipient's language when
 * they have an account, and sends nothing when the template answers null (e.g. the invitation was revoked meanwhile).
 * Keep tokens out of `params`: derive them again in the template, as the core's invitations do.
 */
@Component
public class ModuleMail {
    private final JdbcTemplate database;
    private final StoredJson json;

    ModuleMail(JdbcTemplate database, StoredJson json) {
        this.database = database;
        this.json = json;
    }

    public void send(UUID org, String kind, String recipient, Map<String, ?> params) {
        database.update("""
                INSERT INTO email_outbox (id, org_id, kind, entity_id, recipient, payload)
                VALUES (?, ?, 'module', ?, ?, CAST(? AS jsonb))
                """, Ids.newId(), org, Ids.newId(), recipient, json.object(Map.of("kind", kind, "params", params)).toString());
    }
}
