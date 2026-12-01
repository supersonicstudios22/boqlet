-- Review D-57: the admin console's operations pieces.

-- Email bounces: an email the SMTP server refused for good at send time (a 5xx reply, an invalid
-- address) is not retried; when and why are kept on its outbox row, and the health page counts them.
ALTER TABLE email_outbox
    ADD COLUMN bounced_at timestamptz,
    ADD COLUMN bounce text CHECK (bounce IS NULL OR char_length(bounce) <= 200);
CREATE INDEX email_outbox_bounced ON email_outbox (bounced_at) WHERE bounced_at IS NOT NULL;

-- Named links to the ops dashboards (logs, metrics, status page), shown on the health page.
ALTER TABLE platform_settings
    ADD COLUMN ops_links jsonb NOT NULL DEFAULT '[]'
        CHECK (jsonb_typeof(ops_links) = 'array' AND jsonb_array_length(ops_links) <= 10);

-- The support inbox: messages from the in-app support form, with the sender's account and, when they
-- chose one, their org. The platform admin answers by email and marks a message handled.
CREATE TABLE support_messages (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    org_id uuid REFERENCES orgs(id) ON DELETE SET NULL,
    subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
    page text CHECK (page IS NULL OR char_length(page) <= 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    handled_at timestamptz,
    handled_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX support_messages_newest ON support_messages (created_at DESC, id);

-- Announcements every signed-in person sees in the app shell from starts_at until ends_at, until they
-- dismiss one (on every device).
CREATE TABLE announcements (
    id uuid PRIMARY KEY,
    text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
    link text CHECK (link IS NULL OR char_length(link) <= 2000),
    level text NOT NULL CHECK (level IN ('info', 'warning', 'critical')),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    created_by uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);
CREATE INDEX announcements_running ON announcements (ends_at, starts_at);

CREATE TABLE announcement_dismissals (
    announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    dismissed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (announcement_id, user_id)
);
