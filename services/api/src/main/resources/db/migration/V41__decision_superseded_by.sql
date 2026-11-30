-- Review D-25 (LEAD-006): who replaced or cleared an answer, for the question's history (decided_by says who gave it).
-- Rows replaced before this migration have none.
ALTER TABLE decisions ADD COLUMN superseded_by uuid REFERENCES users(id);
ALTER TABLE decisions ADD COLUMN cleared boolean NOT NULL DEFAULT false;
CREATE INDEX decisions_by_question ON decisions (project_id, question_id, decided_at DESC);
