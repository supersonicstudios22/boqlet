package com.boqlet.api.billing;

import com.boqlet.api.db.Ids;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Plans chosen on the billing page that no hosted checkout took (review D-15): recorded for the
 * platform admin, who sets the plan (manual billing, D7).
 */
@Service
public class PlanRequests {
    private final JdbcTemplate database;

    PlanRequests(JdbcTemplate database) {
        this.database = database;
    }

    /** Records the request and answers when it was made. */
    @Transactional
    OffsetDateTime record(UUID org, String plan, UUID user, String provider) {
        UUID id = Ids.newId();
        return database.queryForObject("""
                INSERT INTO plan_requests (id, org_id, plan_id, user_id, provider) VALUES (?, ?, ?, ?, ?) RETURNING created_at
                """, OffsetDateTime.class, id, org, plan, user, provider);
    }
}
