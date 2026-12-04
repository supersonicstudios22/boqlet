-- Review G-107: a run's element links belong to its run, not to each of its lines. The foreign key to
-- run_lines(run_id, line_key) checked every element row with a query on run_lines while the run's lines were
-- still uncommitted, so no statistics knew the run: the planner took the smaller (run_id, sort_index) index and
-- read the whole run's lines for each element (a 50,000-line run with 33,900 links: 95 s instead of 3 s), and a
-- run_lines delete ran one cascade delete per line (7.5 min for 50,000). RunIndex writes the links from the
-- same lines in the same transaction, and every delete of a run's lines deletes its links (Maintenance), so
-- the key to runs keeps what the old one gave: no link outlives its run.
ALTER TABLE run_line_elements DROP CONSTRAINT run_line_elements_run_id_line_key_fkey;
ALTER TABLE run_line_elements ADD CONSTRAINT run_line_elements_run_id_fkey
    FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE;
