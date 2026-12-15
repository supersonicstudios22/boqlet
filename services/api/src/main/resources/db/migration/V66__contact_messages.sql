-- The public site's contact form: a message from anyone (no account), for the operator, who is emailed a copy
-- (Reply-To the sender) and reads it in Admin > Support. Deleted 12 months after it was sent (ContactMessages).
-- The sender's address (IP) is not kept; `human_check` says whether the human check was off, passed, or skipped
-- because its provider couldn't be reached.
CREATE TABLE contact_messages (
    id uuid PRIMARY KEY,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
    company text CHECK (company IS NULL OR char_length(company) BETWEEN 1 AND 200),
    country text CHECK (country IS NULL OR char_length(country) BETWEEN 1 AND 100),
    topic text NOT NULL CHECK (topic IN ('demo', 'pricing', 'pilot', 'partnership', 'support', 'other')),
    message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 5000),
    locale text CHECK (locale IS NULL OR char_length(locale) <= 35),
    page text CHECK (page IS NULL OR char_length(page) <= 500),
    attribution jsonb CHECK (attribution IS NULL OR jsonb_typeof(attribution) = 'object'),
    consented_at timestamptz NOT NULL,
    human_check text NOT NULL CHECK (human_check IN ('off', 'passed', 'unavailable')),
    created_at timestamptz NOT NULL DEFAULT now(),
    handled_at timestamptz,
    handled_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX contact_messages_newest ON contact_messages (created_at DESC, id);

-- Sign-up attribution without cookies: the sign-up page's own utm_* and ref query values, kept with the emailed
-- link until the password is set, then on the account it made (shown to the platform admin; the funnel's sources).
ALTER TABLE native_setup_links
    ADD COLUMN attribution jsonb CHECK (attribution IS NULL OR jsonb_typeof(attribution) = 'object');
ALTER TABLE users
    ADD COLUMN signup_attribution jsonb CHECK (signup_attribution IS NULL OR jsonb_typeof(signup_attribution) = 'object');
