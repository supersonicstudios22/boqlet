-- Review D-15: checkout, portal and webhooks go through a PaymentProvider (a stub until a real one, DEC-04).

-- A plan chosen on the billing page that no hosted checkout took: recorded for the platform admin,
-- who sets the plan (manual billing, D7).
CREATE TABLE plan_requests (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    plan_id text NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    provider text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_requests_by_org ON plan_requests (org_id, created_at DESC);

-- Webhook events applied, by the provider's event id: a repeated delivery changes nothing.
CREATE TABLE billing_webhook_events (
    provider text NOT NULL,
    event_id text NOT NULL,
    org_id uuid REFERENCES orgs(id) ON DELETE CASCADE,
    type text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, event_id)
);

-- The admin health page counts refused webhooks over 30 days (FM-76).
CREATE INDEX audit_events_webhook_rejected ON audit_events (created_at) WHERE action = 'billing.webhook_rejected';
