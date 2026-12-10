-- Review D-18 (FM-56): plan versions. A plan's terms (entitlements and price) are versioned; a subscription
-- points at a version of its plan, so the platform admin can publish new terms to existing orgs now, at
-- their renewal, or never (grandfathering). Name, description, order, visibility, the default and the
-- trial stay on the plan (not terms an org agreed to).
--
-- plans.entitlements, price_amount and price_period stay, always the current version's (plans.version):
-- the customer catalogue reads them, and an older image (rollback, TF-186) still reads and writes them. A
-- trigger mirrors them into the current version's row, so an older image's plan edit reaches the orgs on
-- the current version as before (P57) and its new plans get a version 1. Another trigger points a
-- subscription at its plan's current version whenever its plan changes or it is created, so an older
-- image's writes keep subscriptions valid. Deploying changes no org's limits: every plan is version 1 and
-- every subscription is on it.
CREATE TABLE plan_versions (
    plan_id text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    version integer NOT NULL CHECK (version >= 1),
    entitlements jsonb NOT NULL,
    price_amount numeric(14, 2),
    price_period text,
    apply text CHECK (apply IN ('now', 'renewal', 'never')),
    created_by uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (plan_id, version)
);

ALTER TABLE plans ADD COLUMN version integer NOT NULL DEFAULT 1;
INSERT INTO plan_versions (plan_id, version, entitlements, price_amount, price_period, created_at)
SELECT id, 1, entitlements, price_amount, price_period, created_at FROM plans;

CREATE FUNCTION plan_version_mirror() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO plan_versions (plan_id, version, entitlements, price_amount, price_period)
    VALUES (NEW.id, NEW.version, NEW.entitlements, NEW.price_amount, NEW.price_period)
    ON CONFLICT (plan_id, version) DO UPDATE SET entitlements = EXCLUDED.entitlements,
        price_amount = EXCLUDED.price_amount, price_period = EXCLUDED.price_period;
    RETURN NULL;
END $$;
CREATE TRIGGER plans_version_mirror AFTER INSERT OR UPDATE OF entitlements, price_amount, price_period, version ON plans
    FOR EACH ROW EXECUTE FUNCTION plan_version_mirror();

-- next_plan_version: newer terms the org gets at its next renewal ("at renewal").
ALTER TABLE subscriptions ADD COLUMN plan_version integer, ADD COLUMN next_plan_version integer;
UPDATE subscriptions SET plan_version = 1;
ALTER TABLE subscriptions ALTER COLUMN plan_version SET NOT NULL,
    ADD CONSTRAINT subscriptions_plan_version FOREIGN KEY (plan_id, plan_version) REFERENCES plan_versions (plan_id, version),
    ADD CONSTRAINT subscriptions_next_plan_version FOREIGN KEY (plan_id, next_plan_version) REFERENCES plan_versions (plan_id, version);

CREATE FUNCTION subscription_plan_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.plan_id IS DISTINCT FROM OLD.plan_id THEN
        IF TG_OP = 'INSERT' AND NEW.plan_version IS NOT NULL THEN RETURN NEW; END IF;
        NEW.plan_version := (SELECT version FROM plans WHERE id = NEW.plan_id);
        NEW.next_plan_version := NULL;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER subscriptions_plan_version BEFORE INSERT OR UPDATE OF plan_id ON subscriptions
    FOR EACH ROW EXECUTE FUNCTION subscription_plan_version();

-- Seats (V37) and the admin console's org rows (V37) read the subscription's version.
CREATE OR REPLACE FUNCTION org_seats(target uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
    WITH free AS (
        SELECT array_remove(ARRAY[
            CASE WHEN (p.entitlements || s.overrides) -> 'viewerSeatsFree' = 'true'::jsonb THEN 'viewer' END,
            CASE WHEN (p.entitlements || s.overrides) -> 'approverSeatsFree' = 'true'::jsonb THEN 'approver' END
        ], NULL) AS roles
        FROM subscriptions s JOIN plan_versions p ON p.plan_id = s.plan_id AND p.version = s.plan_version WHERE s.org_id = target
    )
    SELECT CASE WHEN cardinality(free.roles) = 0 THEN
            (SELECT count(*) FROM memberships m WHERE m.org_id = target)
          + (SELECT count(*) FROM org_invitations i WHERE i.org_id = target AND i.status = 'pending' AND i.expires_at > now())
        ELSE
            (SELECT count(*) FROM memberships m WHERE m.org_id = target AND (m.role <> 'member' OR EXISTS (
                SELECT 1 FROM project_members pm JOIN projects r ON r.id = pm.project_id
                WHERE pm.org_id = target AND pm.user_id = m.user_id AND NOT r.sample AND pm.role <> ALL (free.roles))))
          + (SELECT count(*) FROM org_invitations i WHERE i.org_id = target AND i.status = 'pending' AND i.expires_at > now()
                AND i.role <> 'member')
        END
    FROM free
$$;

CREATE OR REPLACE VIEW admin_org_rows AS
SELECT o.id, o.name, o.slug, o.settings->>'country' AS country, o.status, o.tags, o.created_at,
    s.plan_id, s.status AS subscription_status, s.trial_ends_at,
    p.entitlements || s.overrides AS entitlements,
    owner.email AS owner_email, owner.signed_up, o.created_at AS org_at,
    greatest(o.updated_at, (SELECT max(a.created_at) FROM audit_events a WHERE a.org_id = o.id)) AS activity_at,
    org_seats(o.id) AS seats,
    (SELECT count(*) FROM projects r WHERE r.org_id = o.id AND r.status = 'active' AND NOT r.sample) AS active_projects,
    (SELECT round(coalesce(sum(u.duration_ms), 0) / 60000.0, 2)
      FROM usage_events u WHERE u.org_id = o.id AND u.at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        AND u.at < (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC') AS processing_minutes,
    (SELECT count(*) FROM limit_events l WHERE l.org_id = o.id AND l.at >= now() - interval '30 days') AS limit_hits,
    x.setup_at, x.model_at, x.boq_at, x.saved_at, x.shared_at,
    s.plan_version, s.next_plan_version
FROM orgs o JOIN subscriptions s ON s.org_id = o.id JOIN plan_versions p ON p.plan_id = s.plan_id AND p.version = s.plan_version
LEFT JOIN admin_org_milestones x ON x.org_id = o.id
LEFT JOIN LATERAL (
    SELECT u.email, u.created_at AS signed_up FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.org_id = o.id AND m.role = 'owner' ORDER BY m.created_at, m.user_id LIMIT 1
) owner ON true
WHERE o.status <> 'deleting';
