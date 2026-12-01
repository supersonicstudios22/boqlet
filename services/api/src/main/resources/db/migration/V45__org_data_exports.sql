-- Review D-48: an organisation's data export, written by the API itself (not the engine worker) in the
-- background. A row is its job: `queued` until an instance claims it, `running` with a heartbeat while the zip
-- is written (a stale heartbeat puts it back in the queue, at most three attempts), then `succeeded` with the
-- zip's storage key or `failed` with the error; `expired` once the file was removed after 7 days.
CREATE TABLE org_data_exports (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'expired')),
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    heartbeat_at timestamptz,
    finished_at timestamptz,
    expires_at timestamptz,
    attempts integer NOT NULL DEFAULT 0,
    storage_key text,
    file_name text,
    size_bytes bigint,
    files integer,
    error jsonb
);
CREATE INDEX org_data_exports_by_org ON org_data_exports (org_id, created_at DESC);
CREATE INDEX org_data_exports_pending ON org_data_exports (status, created_at) WHERE status IN ('queued', 'running');
-- One export in progress per organisation.
CREATE UNIQUE INDEX org_data_exports_one_active ON org_data_exports (org_id) WHERE status IN ('queued', 'running');
