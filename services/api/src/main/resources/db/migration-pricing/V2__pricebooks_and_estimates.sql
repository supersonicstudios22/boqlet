-- D-61 (F20): pricebooks, remembered matches and the firm's estimates. The module's own schema and Flyway
-- location (V1__rate_list.sql); keys only from `pricing` to core tables.

CREATE TABLE pricing.pricebooks (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    description text NOT NULL DEFAULT '',
    currency text NOT NULL,
    created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pricebooks_by_org ON pricing.pricebooks(org_id);

CREATE TABLE pricing.pricebook_items (
    id uuid PRIMARY KEY,
    pricebook_id uuid NOT NULL REFERENCES pricing.pricebooks(id) ON DELETE CASCADE,
    ref text NOT NULL DEFAULT '',
    description text NOT NULL,
    unit text NOT NULL,
    unit_key text NOT NULL,
    rate numeric(20, 4) NOT NULL CHECK (rate >= 0),
    trade text NOT NULL DEFAULT '',
    tags text[] NOT NULL DEFAULT '{}',
    price_date date NOT NULL,
    notes text NOT NULL DEFAULT '',
    -- Every earlier rate with its price date and when it changed (F20 §1), oldest first.
    history jsonb NOT NULL DEFAULT '[]',
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pricebook_items_by_book ON pricing.pricebook_items(pricebook_id, unit_key);

-- "For this item, use that pricebook item" (F20 §3): per org, by the line's item number in the grouping
-- classification and unit, or without one by its normalised text and unit. An item deleted leaves the match
-- pointing nowhere (listed for cleanup, never used).
CREATE TABLE pricing.price_matches (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    classification_id text NOT NULL DEFAULT '',
    item_code text NOT NULL DEFAULT '',
    text_key text NOT NULL DEFAULT '',
    unit text NOT NULL,
    unit_key text NOT NULL,
    pricebook_item_id uuid REFERENCES pricing.pricebook_items(id) ON DELETE SET NULL,
    updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (org_id, classification_id, item_code, text_key, unit_key)
);

-- The firm's estimate of a BoQ: one working estimate per BoQ (revision_id null), and a frozen copy per saved
-- version (made on the core event `version.saved`) with the rate list as it was then.
CREATE TABLE pricing.estimates (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    boq_id uuid NOT NULL REFERENCES public.boqs(id) ON DELETE CASCADE,
    revision_id uuid REFERENCES public.boq_revisions(id) ON DELETE CASCADE,
    run_id uuid,
    tax_pct numeric(7, 4) CHECK (tax_pct BETWEEN 0 AND 100),
    frozen_rates jsonb,
    frozen_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX estimates_working ON pricing.estimates(boq_id) WHERE revision_id IS NULL;
CREATE UNIQUE INDEX estimates_saved ON pricing.estimates(revision_id) WHERE revision_id IS NOT NULL;

-- A line's own price (a pick or a typed rate), by line key: it follows the BoQ from run to run.
CREATE TABLE pricing.estimate_lines (
    estimate_id uuid NOT NULL REFERENCES pricing.estimates(id) ON DELETE CASCADE,
    line_key text NOT NULL,
    rate numeric(20, 4) NOT NULL CHECK (rate >= 0),
    source_kind text NOT NULL CHECK (source_kind IN ('pricebook', 'manual')),
    pricebook_item_id uuid REFERENCES pricing.pricebook_items(id) ON DELETE SET NULL,
    pricebook_name text,
    item_ref text,
    price_date date,
    remembered boolean NOT NULL DEFAULT false,
    unit_mismatch boolean NOT NULL DEFAULT false,
    note text,
    updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (estimate_id, line_key)
);
