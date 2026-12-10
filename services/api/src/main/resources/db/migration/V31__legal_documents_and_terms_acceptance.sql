-- Review D-10: the terms of use and the privacy notice are texts the platform admin publishes
-- (owner-supplied Markdown; none published = a placeholder page), each publish a new version; an
-- account records which terms version it accepted and when.

CREATE TABLE legal_documents (
    kind text NOT NULL CHECK (kind IN ('terms', 'privacy')),
    version integer NOT NULL CHECK (version >= 1),
    body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 200000),
    published_at timestamptz NOT NULL DEFAULT now(),
    published_by uuid REFERENCES users (id),
    PRIMARY KEY (kind, version)
);

ALTER TABLE users
    ADD COLUMN terms_version integer CHECK (terms_version >= 0),
    ADD COLUMN terms_accepted_at timestamptz;
