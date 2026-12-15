-- Onboarding emails (F13, getting-started tips): the orgs that get the series, and each email queued.
-- An org is enrolled when someone who is not a platform admin creates it while BOQLET_ONBOARDING_EMAILS is on;
-- the series goes to that person while they own the org. The opt-out is the email category `onboarding` in
-- users.notification_preferences (no column: a category not stored is on, as every other).

CREATE TABLE onboarding_orgs (
    org_id uuid PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users (id),
    started_at timestamptz NOT NULL DEFAULT now(),
    -- the last step was queued, or the series stopped (opted out, org suspended or being deleted, no longer the owner)
    finished_at timestamptz
);
CREATE INDEX onboarding_orgs_open ON onboarding_orgs (started_at) WHERE finished_at IS NULL;

-- One row per org and step (the day after the start: 0, 1, 3, 5, 8, 12, 16), written with the outbox item in one
-- transaction; the primary key makes a second instance's attempt a no-op.
CREATE TABLE onboarding_emails (
    org_id uuid NOT NULL REFERENCES onboarding_orgs (org_id) ON DELETE CASCADE,
    step smallint NOT NULL CHECK (step IN (0, 1, 3, 5, 8, 12, 16)),
    user_id uuid NOT NULL REFERENCES users (id),
    variant text,
    sent_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, step)
);
