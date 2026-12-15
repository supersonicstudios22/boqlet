-- The free, public IFC quantity readiness check (readiness/ReadinessChecks.java): a visitor without an account
-- uploads one IFC file and gets a report on how ready the model is for quantity takeoff. A check belongs to no
-- organisation and no user: its engine job is a `jobs` row without either, and the check, its job, its file and its
-- report are deleted one hour after it ends (and within a day whatever happens).

-- A readiness job has no organisation, project or starter; every other job keeps all of them.
ALTER TABLE jobs ALTER COLUMN org_id DROP NOT NULL;
ALTER TABLE jobs ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE jobs ADD CONSTRAINT jobs_owner CHECK (
    CASE WHEN type = 'readiness' THEN org_id IS NULL AND project_id IS NULL AND created_by IS NULL
         ELSE org_id IS NOT NULL AND created_by IS NOT NULL END);

CREATE TABLE readiness_checks (
    id uuid PRIMARY KEY,
    -- SHA-256 of the check's unguessable handle (the URL's token); the handle itself is never stored.
    token_hash text NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'awaiting_upload'
        CHECK (status IN ('awaiting_upload', 'queued', 'processing', 'succeeded', 'failed')),
    file_name text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    job_id uuid REFERENCES jobs(id) ON DELETE SET NULL,
    report jsonb,
    error jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    uploaded_at timestamptz,
    finished_at timestamptz
);
CREATE INDEX readiness_checks_waiting ON readiness_checks (uploaded_at, id) WHERE status = 'queued' AND job_id IS NULL;
CREATE INDEX readiness_checks_created ON readiness_checks (created_at);
CREATE INDEX readiness_checks_finished ON readiness_checks (finished_at) WHERE finished_at IS NOT NULL;

-- A job without an organisation (a readiness check's) has nobody to tell over the event stream: no `job.progress` or
-- `job.finished` event (realtime_events needs a recipient), only the wake-up the API's ingestion listens for.
CREATE OR REPLACE FUNCTION on_job_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE message jsonb;
BEGIN
    message := jsonb_strip_nulls(jsonb_build_object('jobId', NEW.id, 'type', NEW.type,
        'subjectType', NEW.subject_type, 'subjectId', NEW.subject_id, 'projectId', NEW.project_id));
    IF NEW.status IN ('succeeded','failed','cancelled') AND OLD.status IS DISTINCT FROM NEW.status THEN
        IF NEW.org_id IS NOT NULL THEN
            PERFORM public.boq_event(NEW.org_id, NEW.project_id, NULL, NULL, 'job.finished',
                message || jsonb_strip_nulls(jsonb_build_object('status', NEW.status, 'error', NEW.error)));
        END IF;
        PERFORM pg_notify('job_finished', NEW.id::text);
    ELSIF NEW.progress IS NOT NULL AND OLD.progress IS DISTINCT FROM NEW.progress AND NEW.org_id IS NOT NULL THEN
        PERFORM public.boq_event(NEW.org_id, NEW.project_id, NULL, NULL, 'job.progress', message || NEW.progress);
    END IF;
    RETURN NEW;
END
$$;
