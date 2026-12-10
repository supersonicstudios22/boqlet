-- Reviews D-06b/D-07: answers of outside services for a name, cached per source and name (bSDD: 30 days).
-- Only names are stored, no project data.
CREATE TABLE name_lookups (
    source text NOT NULL CHECK (source IN ('bsdd')),
    query text NOT NULL CHECK (char_length(query) BETWEEN 1 AND 500),
    result jsonb NOT NULL,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (source, query)
);
