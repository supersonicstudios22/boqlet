-- Review D-19: a plan request reaches the operator: the owner's message, and when it was handled (the org's
-- plan changed, or the owner asked for another plan). An org has at most one open request.
ALTER TABLE plan_requests
    ADD COLUMN message text CHECK (message IS NULL OR char_length(message) <= 2000),
    ADD COLUMN handled_at timestamptz;
CREATE INDEX plan_requests_open ON plan_requests (created_at DESC) WHERE handled_at IS NULL;
