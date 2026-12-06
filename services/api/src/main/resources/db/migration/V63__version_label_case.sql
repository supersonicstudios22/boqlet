-- QA BUG-077 (BR-26): a version label is used once per BoQ whatever its letter case ("c" beside "C" reads as one
-- version on paper and in Excel). The API compares labels without case; this index backs it against a race.
--
-- Versions saved before this may already differ only by case (or be equal). They are saved versions: their label is
-- on issued workbooks and in the audit, so it is not rewritten. In each such group the first version (the lowest
-- number) stays in the index, and the later ones are marked and left out of it: the migration never fails on
-- existing data, and a new "c" still collides with the first "C". The API clears the mark when a version is saved
-- under a label that is free.
ALTER TABLE boq_revisions ADD COLUMN label_case_duplicate boolean NOT NULL DEFAULT false;

UPDATE boq_revisions later SET label_case_duplicate = true
WHERE EXISTS (SELECT 1 FROM boq_revisions first
              WHERE first.boq_id = later.boq_id AND lower(first.label) = lower(later.label) AND first.number < later.number);

CREATE UNIQUE INDEX boq_revision_label_once ON boq_revisions (boq_id, lower(label)) WHERE NOT label_case_duplicate;
