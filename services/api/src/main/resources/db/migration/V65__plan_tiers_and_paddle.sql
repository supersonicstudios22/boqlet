-- The plan tiers (plans-and-limits.md): Free (the default, with a 30-day Studio trial), Solo, Studio (recommended),
-- Team, Enterprise (contact, no self-serve price) and Project Pass (one payment, 60 days); a price per year next to
-- the price per month; and the payment provider's references per org (the Paddle adapter).
--
-- Safe on a database where the platform admin edited plans: plans are upserted by id; a plan whose terms
-- (entitlements, price, annual price) change gets a new version (review D-18) that the orgs already on it get at
-- their renewal, so the deploy changes no org's limits, except the orgs on the retired Professional plan, which
-- move to Studio (the plan that replaces it).

ALTER TABLE plans
    ADD COLUMN annual_price_amount numeric(14, 2) CHECK (annual_price_amount >= 0),
    ADD COLUMN recommended boolean NOT NULL DEFAULT false,
    ADD COLUMN kind text NOT NULL DEFAULT 'subscription' CHECK (kind IN ('subscription', 'pass', 'contact')),
    ADD COLUMN pass_days integer CHECK (pass_days BETWEEN 1 AND 3650),
    ADD CONSTRAINT plans_pass_whole CHECK ((kind = 'pass') = (pass_days IS NOT NULL));
-- A pass is paid once: its price's period is `once`, which only a pass has.
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_price_period_check;
ALTER TABLE plans ADD CONSTRAINT plans_price_period_check CHECK (price_period IN ('month', 'year', 'once')),
    ADD CONSTRAINT plans_once_is_pass CHECK (price_period IS DISTINCT FROM 'once' OR kind = 'pass');

-- The annual price is part of the terms (review D-18): versioned and mirrored like the monthly price (V39).
ALTER TABLE plan_versions ADD COLUMN annual_price_amount numeric(14, 2);
CREATE OR REPLACE FUNCTION plan_version_mirror() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO plan_versions (plan_id, version, entitlements, price_amount, price_period, annual_price_amount)
    VALUES (NEW.id, NEW.version, NEW.entitlements, NEW.price_amount, NEW.price_period, NEW.annual_price_amount)
    ON CONFLICT (plan_id, version) DO UPDATE SET entitlements = EXCLUDED.entitlements,
        price_amount = EXCLUDED.price_amount, price_period = EXCLUDED.price_period, annual_price_amount = EXCLUDED.annual_price_amount;
    RETURN NULL;
END $$;
DROP TRIGGER plans_version_mirror ON plans;
CREATE TRIGGER plans_version_mirror AFTER INSERT OR UPDATE OF entitlements, price_amount, price_period, annual_price_amount, version ON plans
    FOR EACH ROW EXECUTE FUNCTION plan_version_mirror();

CREATE TEMPORARY TABLE v65_versions_before ON COMMIT DROP AS SELECT id, version FROM plans;

INSERT INTO plans (id, name, description, public, default_plan, position, price_amount, price_period, annual_price_amount,
                   recommended, kind, pass_days, entitlements)
VALUES
    ('free', 'Free', 'For one person trying boqlet on a small project.', true, false, 0, NULL, NULL, NULL, false, 'subscription', NULL,
     '{"seats":1,"ownedOrgsPerUser":1,"activeProjects":1,"maxModelVersionMb":50,"maxModelsPerBoq":2,"processingMinutesPerMonth":60,"libraryOrgPresets":1,"auditLogRetentionDays":30,"shareLinks":true,"approvalWorkflow":false,"exportWatermark":true}'),
    ('solo', 'Solo', 'For one estimator or designer producing BoQs for their own projects.', true, false, 10, 79, 'month', 790, false, 'subscription', NULL,
     '{"seats":1,"ownedOrgsPerUser":1,"activeProjects":5,"maxModelVersionMb":200,"maxModelsPerBoq":3,"processingMinutesPerMonth":500,"libraryOrgPresets":3,"auditLogRetentionDays":90,"shareLinks":true,"approvalWorkflow":false,"exportWatermark":false,"viewerSeatsFree":true}'),
    ('studio', 'Studio', 'For a small firm with a few estimators, its own presets and a review step.', true, false, 20, 199, 'month', 1990, true, 'subscription', NULL,
     '{"seats":3,"ownedOrgsPerUser":1,"activeProjects":10,"maxModelVersionMb":300,"maxModelsPerBoq":6,"processingMinutesPerMonth":2000,"auditLogRetentionDays":365,"shareLinks":true,"approvalWorkflow":true,"exportWatermark":false,"viewerSeatsFree":true,"approverSeatsFree":true}'),
    ('team', 'Team', 'For firms with several estimators and many projects at once.', true, false, 30, 499, 'month', 4990, false, 'subscription', NULL,
     '{"seats":10,"ownedOrgsPerUser":2,"activeProjects":40,"maxModelVersionMb":500,"maxModelsPerBoq":12,"processingMinutesPerMonth":8000,"auditLogRetentionDays":730,"shareLinks":true,"approvalWorkflow":true,"exportWatermark":false,"viewerSeatsFree":true,"approverSeatsFree":true}'),
    ('project-pass', 'Project Pass', 'One project for 60 days, paid once: for a firm that needs boqlet for a single job.', true, false, 40, 249, 'once', NULL, false, 'pass', 60,
     '{"seats":2,"ownedOrgsPerUser":1,"activeProjects":1,"maxModelVersionMb":300,"maxModelsPerBoq":6,"processingMinutesPerMonth":1000,"libraryOrgPresets":1,"auditLogRetentionDays":90,"shareLinks":true,"approvalWorkflow":true,"exportWatermark":false,"viewerSeatsFree":true}'),
    ('enterprise', 'Enterprise', 'Limits and terms agreed with your firm, billed by invoice. Talk to us.', true, false, 50, NULL, NULL, NULL, false, 'contact', NULL,
     '{"shareLinks":true,"approvalWorkflow":true,"exportWatermark":false,"viewerSeatsFree":true,"approverSeatsFree":true}')
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, description = EXCLUDED.description, public = EXCLUDED.public, position = EXCLUDED.position,
    price_amount = EXCLUDED.price_amount, price_period = EXCLUDED.price_period, annual_price_amount = EXCLUDED.annual_price_amount,
    recommended = EXCLUDED.recommended, kind = EXCLUDED.kind, pass_days = EXCLUDED.pass_days, entitlements = EXCLUDED.entitlements,
    version = plans.version + CASE WHEN plans.entitlements IS DISTINCT FROM EXCLUDED.entitlements
        OR plans.price_amount IS DISTINCT FROM EXCLUDED.price_amount OR plans.price_period IS DISTINCT FROM EXCLUDED.price_period
        OR plans.annual_price_amount IS DISTINCT FROM EXCLUDED.annual_price_amount THEN 1 ELSE 0 END,
    updated_at = now();

-- Review D-18: new terms of a plan reach the orgs already on it at their renewal (a manually billed org has none and
-- keeps its terms until the platform admin moves it).
UPDATE plan_versions v SET apply = 'renewal', created_at = now()
FROM plans p JOIN v65_versions_before b ON b.id = p.id
WHERE v.plan_id = p.id AND v.version = p.version AND p.version > b.version;
UPDATE subscriptions s SET next_plan_version = p.version, updated_at = now()
FROM plans p JOIN v65_versions_before b ON b.id = p.id
WHERE s.plan_id = p.id AND p.version > b.version AND s.plan_version <> p.version;

-- Professional is retired: Studio replaces it. Its orgs move to Studio (on Studio's current terms), trials and passes
-- that would drop to it drop to Studio; the row stays, hidden, for history (plan requests, audit, versions).
UPDATE subscriptions SET plan_id = 'studio', updated_at = now() WHERE plan_id = 'professional';
UPDATE subscriptions SET fallback_plan_id = 'studio', updated_at = now() WHERE fallback_plan_id = 'professional';
UPDATE plans SET trial_plan_id = 'studio' WHERE trial_plan_id = 'professional';
UPDATE plans SET public = false, recommended = false, updated_at = now() WHERE id = 'professional';

-- Free stays the default, and a new org starts on a 30-day Studio trial (review D-16), then drops to Free.
UPDATE plans SET default_plan = false, updated_at = now() WHERE default_plan AND id <> 'free';
UPDATE plans SET default_plan = true, trial_plan_id = 'studio', trial_days = 30, updated_at = now() WHERE id = 'free';

-- The payment provider's references per org: its customer, its subscription and that subscription's state, kept from
-- the provider's webhooks (`BillingWebhooks`). `event_at`: the provider's time of the last subscription event applied,
-- so an older event delivered late changes nothing.
CREATE TABLE billing_accounts (
    org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    provider text NOT NULL,
    customer_id text,
    subscription_id text,
    status text,
    interval text CHECK (interval IN ('month', 'year')),
    event_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, provider)
);
CREATE INDEX billing_accounts_subscription ON billing_accounts (provider, subscription_id) WHERE subscription_id IS NOT NULL;
