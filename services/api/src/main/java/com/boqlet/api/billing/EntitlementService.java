package com.boqlet.api.billing;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.Csv;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.Entitlements;
import com.boqlet.contract.model.EntitlementsResponse;
import com.boqlet.contract.model.EntitlementsResponseUsage;
import com.boqlet.contract.model.Plan;
import com.boqlet.contract.model.BillingInterval;
import com.boqlet.contract.model.PlanKind;
import com.boqlet.contract.model.PlanPrice;
import com.boqlet.contract.model.Subscription;
import com.boqlet.contract.model.UsageResponse;
import com.boqlet.contract.model.UsageResponseByMemberInner;
import com.boqlet.contract.model.UsageResponseByProjectInner;
import com.boqlet.contract.model.UsageResponseHistoryInner;
import tools.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class EntitlementService {
    private final JdbcTemplate database;
    private final StoredJson json;
    private final PaymentProviders providers;
    private final PlanRequests requests;

    EntitlementService(JdbcTemplate database, StoredJson json, PaymentProviders providers, PlanRequests requests) {
        this.database = database;
        this.json = json;
        this.providers = providers;
        this.requests = requests;
    }

    private static final String PLAN_ROWS = """
            SELECT p.id, p.name, p.description, p.entitlements::text, p.price_amount, p.price_period, p.default_plan, s.currency,
                   p.annual_price_amount, p.recommended, p.kind, p.pass_days
            FROM plans p CROSS JOIN platform_settings s
            """;

    /** The plans customers see (P57): public ones, in the platform admin's order, with the price in the platform currency. */
    public List<Plan> plans() {
        return database.query(PLAN_ROWS + "WHERE p.public ORDER BY p.position, p.created_at, p.id", this::plan);
    }

    /**
     * The plans an org's billing page lists: the public ones and, when it isn't public, the org's own plan (gap G-048: a
     * custom deal the platform admin assigned), in the admin's order. Only listed: choosing a plan still checks
     * {@link #plans()}, so a hidden plan stays the platform admin's to assign.
     */
    private List<Plan> plansFor(UUID org) {
        return database.query(PLAN_ROWS + """
                WHERE p.public OR p.id = (SELECT plan_id FROM subscriptions WHERE org_id = ?)
                ORDER BY p.position, p.created_at, p.id
                """, this::plan, org);
    }

    private Plan plan(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        var plan = new Plan(row.getString("id"), row.getString("name"),
                json.read(row.getString("entitlements"), Entitlements.class)).description(row.getString("description"));
        if (row.getBoolean("default_plan")) plan.setDefault(true);      // review C-43
        BigDecimal amount = row.getBigDecimal("price_amount");
        if (amount != null) plan.price(new PlanPrice(amount, row.getString("currency"),
                PricePeriods.shown(row.getString("price_period"), row.getString("kind"))));
        BigDecimal annual = row.getBigDecimal("annual_price_amount");
        if (annual != null) plan.annualPrice(new PlanPrice(annual, row.getString("currency"), PlanPrice.PeriodEnum.YEAR));
        if (row.getBoolean("recommended")) plan.setRecommended(true);
        plan.kind(PlanKind.fromValue(row.getString("kind")));
        if (row.getObject("pass_days") != null) plan.passDays(row.getInt("pass_days"));
        return plan;
    }

    /** The plan a new org starts on. */
    public String defaultPlan() {
        return database.queryForObject("SELECT id FROM plans WHERE default_plan", String.class);
    }

    /**
     * `402 limit_reached` (`ownedOrgsPerUser`, P57) when the person already owns as many orgs on the
     * plan as it allows. In the caller's transaction, serialised per person, so two creates at once
     * can't both pass.
     */
    public void checkOwnedOrgs(UUID actor, String plan) {
        JsonNode maximum = json.read(database.queryForObject("SELECT entitlements::text FROM plans WHERE id = ?", String.class, plan),
                JsonNode.class).path("ownedOrgsPerUser");
        if (!maximum.isNumber()) return;
        database.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))::text", String.class, "owned-orgs:" + actor);
        long owned = database.queryForObject("""
                SELECT count(*) FROM memberships m JOIN orgs o ON o.id = m.org_id JOIN subscriptions s ON s.org_id = o.id
                WHERE m.user_id = ? AND m.role = 'owner' AND o.status <> 'deleting' AND coalesce(s.fallback_plan_id, s.plan_id) = ?
                """, Long.class, actor, plan);
        if (BigDecimal.valueOf(owned).compareTo(Lenient.decimalValue(maximum)) >= 0) {
            throw new LimitReached(null, actor, "ownedOrgsPerUser", BigDecimal.valueOf(owned), Lenient.decimalValue(maximum));
        }
    }

    public Subscription subscription(UUID org) {
        var subscription = database.queryForObject("SELECT * FROM subscriptions WHERE org_id = ?", (row, index) ->
                new Subscription(row.getString("plan_id"), Subscription.StatusEnum.fromValue(row.getString("status")),
                        row.getString("provider")).trialEndsAt(row.getObject("trial_ends_at", OffsetDateTime.class))
                        .currentPeriodEnd(row.getObject("current_period_end", OffsetDateTime.class))
                        .endsAt(row.getObject("ends_at", OffsetDateTime.class)).fallbackPlanId(row.getString("fallback_plan_id"))
                        .planVersion(row.getInt("plan_version")).nextPlanVersion((Integer) row.getObject("next_plan_version"))
                        .checkout(providers.current().hasCheckout()), org);
        subscription.portal(providers.current().hasPortal(org));
        // The billing period of the provider's subscription the org pays with (`billing_accounts`, V65).
        database.query("""
                SELECT a.interval FROM billing_accounts a JOIN subscriptions s ON s.org_id = a.org_id AND s.provider = a.provider
                WHERE a.org_id = ? AND a.interval IS NOT NULL AND a.status IN ('active', 'past_due', 'trialing')
                """, row -> { subscription.interval(BillingInterval.fromValue(row.getString(1))); }, org);
        // Read after the row, not inside its mapper: a query there holds a second connection (QA BUG-004).
        subscription.request(requests.open(org)).closedRequest(requests.closed(org)).plans(plansFor(org));
        // Review D-18: the org's own plan shows the terms of the version it is on, which may be an earlier one.
        database.query("""
                SELECT v.entitlements::text, v.price_amount, v.price_period, c.currency, v.annual_price_amount, p.kind FROM subscriptions s
                JOIN plan_versions v ON v.plan_id = s.plan_id AND v.version = s.plan_version
                JOIN plans p ON p.id = s.plan_id AND p.version <> s.plan_version CROSS JOIN platform_settings c WHERE s.org_id = ?
                """, row -> {
                    var terms = json.read(row.getString(1), Entitlements.class);
                    BigDecimal amount = row.getBigDecimal(2);
                    var price = amount == null ? null : new PlanPrice(amount, row.getString(4), PricePeriods.shown(row.getString(3), row.getString(6)));
                    BigDecimal annual = row.getBigDecimal(5);
                    var annualPrice = annual == null ? null : new PlanPrice(annual, row.getString(4), PlanPrice.PeriodEnum.YEAR);
                    subscription.getPlans().stream().filter(plan -> plan.getId().equals(subscription.getPlanId()))
                            .forEach(plan -> plan.entitlements(terms).price(price).annualPrice(annualPrice));
                }, org);
        return subscription;
    }

    public EntitlementsResponse snapshot(UUID org) {
        var plan = effective(org);
        var usage = new EntitlementsResponseUsage().seats(Math.toIntExact(seats(org)))
                .activeProjects(Math.toIntExact(activeProjects(org))).lockedProjects(Math.toIntExact(lockedProjects(org)))
                .processingMinutesThisMonth(minutes(processingMillis(org, YearMonth.now(ZoneOffset.UTC))));
        return new EntitlementsResponse(plan.id(), json.read(plan.limits(), Entitlements.class), usage);
    }

    public void checkCapacity(UUID org, UUID actor, String key, long used) {
        check(org, actor, key, BigDecimal.valueOf(used), true);
    }

    public void checkSize(UUID org, UUID actor, String key, BigDecimal size) {
        check(org, actor, key, size, false);
    }

    public void checkConsumption(UUID org, UUID actor, String key, BigDecimal units, int unitsPerLimit) {
        JsonNode maximum = json.read(effective(org).limits(), JsonNode.class).path(key);
        if (maximum.isNumber() && units.compareTo(Lenient.decimalValue(maximum).multiply(BigDecimal.valueOf(unitsPerLimit))) >= 0) {
            throw new LimitReached(org, actor, key,
                    units.divide(BigDecimal.valueOf(unitsPerLimit), 2, RoundingMode.HALF_UP), Lenient.decimalValue(maximum));
        }
    }

    public void requireFeature(UUID org, UUID actor, String key) {
        requireFeature(org, actor, key, effective(org).limits());
    }

    public boolean enabled(UUID org, String key) {
        return Lenient.asBoolean(json.read(effective(org).limits(), JsonNode.class).path(key), false);
    }

    public void requirePlanFeature(String plan, String key) {
        requireFeature(null, null, key, database.queryForObject(
                "SELECT entitlements::text FROM plans WHERE id = ?", String.class, plan));
    }

    private void requireFeature(UUID org, UUID actor, String key, String limits) {
        if (!Lenient.asBoolean(json.read(limits, JsonNode.class).path(key), false)) {
            throw new LimitReached(org, actor, key, BigDecimal.ZERO, BigDecimal.ZERO);
        }
    }

    private void check(UUID org, UUID actor, String key, BigDecimal current, boolean fullAtMaximum) {
        JsonNode maximum = json.read(effective(org).limits(), JsonNode.class).path(key);
        if (maximum.isNumber()) {
            int comparison = current.compareTo(Lenient.decimalValue(maximum));
            if (comparison > 0 || (fullAtMaximum && comparison == 0)) {
                throw new LimitReached(org, actor, key, current, Lenient.decimalValue(maximum));
            }
        }
    }

    /**
     * The org's seats in use (review D-20): every membership and pending invitation, or, when the plan lets viewers
     * or approvers use no seat, only the people who need one (`org_seats`, V37, shared with the admin console).
     */
    public long seats(UUID org) {
        return database.queryForObject("SELECT org_seats(?)", Long.class, org);
    }

    /**
     * Whether the plan lets some project roles use no seat (`viewerSeatsFree`, `approverSeatsFree`, review D-20):
     * then an org `member` needs a seat only once they hold a project role that isn't free, so inviting one needs none.
     */
    public boolean freeSeatRoles(UUID org) {
        JsonNode limits = json.read(effective(org).limits(), JsonNode.class);
        return Lenient.asBoolean(limits.path("viewerSeatsFree"), false) || Lenient.asBoolean(limits.path("approverSeatsFree"), false);
    }

    /**
     * After a grant in the caller's transaction (an org role, a project role): `402 limit_reached` (`seats`) when it
     * took the org past its seats (review D-20). `before` is `seats(org)` before the grant; a change that adds no
     * seat passes even in an org already over its seats, e.g. after a downgrade.
     */
    public void checkSeatsAdded(UUID org, UUID actor, long before) {
        long after = seats(org);
        if (after <= before) return;
        JsonNode maximum = json.read(effective(org).limits(), JsonNode.class).path("seats");
        if (maximum.isNumber() && BigDecimal.valueOf(after).compareTo(Lenient.decimalValue(maximum)) > 0) {
            throw new LimitReached(org, actor, "seats", BigDecimal.valueOf(before), Lenient.decimalValue(maximum));
        }
    }

    public long activeProjects(UUID org) {
        return database.queryForObject("SELECT count(*) FROM projects WHERE org_id = ? AND status = 'active' AND NOT sample",
                Long.class, org);
    }

    /** Projects the plan made read-only after a downgrade (review D-17, `ProjectPlanLocks`). */
    public long lockedProjects(UUID org) {
        return database.queryForObject(
                "SELECT count(*) FROM projects WHERE org_id = ? AND status = 'archived' AND plan_locked_at IS NOT NULL", Long.class, org);
    }

    /** The org's maximum for a numeric limit, overrides included; null when the plan sets none (unlimited). */
    public BigDecimal maximum(UUID org, String key) {
        JsonNode maximum = json.read(effective(org).limits(), JsonNode.class).path(key);
        return maximum.isNumber() ? Lenient.decimalValue(maximum) : null;
    }

    public void recordUsage(UUID org, UUID project, UUID job, String kind, OffsetDateTime startedAt,
                            long durationMillis, Long modelBytes, Long elements, String outcome) {
        database.update("""
                INSERT INTO usage_events (id, org_id, project_id, job_id, kind, started_at, duration_ms, model_bytes,
                                          element_count, outcome)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (job_id) DO NOTHING
                """, Ids.newId(), org, project, job, kind, startedAt, durationMillis, modelBytes, elements, outcome);
    }

    public UsageResponse usage(UUID org, String month) {
        YearMonth period = period(month);
        OffsetDateTime start = start(period);
        OffsetDateTime end = start(period.plusMonths(1));
        var byProject = database.query("""
                SELECT p.id, p.name, sum(u.duration_ms) AS millis FROM usage_events u
                JOIN projects p ON p.org_id = u.org_id AND p.id = u.project_id
                WHERE u.org_id = ? AND u.at >= ? AND u.at < ?
                GROUP BY p.id, p.name ORDER BY millis DESC, p.id
                """, (row, index) -> new UsageResponseByProjectInner().projectId(row.getObject("id", UUID.class))
                        .projectName(row.getString("name")).minutes(minutes(row.getBigDecimal("millis"))), org, start, end);
        var kinds = database.query("""
                SELECT kind, sum(duration_ms) AS millis FROM usage_events
                WHERE org_id = ? AND at >= ? AND at < ? GROUP BY kind ORDER BY kind
                """, (row, index) -> Map.entry(row.getString("kind"), row.getBigDecimal("millis")), org, start, end);
        var byKind = new LinkedHashMap<String, BigDecimal>();
        kinds.forEach(entry -> byKind.put(entry.getKey(), minutes(entry.getValue())));
        BigDecimal total = kinds.stream().map(Map.Entry::getValue).reduce(BigDecimal.ZERO, BigDecimal::add);
        return new UsageResponse(period.toString(), minutes(total), byProject, byKind)
                .history(history(org, period)).byMember(byMember(org, start, end));
    }

    /** Review D-22: the month's usage per member as CSV, the same rows as `byMember`. */
    public Csv usageCsv(UUID org, String month) {
        YearMonth period = period(month);
        var out = new Csv().row("month", "member", "email", "current_member", "processing_minutes", "runs", "edits", "saved_versions");
        for (var row : byMember(org, start(period), start(period.plusMonths(1)))) {
            out.row(period.toString(), row.getName(), row.getEmail(), row.getMember(), row.getMinutes(), row.getRuns(), row.getEdits(),
                    row.getSavedVersions());
        }
        return out;
    }

    /** Processing minutes of the 12 months ending with `last`, oldest first (review D-22). */
    private List<UsageResponseHistoryInner> history(UUID org, YearMonth last) {
        YearMonth first = last.minusMonths(11);
        var millis = new LinkedHashMap<String, BigDecimal>();
        database.query("""
                SELECT to_char(date_trunc('month', at AT TIME ZONE 'UTC'), 'YYYY-MM') AS month, sum(duration_ms) AS millis
                FROM usage_events WHERE org_id = ? AND at >= ? AND at < ? GROUP BY 1
                """, row -> { millis.put(row.getString("month"), row.getBigDecimal("millis")); }, org, start(first), start(last.plusMonths(1)));
        var months = new java.util.ArrayList<UsageResponseHistoryInner>();
        for (YearMonth month = first; !month.isAfter(last); month = month.plusMonths(1)) {
            months.add(new UsageResponseHistoryInner(month.toString(), minutes(millis.getOrDefault(month.toString(), BigDecimal.ZERO))));
        }
        return months;
    }

    /**
     * Per person in the month (review D-22, LEAD-017): every member, and anyone else who did something in the org then;
     * the processing time of the jobs they started, the runs they started, line edits and saved versions (audit).
     */
    private List<UsageResponseByMemberInner> byMember(UUID org, OffsetDateTime start, OffsetDateTime end) {
        return database.query("""
                WITH activity AS (
                    SELECT j.created_by AS user_id, u.duration_ms AS millis, 0 AS runs, 0 AS edits, 0 AS saved
                    FROM usage_events u JOIN jobs j ON j.id = u.job_id WHERE u.org_id = ? AND u.at >= ? AND u.at < ?
                    UNION ALL SELECT created_by, 0, 1, 0, 0 FROM runs WHERE org_id = ? AND created_at >= ? AND created_at < ?
                    UNION ALL SELECT actor_id, 0, 0, CASE WHEN action = 'version.saved' THEN 0 ELSE 1 END,
                                     CASE WHEN action = 'version.saved' THEN 1 ELSE 0 END
                    FROM audit_events WHERE org_id = ? AND created_at >= ? AND created_at < ? AND actor_kind = 'user'
                        AND action IN ('line.edited', 'line.restored', 'manual_line.added', 'manual_line.updated',
                                       'manual_line.removed', 'version.saved')
                    UNION ALL SELECT user_id, 0, 0, 0, 0 FROM memberships WHERE org_id = ?
                )
                SELECT p.id, p.name, p.email, EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = ? AND m.user_id = p.id) AS member,
                       sum(a.millis) AS millis, sum(a.runs) AS runs, sum(a.edits) AS edits, sum(a.saved) AS saved
                FROM activity a JOIN users p ON p.id = a.user_id
                GROUP BY p.id, p.name, p.email ORDER BY millis DESC, runs DESC, edits DESC, p.name, p.id
                """, (row, index) -> new UsageResponseByMemberInner(row.getObject("id", UUID.class), row.getString("name"),
                        minutes(row.getBigDecimal("millis")), row.getInt("runs"), row.getInt("edits"), row.getInt("saved"))
                        .email(row.getString("email")).member(row.getBoolean("member")),
                org, start, end, org, start, end, org, start, end, org, org);
    }

    public BigDecimal processingMillis(UUID org, YearMonth month) {
        return database.queryForObject("""
                SELECT coalesce(sum(duration_ms), 0) FROM usage_events WHERE org_id = ? AND at >= ? AND at < ?
                """, BigDecimal.class, org, start(month), start(month.plusMonths(1)));
    }

    /** The org's limits: the terms of the plan version its subscription is on (review D-18), with its overrides. */
    private Effective effective(UUID org) {
        return database.queryForObject("""
                SELECT s.plan_id AS id, (v.entitlements || s.overrides)::text AS limits FROM subscriptions s
                JOIN plan_versions v ON v.plan_id = s.plan_id AND v.version = s.plan_version WHERE s.org_id = ?
                """, (row, index) -> new Effective(row.getString("id"), row.getString("limits")), org);
    }

    private static YearMonth period(String value) {
        try {
            if (value == null) return YearMonth.now(ZoneOffset.UTC);
            if (value.matches("[0-9]{4}-[0-9]{2}")) return YearMonth.parse(value);
        } catch (DateTimeParseException ignored) {
            // Keep the contract's parameter error below.
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_parameter", "Month must be YYYY-MM.", Map.of("month", value));
    }

    private static OffsetDateTime start(YearMonth month) {
        return month.atDay(1).atStartOfDay().atOffset(ZoneOffset.UTC);
    }

    private static BigDecimal minutes(BigDecimal milliseconds) {
        return milliseconds.divide(BigDecimal.valueOf(60_000), 2, RoundingMode.HALF_UP);
    }

    private record Effective(String id, String limits) {}
}
