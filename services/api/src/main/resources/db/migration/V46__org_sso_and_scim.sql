-- Review D-51 (FM-10): enterprise sign-in per org (OIDC, authorization code with PKCE) and SCIM 2.0 provisioning.
-- docs/architecture/security.md "Enterprise sign-in and provisioning".

-- The email domains an org has claimed, each proven with a DNS TXT record (`_boqlet-verification.<domain>`). A domain
-- may be claimed by several orgs, but verified by one only. SSO sign-in and SCIM provisioning act only on addresses in
-- the org's verified domains.
CREATE TABLE org_domains (
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    domain text NOT NULL CHECK (domain = lower(domain) AND length(domain) <= 253),
    verification_token text NOT NULL,
    verified_at timestamptz,
    created_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, domain)
);
CREATE UNIQUE INDEX org_domains_verified ON org_domains (domain) WHERE verified_at IS NOT NULL;

-- An org's OIDC connection (at most one). The client secret is encrypted with a key derived from the server's signing
-- secret (`identity/sso/SecretBox.java`) and never returned by the API. `enforced`: people in the verified domains
-- can't sign in with a password any more (`403 sso_required`).
CREATE TABLE org_sso_connections (
    org_id uuid PRIMARY KEY REFERENCES orgs (id) ON DELETE CASCADE,
    issuer text NOT NULL,
    client_id text NOT NULL,
    client_secret text NOT NULL,
    default_role text NOT NULL DEFAULT 'member' CHECK (default_role IN ('admin', 'library_editor', 'member')),
    enabled boolean NOT NULL DEFAULT false,
    enforced boolean NOT NULL DEFAULT false,
    created_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- A sign-in in progress: what the authorization request sent (state, nonce, PKCE verifier), bound to the browser that
-- started it (the hash of an HttpOnly cookie). Ten minutes to come back; `user_id` is set once the identity provider's
-- answer was checked, so a takeover retry (P22) doesn't need the one-time code again.
CREATE TABLE sso_sign_ins (
    state_hash text PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    browser_hash text NOT NULL,
    nonce text NOT NULL,
    code_verifier text NOT NULL,
    return_to text NOT NULL,
    user_id uuid REFERENCES users (id),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sso_sign_ins_expiry ON sso_sign_ins (expires_at);

-- The identity provider's account (issuer and subject) behind a boqlet account, written at its first SSO sign-in.
CREATE TABLE sso_identities (
    issuer text NOT NULL,
    subject text NOT NULL,
    user_id uuid NOT NULL REFERENCES users (id),
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_sign_in_at timestamptz,
    PRIMARY KEY (issuer, subject)
);
CREATE INDEX sso_identities_user ON sso_identities (user_id);

-- An org's SCIM bearer token: shown once, only its sha256 kept; one active token per org (a new one revokes the last).
CREATE TABLE org_scim_tokens (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    created_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz,
    revoked_at timestamptz
);
CREATE UNIQUE INDEX org_scim_tokens_active ON org_scim_tokens (org_id) WHERE revoked_at IS NULL;

-- What SCIM knows of a person in an org: the identity provider's `externalId`, and whether it deactivated
-- (`active = false`) or deleted (`deleted_at`) them. Deprovisioning removes the membership; the account, this row and
-- the audit history stay, and SSO sign-in doesn't add them back until SCIM activates them again.
CREATE TABLE org_scim_users (
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users (id),
    external_id text,
    active boolean NOT NULL DEFAULT true,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, user_id)
);

-- A SCIM group is a team (D-31); the identity provider's `externalId` for it.
ALTER TABLE teams ADD COLUMN scim_external_id text;
