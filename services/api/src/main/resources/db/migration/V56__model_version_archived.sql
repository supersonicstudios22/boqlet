-- Review E-26 (F03 §8): an archived model version is hidden from the version pickers; the BoQs that use it keep it
-- and still open. A model's latest version is never archived (the API refuses it).
ALTER TABLE model_versions ADD COLUMN archived_at timestamptz;
