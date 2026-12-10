-- Review C-39 (DEC-51): a failed job can be taken off its starter's "Needs you" list. The job, its error
-- and the audit stay; only the list leaves it out.
ALTER TABLE jobs ADD COLUMN dismissed_at timestamptz;
