-- D-62 (F17): vendors. A vendor is a person with a boqlet account (core `users`, signed in with the core's native
-- auth and sessions) and a vendor profile here; a firm links them by invitation. The module's own schema and Flyway
-- location (V1__rate_list.sql); keys only from `pricing` to core tables.

-- The vendor account kind (P28): who the person is as a vendor. Free, never a seat; one person can also be an org member.
CREATE TABLE pricing.vendor_profiles (
    user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    company text NOT NULL CHECK (length(company) BETWEEN 1 AND 200),
    trades text[] NOT NULL DEFAULT '{}',
    phone text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- A vendor in one org's directory: invited -> active -> removed (state-machines.md). Each org sees only its own links
-- (BR-55). The invitation token is never stored: its SHA-256 is, and the email derives it again from the nonce.
CREATE TABLE pricing.vendor_links (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
    email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
    company_name text NOT NULL CHECK (length(company_name) BETWEEN 1 AND 200),
    contact_name text NOT NULL DEFAULT '',
    trades text[] NOT NULL DEFAULT '{}',
    status text NOT NULL CHECK (status IN ('invited', 'active', 'removed')),
    vendor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
    token_hash text UNIQUE,
    invite_nonce uuid,
    expires_at timestamptz,
    -- The one price list the vendor shows this firm (F17 "Shared price list"); none until the vendor chooses.
    shared_pricebook_id uuid,
    shared_since timestamptz,
    invited_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
    invited_at timestamptz NOT NULL DEFAULT now(),
    accepted_at timestamptz,
    removed_at timestamptz,
    -- Who ended it: the firm ('org') or the vendor ('vendor', "Leave").
    removed_by text CHECK (removed_by IN ('org', 'vendor')),
    last_activity_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX vendor_links_live_email ON pricing.vendor_links(org_id, email) WHERE status <> 'removed';
CREATE UNIQUE INDEX vendor_links_live_vendor ON pricing.vendor_links(org_id, vendor_user_id)
    WHERE status <> 'removed' AND vendor_user_id IS NOT NULL;
CREATE INDEX vendor_links_by_vendor ON pricing.vendor_links(vendor_user_id);

-- Pricebooks belong to an org or to a vendor (F20 §1, F17): exactly one owner.
ALTER TABLE pricing.pricebooks ALTER COLUMN org_id DROP NOT NULL;
ALTER TABLE pricing.pricebooks ADD COLUMN vendor_user_id uuid REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE pricing.pricebooks ADD CONSTRAINT pricebooks_one_owner CHECK ((org_id IS NULL) <> (vendor_user_id IS NULL));
CREATE INDEX pricebooks_by_vendor ON pricing.pricebooks(vendor_user_id);
ALTER TABLE pricing.vendor_links ADD CONSTRAINT vendor_links_shared_pricebook
    FOREIGN KEY (shared_pricebook_id) REFERENCES pricing.pricebooks(id) ON DELETE SET NULL;

-- Remembered matches: the firm's (vendor_user_id null, as before) and a vendor's own, per firm (F11 "this vendor, this
-- firm"). A firm never reads a vendor's, nor a vendor a firm's.
ALTER TABLE pricing.price_matches ADD COLUMN vendor_user_id uuid REFERENCES public.users(id) ON DELETE CASCADE;
-- V2's unique key (its generated name is truncated to 63 characters, so it is looked up).
DO $$
DECLARE unique_key text;
BEGIN
    SELECT conname INTO unique_key FROM pg_constraint WHERE conrelid = 'pricing.price_matches'::regclass AND contype = 'u';
    EXECUTE format('ALTER TABLE pricing.price_matches DROP CONSTRAINT %I', unique_key);
END $$;
CREATE UNIQUE INDEX price_matches_firm ON pricing.price_matches(org_id, classification_id, item_code, text_key, unit_key)
    WHERE vendor_user_id IS NULL;
CREATE UNIQUE INDEX price_matches_vendor ON pricing.price_matches(vendor_user_id, org_id, classification_id, item_code, text_key, unit_key)
    WHERE vendor_user_id IS NOT NULL;
