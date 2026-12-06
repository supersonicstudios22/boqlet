-- QA BUG-001, D314: the event journal's ordering lock is taken when the transaction commits, not when it emits.
--
-- A stream resumes from the highest `seq` it has sent (`Last-Event-ID`), so `realtime_events.seq` must follow commit
-- order: an event numbered below one already sent would never be delivered. V8's `boq_event()` got that by taking one
-- platform-wide advisory lock at the first event and keeping it to the end of the caller's transaction, so every
-- transaction that emitted an event (an audited write, a job's progress, a sign-in's session change) ran one at a
-- time: a 5,000-row line import held every org's writes for minutes.
--
-- Now `boq_event()` only notes the event in `realtime_outbox`. A deferred constraint trigger on that table fires when
-- the transaction commits: it takes the same lock, writes the event to `realtime_events` (its `seq` is assigned
-- there, under the lock) and removes the note. The lock is held for the rest of the commit only, so `seq` still
-- follows commit order, and a transaction holds nobody up while it works. Events of one transaction keep the order
-- they were emitted in (deferred triggers fire in the order their rows were inserted). `created_at` is the time of
-- publishing, so the five-minute replay window counts from when an event could first be read.
--
-- `realtime_outbox` is empty outside a committing transaction. The publishing function is SECURITY DEFINER with a
-- fixed search path, like the queue functions (V12) whose callers reach it through the jobs trigger.

CREATE TABLE realtime_outbox (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id uuid,
    project_id uuid,
    user_id uuid,
    session_id uuid,
    event_type text NOT NULL,
    data jsonb NOT NULL,
    -- as realtime_events': refused when the event is emitted, not when its transaction commits
    CHECK (org_id IS NOT NULL OR project_id IS NOT NULL OR user_id IS NOT NULL OR session_id IS NOT NULL)
);

CREATE FUNCTION publish_boq_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog, pg_temp AS $$
BEGIN
    -- Commit ordering matters because clients resume using a maximum sequence.
    PERFORM pg_advisory_xact_lock(384214905);
    INSERT INTO public.realtime_events (org_id, project_id, user_id, session_id, event_type, data, created_at)
        VALUES (NEW.org_id, NEW.project_id, NEW.user_id, NEW.session_id, NEW.event_type, NEW.data, clock_timestamp());
    DELETE FROM public.realtime_outbox WHERE id = NEW.id;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION publish_boq_event() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER realtime_outbox_publish AFTER INSERT ON realtime_outbox
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION publish_boq_event();

CREATE OR REPLACE FUNCTION boq_event(org uuid, project uuid, recipient uuid, session uuid, name text, body jsonb)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO public.realtime_outbox (org_id, project_id, user_id, session_id, event_type, data)
        VALUES (org, project, recipient, session, name, body);
    PERFORM pg_notify('boqlet_events', 'ready');
END
$$;
