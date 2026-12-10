-- Review D-27 (LEAD-008): with the org setting "Library changes need approval" on, a company preset's draft is
-- submitted with its change note and another owner, admin or library editor approves it (which publishes it) or sends
-- it back. The published version keeps who submitted it.
ALTER TABLE preset_versions ADD COLUMN submitted_by uuid REFERENCES users(id);
ALTER TABLE preset_versions ADD COLUMN submitted_at timestamptz;
