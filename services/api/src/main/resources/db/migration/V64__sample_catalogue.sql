-- P70: sample projects from the public catalogue (samples/catalogue.json). A sample's files are fetched from their
-- source in the background, so its model version is unknown until then; the row says which entry it is, whether
-- its files are in, and why the last fetch failed. Earlier samples are the bundled Duplex, already in (the
-- defaults); the API sets both columns on every new row.
ALTER TABLE sample_projects ALTER COLUMN model_version_id DROP NOT NULL;
ALTER TABLE sample_projects ADD COLUMN catalogue_id text NOT NULL DEFAULT 'duplex';
ALTER TABLE sample_projects ADD COLUMN fetched boolean NOT NULL DEFAULT true;
ALTER TABLE sample_projects ADD COLUMN fetch_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE sample_projects ADD COLUMN fetch_error text;
CREATE INDEX sample_projects_unfetched ON sample_projects (available_at) WHERE NOT fetched;
