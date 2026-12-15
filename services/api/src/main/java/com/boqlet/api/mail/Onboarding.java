package com.boqlet.api.mail;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Getting-started emails (F13 "Onboarding emails"): a short series from a person at boqlet to whoever created an org by
 * themselves, on days 0, 1, 3, 5, 8, 12 and 16 after it was created, in their UI language, each with one link into the
 * app and a one-click opt-out. Off unless `BOQLET_ONBOARDING_EMAILS=true`; an org is enrolled when it is created while
 * it is on (`enrol`), so turning it on never mails older orgs. The job (`BOQLET_ONBOARDING_POLL_MS`) queues at most one
 * email per org a pass, through the email outbox, which renders it when it sends (`EmailDelivery`, `OnboardingMail`)
 * and checks again that it is still wanted.
 *
 * <p>Several API instances: each org is handled in its own transaction with its enrolment row locked (`SKIP LOCKED`),
 * and the sent log's primary key (org, step) makes a second attempt a no-op, so a step is queued once.
 */
@Service
public class Onboarding {
    private static final Logger LOG = LoggerFactory.getLogger(Onboarding.class);
    /** The steps, as days after the org was created. */
    static final List<Integer> DAYS = List.of(0, 1, 3, 5, 8, 12, 16);
    static final int LAST = 16;
    /** At most one email in this many hours, so never two on one day, even when a step was late. */
    static final long GAP_HOURS = 20;
    /** The system user sample projects' content is credited to (V28): its runs are not the person's. */
    private static final String SAMPLE_ACTOR = "00000000-0000-4000-8000-00000000b001";

    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final StoredJson json;
    private final boolean enabled;
    private final String senderName;
    private final String replyTo;

    Onboarding(JdbcTemplate database, TransactionTemplate transactions, StoredJson json,
               @Value("${BOQLET_ONBOARDING_EMAILS:false}") boolean enabled,
               @Value("${BOQLET_ONBOARDING_SENDER_NAME:}") String senderName,
               @Value("${BOQLET_ONBOARDING_REPLY_TO:}") String replyTo) {
        this.database = database;
        this.transactions = transactions;
        this.json = json;
        this.enabled = enabled;
        this.senderName = senderName.strip();
        this.replyTo = replyTo.strip();
    }

    public boolean enabled() { return enabled; }

    /** The From display name and the signature; blank: the address alone, signed by "the boqlet team". */
    String senderName() { return senderName; }

    /** Where replies go: `BOQLET_ONBOARDING_REPLY_TO`, else the platform's support address, else nowhere special. */
    String replyTo() {
        if (!replyTo.isEmpty()) return replyTo;
        return database.queryForList("SELECT support_email FROM platform_settings WHERE support_email IS NOT NULL LIMIT 1", String.class)
                .stream().findFirst().orElse(null);
    }

    /**
     * A new org (`Orgs.create`, the person's own sign-up path; in its transaction): enrolled for the series when the
     * emails are on and its creator is not a platform admin (an org the operator makes for someone is not theirs).
     */
    public void enrol(UUID org, UUID creator) {
        if (!enabled) return;
        database.update("""
                INSERT INTO onboarding_orgs (org_id, user_id)
                SELECT ?, u.id FROM users u WHERE u.id = ? AND u.platform_role IS NULL AND u.deleted_at IS NULL
                ON CONFLICT DO NOTHING
                """, org, creator);
    }

    @Scheduled(fixedDelayString = "${BOQLET_ONBOARDING_POLL_MS:600000}", initialDelay = 60000)
    void poll() {
        if (!enabled) return;
        try {
            run();
        } catch (RuntimeException failure) {
            LOG.warn("Onboarding emails failed ({})", failure.getClass().getSimpleName(), failure);
        }
    }

    /** One pass: every org still in the series, each in its own transaction. Idempotent. */
    public void run() {
        for (UUID org : database.queryForList("""
                SELECT org_id FROM onboarding_orgs WHERE finished_at IS NULL ORDER BY started_at, org_id LIMIT 2000
                """, UUID.class)) {
            transactions.executeWithoutResult(status -> step(org));
        }
    }

    private void step(UUID org) {
        var rows = database.query("""
                SELECT o.user_id, u.email,
                    floor(extract(epoch FROM now() - o.started_at) / 3600)::bigint AS hours,
                    (SELECT max(e.step) FROM onboarding_emails e WHERE e.org_id = o.org_id) AS last_step,
                    (SELECT floor(extract(epoch FROM now() - max(e.sent_at)) / 3600)::bigint
                       FROM onboarding_emails e WHERE e.org_id = o.org_id) AS since_last,
                    g.status = 'active' AS active,
                    NOT coalesce((u.notification_preferences->>'onboarding')::boolean, true) AS opted_out,
                    (u.deleted_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM memberships m
                        WHERE m.org_id = o.org_id AND m.user_id = o.user_id AND m.role = 'owner')) AS gone,
                    EXISTS (SELECT 1 FROM runs r WHERE r.org_id = o.org_id AND r.status IN ('complete', 'needs_input')
                        AND r.created_by <> CAST(? AS uuid)) AS ran,
                    coalesce((SELECT s.status = 'trialing' FROM subscriptions s WHERE s.org_id = o.org_id), false) AS trial
                FROM onboarding_orgs o JOIN orgs g ON g.id = o.org_id JOIN users u ON u.id = o.user_id
                WHERE o.org_id = ? AND o.finished_at IS NULL
                FOR UPDATE OF o SKIP LOCKED
                """, (row, index) -> new Object[] {row.getObject("user_id", UUID.class), row.getString("email"), new Facts(
                    row.getLong("hours"), (Integer) row.getObject("last_step", Integer.class),
                    row.getObject("since_last") == null ? null : row.getLong("since_last"),
                    row.getBoolean("active"), row.getBoolean("opted_out"), row.getBoolean("gone"),
                    row.getBoolean("ran"), row.getBoolean("trial"))}, SAMPLE_ACTOR, org);
        if (rows.isEmpty()) return;     // finished, or another instance has it now
        UUID user = (UUID) rows.getFirst()[0];
        String email = (String) rows.getFirst()[1];
        var decision = decide((Facts) rows.getFirst()[2]);
        if (decision instanceof Decision.Stop) {
            database.update("UPDATE onboarding_orgs SET finished_at = now() WHERE org_id = ?", org);
        } else if (decision instanceof Decision.Send send) {
            int queued = database.update("""
                    INSERT INTO onboarding_emails (org_id, step, user_id, variant) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                    """, org, send.day(), user, send.variant());
            if (queued == 1) {
                var payload = new LinkedHashMap<String, Object>();
                payload.put("step", send.day());
                if (send.variant() != null) payload.put("variant", send.variant());
                payload.put("userId", user.toString());
                database.update("""
                        INSERT INTO email_outbox (id, org_id, kind, entity_id, recipient, payload)
                        VALUES (?, ?, 'onboarding', ?, ?, CAST(? AS jsonb))
                        """, Ids.newId(), org, org, email, json.object(payload).toString());
            }
            if (send.day() == LAST) database.update("UPDATE onboarding_orgs SET finished_at = now() WHERE org_id = ?", org);
        }
    }

    /**
     * What is due for one org now. The step is the latest whose day has come; earlier ones it skipped (the job was
     * down, or the gap held them) are not sent late. A step more than a day past its day waits for the next one.
     * Day 3 has a variant for an org that has not generated a BoQ yet (`stuck`); day 16, a setup call, is only for
     * an org still on its trial. Stops for good once the person opted out, the org is not active (suspended, being
     * deleted), or the person is no longer its owner.
     */
    static Decision decide(Facts facts) {
        if (!facts.active() || facts.optedOut() || facts.gone()) return new Decision.Stop();
        long day = facts.hoursSinceStart() / 24;
        int due = DAYS.stream().filter(step -> step <= day).reduce((first, second) -> second).orElse(0);
        if (facts.lastStep() != null && due <= facts.lastStep()) {
            return facts.lastStep() == LAST ? new Decision.Stop() : new Decision.Wait();
        }
        if (day - due > 1) return due == LAST ? new Decision.Stop() : new Decision.Wait();
        if (facts.hoursSinceLastSent() != null && facts.hoursSinceLastSent() < GAP_HOURS) return new Decision.Wait();
        if (due == LAST && !facts.trial()) return new Decision.Stop();
        return new Decision.Send(due, due == 3 && !facts.ranBoq() ? "stuck" : null);
    }

    /**
     * An org's state for `decide`: whole hours since it was created; the last step queued and whole hours since
     * (null before the first); whether the org is active, the person opted out or is gone (deleted, or no longer
     * an owner); whether it has generated a BoQ; whether it is on a trial.
     */
    record Facts(long hoursSinceStart, Integer lastStep, Long hoursSinceLastSent, boolean active, boolean optedOut,
                 boolean gone, boolean ranBoq, boolean trial) {}

    sealed interface Decision {
        record Send(int day, String variant) implements Decision {}
        record Wait() implements Decision {}
        record Stop() implements Decision {}
    }
}
