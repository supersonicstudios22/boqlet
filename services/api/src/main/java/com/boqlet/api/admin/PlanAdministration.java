package com.boqlet.api.admin;

import com.boqlet.api.billing.EntitlementCatalogue;
import com.boqlet.api.billing.PlatformConfig;
import com.boqlet.api.billing.PricePeriods;
import com.boqlet.api.billing.SubscriptionTerms;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.CoreModule.EntitlementType;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.identity.LegalDocuments;
import com.boqlet.contract.model.*;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Plans and the platform settings, configured by the platform admin (P57, F19 §9). A plan is data:
 * name, description, price, order, whether customers see it, whether new orgs start on it, and its
 * entitlements (only the catalogue's keys). A change of its terms (entitlements, price) is a new version
 * (review D-18) that new orgs get and the orgs on the plan get now, at their renewal or never; nothing
 * is deleted, and use past a lowered limit is refused from then on.
 */
@Service
class PlanAdministration {
    private static final String SELECT = """
            SELECT p.id, p.name, p.description, p.public, p.default_plan, p.position, p.price_amount, p.price_period,
                   p.entitlements::text, p.created_at, p.updated_at, s.currency, p.trial_plan_id, p.trial_days, p.version,
                   p.annual_price_amount, p.recommended, p.kind, p.pass_days,
                   (SELECT count(*) FROM subscriptions x JOIN orgs o ON o.id = x.org_id
                    WHERE x.plan_id = p.id AND o.status <> 'deleting') AS org_count
            FROM plans p CROSS JOIN platform_settings s
            """;
    /** The metered limits whose use can be over a new maximum, and how each org's use is read. */
    private static final Map<String, String> USE = Map.of(
            "seats", "seats", "activeProjects", "active_projects", "processingMinutesPerMonth", "processing_minutes");

    private final JdbcTemplate database;
    private final StoredJson json;
    private final EntitlementCatalogue catalogue;
    private final PlatformConfig platform;
    private final AdminOrganisations audit;
    private final LegalDocuments legal;
    private final ObjectProvider<SubscriptionTerms.PlanChangeListener> listeners;
    private final OpsLinks opsLinks;

    PlanAdministration(JdbcTemplate database, StoredJson json, EntitlementCatalogue catalogue, PlatformConfig platform, AdminOrganisations audit,
                       LegalDocuments legal, ObjectProvider<SubscriptionTerms.PlanChangeListener> listeners, OpsLinks opsLinks) {
        this.opsLinks = opsLinks;
        this.legal = legal;
        this.listeners = listeners;
        this.database = database;
        this.json = json;
        this.catalogue = catalogue;
        this.platform = platform;
        this.audit = audit;
    }

    com.boqlet.contract.model.AdminPlans list() {
        var keys = catalogue.keys().entrySet().stream().map(e -> new EntitlementKey(e.getKey(),
                e.getValue() == EntitlementType.BOOLEAN ? EntitlementKey.TypeEnum.BOOLEAN : EntitlementKey.TypeEnum.NUMBER)).toList();
        var plans = database.query(SELECT + " ORDER BY p.position, p.created_at, p.id", (row, index) -> plan(row));
        plans.forEach(this::withVersions);
        return new com.boqlet.contract.model.AdminPlans(platform.read().currency(), keys, plans);
    }

    @Transactional
    AdminPlan create(UUID actor, AdminPlanCreate request) {
        String id = request.getId();
        if (id == null || !id.matches("[a-z0-9][a-z0-9-]{0,62}") || id.equals("new")) throw AdminOrganisations.invalid("invalid_body", "Use lowercase letters, digits and dashes for the plan id.");
        var input = new Input(request.getName(), request.getDescription(), request.getPublic(), request.getDefaultPlan(),
                request.getPosition(), request.getPrice(), request.getEntitlements(), request.getReason(), request.getAnnualPrice(),
                request.getRecommended(), request.getKind(), request.getPassDays());
        var values = validate(input);
        lockPlans();
        var trial = trial(id, request.getTrialPlanId().orElse(null), request.getTrialDays().orElse(null));
        try {
            database.update("""
                    INSERT INTO plans (id, name, description, public, default_plan, position, price_amount, price_period, entitlements,
                                       trial_plan_id, trial_days, annual_price_amount, recommended, kind, pass_days)
                    VALUES (?, ?, ?, ?, false, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?, ?)
                    """, id, values.name(), values.description(), values.visible(), values.position(), values.amount(), values.period(),
                    values.entitlements().toString(), trial.plan(), trial.days(), values.annual(), values.recommended(), values.kind(),
                    values.passDays());
        } catch (DuplicateKeyException taken) {
            throw new ApiException(HttpStatus.CONFLICT, "plan_exists", "A plan with this id exists.", Map.of());
        }
        if (Boolean.TRUE.equals(input.defaultPlan())) makeDefault(id);
        database.update("UPDATE plan_versions SET created_by = ? WHERE plan_id = ? AND version = 1", actor, id);
        var created = require(id);
        audit.record(actor, null, "plan.created", "plan", null, Map.of("planId", id, "plan", snapshot(created), "reason", values.reason()));
        return created;
    }

    @Transactional
    AdminPlan update(UUID actor, String id, AdminPlanInput request) {
        var input = new Input(request.getName(), request.getDescription(), request.getPublic(), request.getDefaultPlan(),
                request.getPosition(), request.getPrice(), request.getEntitlements(), request.getReason(), request.getAnnualPrice(),
                request.getRecommended(), request.getKind(), request.getPassDays());
        var values = validate(input);
        lockPlans();
        var before = require(id);
        if (before.getDefaultPlan() && !Boolean.TRUE.equals(input.defaultPlan())) throw defaultRequired();
        var trial = trial(id, request.getTrialPlanId().orElse(null), request.getTrialDays().orElse(null));
        // Review D-18: new terms (entitlements or price) are a new version of the plan; the rest is edited in place.
        boolean terms = !Boolean.TRUE.equals(database.queryForObject("""
                SELECT entitlements = CAST(? AS jsonb) AND price_amount IS NOT DISTINCT FROM ? AND price_period IS NOT DISTINCT FROM ?
                    AND annual_price_amount IS NOT DISTINCT FROM ?
                FROM plans WHERE id = ?
                """, Boolean.class, values.entitlements().toString(), values.amount(), values.period(), values.annual(), id));
        String apply = request.getApply() == null ? "now" : request.getApply().getValue();
        database.update("""
                UPDATE plans SET name = ?, description = ?, public = ?, position = ?, price_amount = ?, price_period = ?,
                    entitlements = CAST(? AS jsonb), trial_plan_id = ?, trial_days = ?, annual_price_amount = ?, recommended = ?, kind = ?,
                    pass_days = ?, version = version + ?, updated_at = now() WHERE id = ?
                """, values.name(), values.description(), values.visible(), values.position(), values.amount(), values.period(),
                values.entitlements().toString(), trial.plan(), trial.days(), values.annual(), values.recommended(), values.kind(),
                values.passDays(), terms ? 1 : 0, id);
        if (Boolean.TRUE.equals(input.defaultPlan()) && !before.getDefaultPlan()) makeDefault(id);
        if (terms) publish(actor, id, apply);
        var after = require(id);
        var data = new LinkedHashMap<String, Object>();
        data.put("planId", id);
        data.put("from", snapshot(before));
        data.put("to", snapshot(after));
        if (terms) data.put("apply", apply);
        data.put("reason", values.reason());
        audit.record(actor, null, "plan.updated", "plan", null, data);
        return after;
    }

    /**
     * Review D-18: the plan's new current version (the trigger of V39 wrote its terms) reaches the orgs on the plan as
     * `apply` says: `now` moves every one of them to it (and their projects follow its `activeProjects`, review D-17),
     * `renewal` marks it for each org's next renewal (`SubscriptionTerms`, billing webhooks), `never` leaves them.
     */
    private void publish(UUID actor, String id, String apply) {
        int version = database.queryForObject("SELECT version FROM plans WHERE id = ?", Integer.class, id);
        database.update("UPDATE plan_versions SET apply = ?, created_by = ?, created_at = now() WHERE plan_id = ? AND version = ?",
                apply, actor, id, version);
        switch (apply) {
            case "now" -> {
                database.update("UPDATE subscriptions SET plan_version = ?, next_plan_version = NULL, updated_at = now() WHERE plan_id = ?",
                        version, id);
                for (UUID org : database.queryForList("""
                        SELECT s.org_id FROM subscriptions s JOIN orgs o ON o.id = s.org_id
                        WHERE s.plan_id = ? AND o.status <> 'deleting' ORDER BY s.org_id
                        """, UUID.class, id)) {
                    listeners.orderedStream().forEach(listener -> listener.planChanged(org, id, id));
                }
            }
            case "renewal" -> database.update("""
                    UPDATE subscriptions SET next_plan_version = ?, updated_at = now() WHERE plan_id = ? AND plan_version <> ?
                    """, version, id, version);
            default -> { }
        }
    }

    @Transactional
    void delete(UUID actor, String id, String reason) {
        String why = reason(reason);
        lockPlans();
        var plan = require(id);
        if (plan.getDefaultPlan()) throw defaultRequired();
        if (database.queryForObject("SELECT count(*) FROM subscriptions WHERE plan_id = ? OR fallback_plan_id = ?", Long.class, id, id) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "plan_in_use", "Move the orgs on this plan to another plan first.",
                    Map.of("orgs", plan.getOrgCount()));
        }
        database.update("DELETE FROM plans WHERE id = ?", id);
        audit.record(actor, null, "plan.deleted", "plan", null, Map.of("planId", id, "plan", snapshot(plan), "reason", why));
    }

    /** What saving `proposed` would do to the orgs on the plan; changes nothing. */
    PlanImpact impact(String id, Map<String, Object> proposed) {
        require(id);
        ObjectNode limits = entitlements(proposed);
        var affected = new LinkedHashMap<String, Integer>();
        var orgs = database.query("""
                SELECT r.seats, r.active_projects, r.processing_minutes, s.overrides::text, p.entitlements::text
                FROM admin_org_rows r JOIN subscriptions s ON s.org_id = r.id
                JOIN plan_versions p ON p.plan_id = s.plan_id AND p.version = s.plan_version WHERE r.plan_id = ?
                """, (row, index) -> new Org(Map.of("seats", row.getBigDecimal("seats"), "active_projects", row.getBigDecimal("active_projects"),
                        "processing_minutes", row.getBigDecimal("processing_minutes")),
                        json.read(row.getString(4), ObjectNode.class), json.read(row.getString(5), ObjectNode.class)), id);
        for (var org : orgs) {
            ObjectNode now = org.current().deepCopy().setAll(org.overrides());
            ObjectNode next = limits.deepCopy().setAll(org.overrides());
            catalogue.keys().forEach((key, type) -> {
                if (type == EntitlementType.BOOLEAN) {
                    if (Lenient.asBoolean(now.path(key), false) && !Lenient.asBoolean(next.path(key), false)) affected.merge(key, 1, Integer::sum);
                } else if (USE.containsKey(key) && next.path(key).isNumber()) {
                    BigDecimal used = org.use().get(USE.get(key));
                    if (used != null && used.compareTo(Lenient.decimalValue(next.path(key))) > 0) affected.merge(key, 1, Integer::sum);
                }
            });
        }
        return new PlanImpact(orgs.size(), affected);
    }

    PlatformSettings settings() {
        var values = platform.read();
        return new PlatformSettings(values.currency(), values.publicSignUp(), values.sessionIdleMinutes(),
                values.bsddLookupAllowed(), values.nameSuggestionsAllowed())
                .supportEmail(values.supportEmail()).legalPlaceholders(legal.placeholders()).opsLinks(opsLinks.read());
    }

    /** Review D-10: a new version of the terms or the privacy notice, audited with its reason. */
    @Transactional
    LegalDocument publishLegal(UUID actor, String kind, String body, String reason) {
        if (!java.util.Set.of(LegalDocuments.TERMS, LegalDocuments.PRIVACY).contains(kind)) throw AdminOrganisations.missing("document");
        String why = reason(reason);
        var published = legal.publish(kind, body, actor);
        audit.record(actor, null, "platform.legal_published", "platform", null,
                Map.of("kind", kind, "version", published.getVersion(), "characters", body.strip().length(), "reason", why));
        return published;
    }

    @Transactional
    PlatformSettings updateSettings(UUID actor, AdminUpdateSettingsRequest request) {
        String why = reason(request.getReason());
        var before = platform.lock();
        String currency = request.getCurrency() == null ? before.currency() : request.getCurrency();
        if (!currency.matches("[A-Z]{3}")) throw AdminOrganisations.invalid("invalid_body", "Use a three-letter ISO 4217 currency code.");
        boolean open = request.getPublicSignUp() == null ? before.publicSignUp() : request.getPublicSignUp();
        int idle = request.getSessionIdleMinutes() == null ? before.sessionIdleMinutes() : request.getSessionIdleMinutes();
        if (idle < 15 || idle > 10080) {
            throw AdminOrganisations.invalid("invalid_body", "Sessions expire after 15 minutes to 7 days (10,080 minutes) without activity.");
        }
        String support = request.getSupportEmail() == null ? before.supportEmail()
                : request.getSupportEmail().isBlank() ? null : request.getSupportEmail().strip();
        if (support != null && (support.length() > 254 || !support.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))) {
            throw AdminOrganisations.invalid("invalid_body", "Enter a valid support email address, or leave it empty.");
        }
        // Review E-29 (D210): the name sources orgs may switch on; left out keeps them.
        boolean bsdd = request.getBsddLookupAllowed() == null ? before.bsddLookupAllowed() : request.getBsddLookupAllowed();
        boolean names = request.getNameSuggestionsAllowed() == null ? before.nameSuggestionsAllowed() : request.getNameSuggestionsAllowed();
        var after = new PlatformConfig.Values(currency, open, idle, support, bsdd, names);
        // Review D-57: the ops dashboard links; left out keeps them.
        var linksBefore = opsLinks.read();
        var links = request.getOpsLinks() == null || !request.getOpsLinks().isPresent() ? linksBefore
                : OpsLinks.valid(request.getOpsLinks().get());
        if (!after.equals(before) || !links.equals(linksBefore)) {
            if (!after.equals(before)) platform.write(after);
            if (!links.equals(linksBefore)) opsLinks.write(links);
            var from = new LinkedHashMap<String, Object>(Map.of("currency", before.currency(), "publicSignUp", before.publicSignUp(),
                    "sessionIdleMinutes", before.sessionIdleMinutes(), "supportEmail", String.valueOf(before.supportEmail()),
                    "bsddLookupAllowed", before.bsddLookupAllowed(), "nameSuggestionsAllowed", before.nameSuggestionsAllowed()));
            var to = new LinkedHashMap<String, Object>(Map.of("currency", currency, "publicSignUp", open, "sessionIdleMinutes", idle,
                    "supportEmail", String.valueOf(support), "bsddLookupAllowed", bsdd, "nameSuggestionsAllowed", names));
            if (!links.equals(linksBefore)) {
                from.put("opsLinks", linksBefore.stream().map(link -> Map.of("label", link.getLabel(), "url", link.getUrl())).toList());
                to.put("opsLinks", links.stream().map(link -> Map.of("label", link.getLabel(), "url", link.getUrl())).toList());
            }
            audit.record(actor, null, "platform.settings_changed", "platform", null, Map.of("from", from, "to", to, "reason", why));
        }
        return settings();
    }

    private record Input(String name, String description, Boolean visible, Boolean defaultPlan, Integer position,
                         AdminPlanPriceInput price, Map<String, Object> entitlements, String reason, BigDecimal annual, Boolean recommended,
                         PlanKind kind, Integer passDays) {}

    private record Values(String name, String description, boolean visible, int position, BigDecimal amount, String period,
                          ObjectNode entitlements, String reason, BigDecimal annual, boolean recommended, String kind, Integer passDays) {}

    private record Org(Map<String, BigDecimal> use, ObjectNode overrides, ObjectNode current) {}

    private Values validate(Input input) {
        String name = input.name() == null ? "" : input.name().strip();
        if (name.isEmpty() || name.length() > 200) throw AdminOrganisations.invalid("invalid_body", "Enter a plan name of up to 200 characters.");
        String description = input.description() == null ? "" : input.description().strip();
        if (description.length() > 4000) throw AdminOrganisations.invalid("invalid_body", "The description is too long.");
        if (input.visible() == null || input.defaultPlan() == null) throw AdminOrganisations.invalid("invalid_body", "Say whether the plan is public and default.");
        int position = input.position() == null ? -1 : input.position();
        if (position < 0 || position > 10_000) throw AdminOrganisations.invalid("invalid_body", "The position is 0 to 10000.");
        BigDecimal amount = null;
        String period = null;
        if (input.price() != null) {
            amount = input.price().getAmount();
            if (amount == null || amount.signum() < 0 || amount.compareTo(BigDecimal.valueOf(1_000_000_000)) > 0 || amount.stripTrailingZeros().scale() > 2) {
                throw AdminOrganisations.invalid("invalid_body", "Enter a price of 0 or more, with at most two decimals.");
            }
            if (input.price().getPeriod() == null) throw AdminOrganisations.invalid("invalid_body", "Say whether the price is per month or per year.");
            period = input.price().getPeriod().getValue();
        }
        BigDecimal annual = input.annual();
        if (annual != null && (annual.signum() < 0 || annual.compareTo(BigDecimal.valueOf(1_000_000_000)) > 0 || annual.stripTrailingZeros().scale() > 2)) {
            throw AdminOrganisations.invalid("invalid_body", "Enter a price per year of 0 or more, with at most two decimals.");
        }
        // A pass is paid once and lasts its days; a subscription or contact plan has no days and no one-off price.
        String kind = input.kind() == null ? "subscription" : input.kind().getValue();
        boolean pass = kind.equals("pass");
        if (pass != (input.passDays() != null)) throw AdminOrganisations.invalid("invalid_body", "A pass needs its days (1 to 3650); other plans have none.");
        if (pass && (input.passDays() < 1 || input.passDays() > 3650)) throw AdminOrganisations.invalid("invalid_body", "A pass lasts 1 to 3650 days.");
        if (pass && ((period != null && !period.equals("once")) || annual != null)) {
            throw AdminOrganisations.invalid("invalid_body", "A pass has one price, paid once.");
        }
        if (!pass && "once".equals(period)) throw AdminOrganisations.invalid("invalid_body", "Only a pass has a price paid once.");
        return new Values(name, description, input.visible(), position, amount, PricePeriods.stored(period), entitlements(input.entitlements()), reason(input.reason()),
                annual, Boolean.TRUE.equals(input.recommended()), kind, input.passDays());
    }

    /** Only the catalogue's keys, each with a valid value; null leaves a key out (unlimited, or a feature off). */
    private ObjectNode entitlements(Map<String, Object> requested) {
        if (requested == null) throw AdminOrganisations.invalid("invalid_body", "Send the plan's entitlements.");
        ObjectNode result = json.object(Map.of());
        requested.forEach((key, value) -> {
            if (value == null) {
                if (!catalogue.keys().containsKey(key)) throw AdminOrganisations.invalid("invalid_body", "Invalid entitlement " + key + ".");
                return;
            }
            JsonNode node = json.object(Map.of("value", value)).path("value");
            if (!catalogue.valid(key, node)) throw AdminOrganisations.invalid("invalid_body", "Invalid entitlement " + key + ".");
            result.set(key, node);
        });
        return result;
    }

    private record Trial(String plan, Integer days) {}

    /** Review D-16: the trial new orgs on this plan start on: another existing plan and 1 to 365 days, or none. */
    private Trial trial(String id, String plan, Integer days) {
        if (plan == null && days == null) return new Trial(null, null);
        if (plan == null || days == null || days < 1 || days > 365) {
            throw AdminOrganisations.invalid("invalid_body", "A trial needs a plan and 1 to 365 days.");
        }
        if (plan.equals(id) || database.queryForObject("SELECT count(*) FROM plans WHERE id = ?", Long.class, plan) == 0) {
            throw AdminOrganisations.invalid("invalid_body", "The trial must be of another existing plan.");
        }
        return new Trial(plan, days);
    }

    private void makeDefault(String id) {
        database.update("UPDATE plans SET default_plan = false, updated_at = now() WHERE default_plan AND id <> ?", id);
        database.update("UPDATE plans SET default_plan = true, updated_at = now() WHERE id = ?", id);
    }

    /** Plan changes are serialised: the default moves between plans in one step, and a delete sees every subscription. */
    private void lockPlans() {
        database.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended('plans', 0))::text", String.class);
    }

    private AdminPlan require(String id) {
        return withVersions(database.query(SELECT + " WHERE p.id = ?", (row, index) -> plan(row), id).stream().findFirst()
                .orElseThrow(() -> AdminOrganisations.missing("plan")));
    }

    /** Review D-18: every version of the plan's terms, newest first, with the orgs on it and those moving to it at renewal. */
    private AdminPlan withVersions(AdminPlan plan) {
        return plan.versions(database.query("""
                SELECT v.version, v.entitlements::text, v.price_amount, v.price_period, v.apply, v.created_at, c.currency, v.annual_price_amount,
                       (SELECT count(*) FROM subscriptions s JOIN orgs o ON o.id = s.org_id
                        WHERE s.plan_id = v.plan_id AND s.plan_version = v.version AND o.status <> 'deleting') AS orgs,
                       (SELECT count(*) FROM subscriptions s JOIN orgs o ON o.id = s.org_id
                        WHERE s.plan_id = v.plan_id AND s.next_plan_version = v.version AND o.status <> 'deleting') AS pending
                FROM plan_versions v CROSS JOIN platform_settings c WHERE v.plan_id = ? ORDER BY v.version DESC
                """, (row, index) -> {
                    var version = new PlanVersion(row.getInt("version"), json.read(row.getString("entitlements"), Entitlements.class),
                            row.getInt("orgs"), row.getObject("created_at", OffsetDateTime.class)).pendingOrgCount(row.getInt("pending"));
                    if (row.getString("apply") != null) version.apply(PlanVersion.ApplyEnum.fromValue(row.getString("apply")));
                    BigDecimal amount = row.getBigDecimal("price_amount");
                    if (amount != null) version.price(new PlanPrice(amount, row.getString("currency"),
                            PricePeriods.shown(row.getString("price_period"), plan.getKind() == null ? null : plan.getKind().getValue())));
                    BigDecimal annual = row.getBigDecimal("annual_price_amount");
                    if (annual != null) version.annualPrice(new PlanPrice(annual, row.getString("currency"), PlanPrice.PeriodEnum.YEAR));
                    return version;
                }, plan.getId()));
    }

    private AdminPlan plan(java.sql.ResultSet row) throws java.sql.SQLException {
        var plan = new AdminPlan().id(row.getString("id")).name(row.getString("name")).description(row.getString("description"))
                ._public(row.getBoolean("public")).defaultPlan(row.getBoolean("default_plan")).position(row.getInt("position"))
                .entitlements(json.read(row.getString("entitlements"), Entitlements.class)).orgCount(row.getInt("org_count"))
                .trialPlanId(row.getString("trial_plan_id")).trialDays((Integer) row.getObject("trial_days")).version(row.getInt("version"))
                .createdAt(row.getObject("created_at", OffsetDateTime.class)).updatedAt(row.getObject("updated_at", OffsetDateTime.class));
        BigDecimal amount = row.getBigDecimal("price_amount");
        if (amount != null) plan.price(new PlanPrice(amount, row.getString("currency"), PricePeriods.shown(row.getString("price_period"), row.getString("kind"))));
        BigDecimal annual = row.getBigDecimal("annual_price_amount");
        if (annual != null) plan.annualPrice(new PlanPrice(annual, row.getString("currency"), PlanPrice.PeriodEnum.YEAR));
        plan.recommended(row.getBoolean("recommended")).kind(PlanKind.fromValue(row.getString("kind")))
                .passDays((Integer) row.getObject("pass_days"));
        return plan;
    }

    private Map<String, Object> snapshot(AdminPlan plan) {
        var data = new LinkedHashMap<String, Object>();
        data.put("name", plan.getName());
        data.put("description", plan.getDescription());
        data.put("public", plan.getPublic());
        data.put("defaultPlan", plan.getDefaultPlan());
        data.put("position", plan.getPosition());
        data.put("price", plan.getPrice() == null ? null : Map.of("amount", plan.getPrice().getAmount(), "period", plan.getPrice().getPeriod().getValue()));
        data.put("annualPrice", plan.getAnnualPrice() == null ? null : plan.getAnnualPrice().getAmount());
        data.put("recommended", plan.getRecommended());
        data.put("kind", plan.getKind() == null ? null : plan.getKind().getValue());
        data.put("passDays", plan.getPassDays().orElse(null));
        data.put("entitlements", json.object(plan.getEntitlements()));
        data.put("trialPlanId", plan.getTrialPlanId().orElse(null));
        data.put("trialDays", plan.getTrialDays().orElse(null));
        data.put("version", plan.getVersion());
        return data;
    }

    private static String reason(String value) {
        if (value == null || value.isBlank() || value.length() > 4000) throw AdminOrganisations.invalid("invalid_body", "Enter a valid reason.");
        return value.strip();
    }

    private static ApiException defaultRequired() {
        return new ApiException(HttpStatus.CONFLICT, "default_plan_required", "Make another plan the default first.", Map.of());
    }
}
