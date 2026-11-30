-- Review D-47: a second factor for sign-in (TOTP, RFC 6238) with one-time recovery codes.
-- `secret` is the base32 TOTP key, kept server-side only; `confirmed_at` is set once the person has proved they hold it
-- (until then the factor is not required); `last_step` refuses a code's reuse; `recovery_hashes` are SHA-256 hashes of
-- the unused recovery codes.
CREATE TABLE user_mfa (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    secret text NOT NULL,
    confirmed_at timestamptz,
    last_step bigint NOT NULL DEFAULT 0,
    recovery_hashes text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
