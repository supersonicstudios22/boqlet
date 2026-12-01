-- Review E-25: a platform admin who won't act on a plan request closes it with a reason the owner sees on the
-- billing page (the request is then handled, `handled_at`); the owner can ask again. A request handled by a
-- plan change has no reason.
ALTER TABLE plan_requests
    ADD COLUMN closed_reason text CHECK (closed_reason IS NULL OR char_length(closed_reason) BETWEEN 1 AND 2000),
    ADD COLUMN closed_by uuid REFERENCES users(id) ON DELETE SET NULL;
