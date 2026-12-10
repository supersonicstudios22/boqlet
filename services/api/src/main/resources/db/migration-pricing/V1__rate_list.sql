-- The pricing module's own schema (P36, docs/architecture/modules.md): migrated by the module itself
-- (com.boqlet.pricing.PricingSchema, history table pricing.pricing_schema_history), never by the core's
-- Flyway. Keys point only from `pricing` to core tables, with ON DELETE CASCADE (SET NULL for people), so
-- dropping the schema leaves the core intact and deleting core rows never fails on a pricing row.

-- D-60: the firm's rate list, a rate per item code and unit from a date.
CREATE TABLE pricing.rates (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    code text NOT NULL CHECK (length(code) BETWEEN 1 AND 200),
    unit text NOT NULL CHECK (length(unit) BETWEEN 1 AND 32),
    -- The unit as matched against a line's (lower case, m2 = m²): an entry and a line match on code and this.
    unit_key text NOT NULL,
    description text NOT NULL DEFAULT '',
    rate numeric(20, 4) NOT NULL CHECK (rate >= 0),
    currency text NOT NULL,
    valid_from date NOT NULL,
    updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (org_id, code, unit_key, valid_from)
);

-- The module's per-org settings (ModuleSettings in openapi-pricing.yaml); no row = the defaults.
CREATE TABLE pricing.settings (
    org_id uuid PRIMARY KEY REFERENCES public.orgs(id) ON DELETE CASCADE,
    settings jsonb NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now()
);
