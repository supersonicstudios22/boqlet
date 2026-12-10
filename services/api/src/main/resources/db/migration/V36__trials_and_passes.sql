-- Review D-16: trials and passes end. A plan may give orgs that start on it a trial of another plan
-- (trial_plan_id for trial_days); a subscription may end (ends_at) and drop to fallback_plan_id; a job
-- ends it and tells the owners 7 days and 1 day before (subscription_notices, once each).
ALTER TABLE plans
    ADD COLUMN trial_plan_id text REFERENCES plans(id) ON DELETE SET NULL,
    ADD COLUMN trial_days integer CHECK (trial_days BETWEEN 1 AND 365),
    ADD CONSTRAINT plans_trial_whole CHECK ((trial_plan_id IS NULL) = (trial_days IS NULL)),
    ADD CONSTRAINT plans_trial_other CHECK (trial_plan_id IS NULL OR trial_plan_id <> id);

-- Trials set before this migration keep their date as a label (no fallback): no org is downgraded by
-- the deploy. Setting the trial again in the admin console makes it end.
ALTER TABLE subscriptions
    ADD COLUMN ends_at timestamptz,
    ADD COLUMN fallback_plan_id text REFERENCES plans(id),
    ADD CONSTRAINT subscriptions_end_whole CHECK ((ends_at IS NULL) = (fallback_plan_id IS NULL));
CREATE INDEX subscriptions_ending ON subscriptions (ends_at) WHERE ends_at IS NOT NULL;

CREATE TABLE subscription_notices (
    org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    ends_at timestamptz NOT NULL,
    notice text NOT NULL CHECK (notice IN ('7d', '1d')),
    sent_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, ends_at, notice)
);
