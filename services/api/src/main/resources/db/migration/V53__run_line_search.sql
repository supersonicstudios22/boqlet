-- Review E-31: the command palette finds lines by their description, codes and code titles. One short lowercased
-- text per line, computed when the line is written, so a search reads it instead of each line's JSON (a 25,000-line
-- run's JSON took seconds to read, review B-19). Stored and generated: rows indexed before this migration get it too,
-- and an earlier image's COPY (which names its columns) keeps working. Rewrites run_lines once.
ALTER TABLE run_lines ADD COLUMN search text GENERATED ALWAYS AS (
    lower(coalesce(line->>'description', '')
          || ' ' || jsonb_path_query_array(line, '$.codes.*.code')::text
          || ' ' || jsonb_path_query_array(line, '$.codes.*.title')::text)) STORED;
