-- Review G-059: what indexing a run of real lines costs the database. A 50,000-line run of Duplex-shaped lines writes
-- 385,164 element links and about 480 MB of JSON (each line's JSON, 4.8 KB, and its view, 4.5 KB, both with the trace).
--
-- 1. The links' foreign key to runs (V58) checked each link with a query on runs: 9 of the 12 s of CPU the links' COPY
--    took (the 3 indexes and the rows themselves 3 s). The key's one job is ON DELETE CASCADE: no link outlives its
--    run. A trigger on runs does that job once per deleted run instead of a check per written link. RunIndex writes a
--    run's links only while it holds the run's row (ensure's FOR NO KEY UPDATE, which a DELETE of the run waits for)
--    and Maintenance deletes a pruned run's links itself, so nothing writes links for a run that is gone.
-- 2. A line's JSON and its view are compressed with lz4 instead of pglz: about a fifth less CPU for the run_lines
--    COPY, and faster to read back (a page sends the view, a line's detail reads the line). New rows only: rows
--    written before keep pglz and read as before. Guarded, for a server built without lz4 (the images used here,
--    postgres:16-alpine, have it).
CREATE FUNCTION delete_run_line_elements() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM run_line_elements WHERE run_id = OLD.id;
    RETURN OLD;
END;
$$;
CREATE TRIGGER runs_delete_line_elements AFTER DELETE ON runs FOR EACH ROW EXECUTE FUNCTION delete_run_line_elements();
ALTER TABLE run_line_elements DROP CONSTRAINT run_line_elements_run_id_fkey;

DO $$
BEGIN
    ALTER TABLE run_lines ALTER COLUMN line SET COMPRESSION lz4, ALTER COLUMN view SET COMPRESSION lz4;
EXCEPTION WHEN feature_not_supported THEN
    RAISE NOTICE 'lz4 is not available: run_lines keeps pglz';
END
$$;
