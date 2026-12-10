-- Review G-052: the narrow data the server-grouped sheet's whole-run reads need, stored beside each line. A line's JSON
-- is about 4.6 KB (1.5 KB compressed, kept out of line), nearly all of it its trace; the groups, a search, a group's
-- section and the position numbers read every line of the run, so each such read of a 50,000-line run decompressed
-- about 230 MB (2-3 s). `head` is the line without its trace (about 0.8 KB), STORAGE MAIN so it stays in the row,
-- uncompressed, while the line and its view move out; `find` is the lowercased text a search looks in (description,
-- each code's code, title and item text, the arrays in their JSON text): a quick test before the exact one, which reads
-- the head. Both stored and generated, as V53's `search`: rows indexed before this migration get them too, and an
-- earlier image's COPY (which names its columns) keeps working. Rewrites run_lines once.
ALTER TABLE run_lines
    ADD COLUMN head jsonb STORAGE MAIN GENERATED ALWAYS AS (line - 'trace') STORED,
    ADD COLUMN find text STORAGE MAIN GENERATED ALWAYS AS (
        lower(coalesce(line->>'description', '')
              || ' ' || jsonb_path_query_array(line, '$.codes.*.code')::text
              || ' ' || jsonb_path_query_array(line, '$.codes.*.title')::text
              || ' ' || jsonb_path_query_array(line, '$.codes.*.text')::text)) STORED;
