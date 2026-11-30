-- Review D-24 (LEAD-003): answers compared across an org's projects, and proposals to take a project's answer
-- for the firm. A name answer accepted goes into a company dictionary; any other answer accepted becomes the firm's
-- answer to that question (the latest accepted proposal), shown when it is asked in any project.
CREATE INDEX decisions_current_by_question ON decisions (question_id) WHERE superseded_at IS NULL;

CREATE TABLE decision_proposals (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    -- the firm's answer outlives the project and the decision it came from
    project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
    decision_id uuid REFERENCES decisions(id) ON DELETE SET NULL,
    question_id text NOT NULL,
    kind text NOT NULL,
    answer jsonb NOT NULL,
    question jsonb,
    note text,
    proposed_by uuid NOT NULL REFERENCES users(id),
    proposed_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined')),
    decided_by uuid REFERENCES users(id),
    decided_at timestamptz,
    reason text,
    preset_version_id uuid REFERENCES preset_versions(id)
);
CREATE UNIQUE INDEX decision_proposal_one_open ON decision_proposals (decision_id) WHERE status = 'open';
CREATE INDEX decision_proposals_by_org ON decision_proposals (org_id, status, proposed_at DESC);
CREATE INDEX decision_proposals_firm ON decision_proposals (org_id, question_id, decided_at DESC) WHERE status = 'accepted';
