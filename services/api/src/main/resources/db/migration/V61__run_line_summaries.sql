-- Review G-060: each run line's trace is stored once. Until now a line was stored as its JSON (`line`, the engine's
-- line, its whole trace included: 4.8 KB for a Duplex line) and as its view (V18, TF-179: the same line as the API
-- writes it, 4.5 KB, the trace again), about 480 MB for a 50,000-line Duplex run. But a `/lines` page sends each line
-- with its trace summarised (review B-18: the formula, the source line, each element's guid, quantity and model), which
-- it built from `line` on every read; only `include=trace` sent the view.
--
-- `summary` is the line as a page sends it (RunLine with its trace summarised and a placeholder for its place in the
-- run), written when the run is indexed; the view is no longer written. A page sends the summary as stored; the
-- line's detail, `include=trace`, the exports, diffs, shares and the pricing module read `line`, as before.
--
-- No rewrite: rows indexed before keep their view and no summary, and are read as before (the page builds the summary
-- from `line`, `include=trace` sends the view); a run's rows are written anew when it is indexed again (after
-- Maintenance pruned the index of a run no version or share shows). The previous image keeps working on rows this one
-- writes: it never reads `summary`, and a NULL view is read from `line`.
ALTER TABLE run_lines ADD COLUMN summary text;

DO $$
BEGIN
    ALTER TABLE run_lines ALTER COLUMN summary SET COMPRESSION lz4;
EXCEPTION WHEN feature_not_supported THEN
    RAISE NOTICE 'lz4 is not available: run_lines.summary keeps pglz';
END
$$;
