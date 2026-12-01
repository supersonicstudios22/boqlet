-- D-63 (F11): offer requests and offers. No packages, sealed bids or award (P34): a firm sends lines of a BoQ to
-- vendors, they price them, the firm compares. The module's own schema and Flyway location; keys only from `pricing`
-- to core tables.

CREATE TABLE pricing.offer_requests (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    boq_id uuid NOT NULL REFERENCES public.boqs(id) ON DELETE CASCADE,
    -- The version the current update was frozen from (its run below).
    revision_id uuid REFERENCES public.boq_revisions(id) ON DELETE SET NULL,
    run_id uuid,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    message text NOT NULL DEFAULT '',
    deadline timestamptz,
    timezone text NOT NULL DEFAULT '',
    currency text NOT NULL,
    -- The classification whose item numbers and texts the lines carry (P14); null = the run's first.
    text_system text,
    allow_partial boolean NOT NULL DEFAULT true,
    deviation_pct numeric(7, 2) NOT NULL DEFAULT 30 CHECK (deviation_pct BETWEEN 0 AND 1000),
    -- What was chosen (line keys, section codes, whole BoQ): an update reads the same selection again.
    selection jsonb NOT NULL,
    current_update integer NOT NULL DEFAULT 0,
    status text NOT NULL CHECK (status IN ('open', 'closed', 'cancelled')),
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz
);
CREATE INDEX offer_requests_by_project ON pricing.offer_requests(project_id, created_at);
CREATE INDEX offer_requests_due ON pricing.offer_requests(deadline) WHERE status = 'open' AND deadline IS NOT NULL;

-- Frozen copies of the BoQ's lines (BR-40), one set per update (0 = the first send).
CREATE TABLE pricing.offer_request_lines (
    request_id uuid NOT NULL REFERENCES pricing.offer_requests(id) ON DELETE CASCADE,
    update_no integer NOT NULL,
    line_key text NOT NULL,
    sort integer NOT NULL,
    position_no text NOT NULL DEFAULT '',
    code text,
    group_path jsonb NOT NULL DEFAULT '[]',
    description text NOT NULL,
    unit text NOT NULL,
    unit_key text NOT NULL,
    quantity numeric,
    change text NOT NULL DEFAULT 'unchanged' CHECK (change IN ('added', 'changed', 'unchanged')),
    PRIMARY KEY (request_id, update_no, line_key)
);

-- One vendor's invitation to one request (through the firm's link to the vendor).
CREATE TABLE pricing.offer_invitations (
    id uuid PRIMARY KEY,
    request_id uuid NOT NULL REFERENCES pricing.offer_requests(id) ON DELETE CASCADE,
    vendor_link_id uuid NOT NULL REFERENCES pricing.vendor_links(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('invited', 'viewed', 'declined', 'submitted')),
    decline_reason text,
    revoked_at timestamptz,
    last_activity_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (request_id, vendor_link_id)
);

-- A vendor's offer per update: the draft rates (`rate`) and, once submitted, what the firm sees (`submitted_rate`), so
-- an edit after submitting stays the vendor's until submitted again (state-machines.md "Offer").
CREATE TABLE pricing.offers (
    id uuid PRIMARY KEY,
    invitation_id uuid NOT NULL REFERENCES pricing.offer_invitations(id) ON DELETE CASCADE,
    update_no integer NOT NULL,
    status text NOT NULL CHECK (status IN ('draft', 'submitted', 'withdrawn', 'superseded')),
    notes text NOT NULL DEFAULT '',
    qualifications text NOT NULL DEFAULT '',
    valid_until date,
    exchange_rate numeric(20, 8) CHECK (exchange_rate > 0),
    source text NOT NULL DEFAULT 'portal' CHECK (source IN ('portal', 'excel')),
    import_report jsonb,
    submitted_at timestamptz,
    submitted_notes text,
    submitted_qualifications text,
    submitted_valid_until date,
    changed_since_submit boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (invitation_id, update_no)
);

CREATE TABLE pricing.offer_lines (
    offer_id uuid NOT NULL REFERENCES pricing.offers(id) ON DELETE CASCADE,
    line_key text NOT NULL,
    rate numeric(20, 4) CHECK (rate >= 0),
    submitted_rate numeric(20, 4) CHECK (submitted_rate >= 0),
    note text,
    submitted_note text,
    pricebook_item_id uuid REFERENCES pricing.pricebook_items(id) ON DELETE SET NULL,
    remembered boolean NOT NULL DEFAULT false,
    -- Carried over from the previous update by line key and unit (BR-43).
    carried boolean NOT NULL DEFAULT false,
    PRIMARY KEY (offer_id, line_key)
);

-- "Use these rates" (F11 §3): an estimate line priced from a vendor's submitted offer, with its source (BR-48).
DO $$
DECLARE source_check text;
BEGIN
    SELECT conname INTO source_check FROM pg_constraint
    WHERE conrelid = 'pricing.estimate_lines'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%source_kind%';
    EXECUTE format('ALTER TABLE pricing.estimate_lines DROP CONSTRAINT %I', source_check);
END $$;
ALTER TABLE pricing.estimate_lines ADD CONSTRAINT estimate_lines_source_kind
    CHECK (source_kind IN ('pricebook', 'manual', 'offer'));
ALTER TABLE pricing.estimate_lines ADD COLUMN offer_id uuid REFERENCES pricing.offers(id) ON DELETE SET NULL;
ALTER TABLE pricing.estimate_lines ADD COLUMN vendor_name text;
