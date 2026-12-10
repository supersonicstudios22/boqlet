-- Review D-50: engine workers hold no storage credentials. A queued job of the PostgreSQL transport carries the
-- signed storage URLs of its next attempt (Jobs.java, StorageGrants.java), and queue_claim hands them to the worker
-- with the envelope (`storage`). A job whose grant is for that attempt waits while the grant is past its claim
-- window (the API signs it again within seconds, Jobs.refreshQueueGrants). A job without one, or with one for
-- another attempt (re-queued by an API from before this migration, after a rollback), goes out without URLs, as
-- before: a worker with its own storage runs it, one without fails it as retryable and the API signs the retry.
ALTER TABLE jobs ADD COLUMN worker_grant jsonb;
ALTER TABLE jobs ADD COLUMN worker_grant_until timestamptz;

-- CREATE OR REPLACE keeps the function's owner and its EXECUTE grant to the worker role (ops/pilot/queue-grants.sql).
CREATE OR REPLACE FUNCTION queue_claim(worker uuid, requested_pool text, job_types text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $$
DECLARE claimed public.jobs%ROWTYPE;
BEGIN
    UPDATE public.jobs SET status = 'running', attempts = attempts + 1, worker_id = worker,
        heartbeat_at = now(), started_at = now(), error = NULL, progress = NULL, worker_announced = false
    WHERE id = (SELECT id FROM public.jobs WHERE status = 'queued' AND transport = 'postgres'
                AND pool = requested_pool AND type = ANY(job_types) AND available_at <= now() AND NOT cancel_requested
                AND (worker_grant IS NULL OR worker_grant_until > now()
                     OR (worker_grant->>'attempt')::int IS DISTINCT FROM attempts + 1)
                ORDER BY priority, available_at, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING * INTO claimed;
    IF NOT FOUND THEN RETURN NULL; END IF;
    PERFORM pg_notify('job_finished', claimed.id::text);
    RETURN jsonb_build_object('jobId', claimed.id, 'type', claimed.type, 'orgId', claimed.org_id,
        'input', claimed.input, 'outputPrefix', rtrim(claimed.output_prefix, '/') || '/attempt-' || claimed.attempts || '/',
        'attempt', claimed.attempts, 'contract', claimed.contract_version,
        'storage', CASE WHEN (claimed.worker_grant->>'attempt')::int = claimed.attempts THEN claimed.worker_grant END);
END
$$;
