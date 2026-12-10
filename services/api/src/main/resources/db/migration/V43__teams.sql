-- Review D-31 (LEAD-014, FM-101): org teams with a default project role, so a lead staffs a project with a team, many
-- people at once or another project's members, and an invitation can name the projects the person joins.
-- A team's role is a default: a person already on a project keeps their role there.
CREATE TABLE teams (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs (id) ON DELETE CASCADE,
    name text NOT NULL,
    default_role text NOT NULL CHECK (default_role IN ('lead', 'estimator', 'approver', 'viewer')),
    created_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX teams_org_name ON teams (org_id, lower(name));

-- A member leaving the org leaves its teams (the membership's cascade), as they leave its projects.
CREATE TABLE team_members (
    org_id uuid NOT NULL,
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id),
    FOREIGN KEY (org_id, team_id) REFERENCES teams (org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, user_id) REFERENCES memberships (org_id, user_id) ON DELETE CASCADE
);
CREATE INDEX team_members_user ON team_members (org_id, user_id);

-- The projects an invitation adds the person to when they accept: [{projectId, role}]. Projects archived or deleted
-- by then are skipped.
ALTER TABLE org_invitations ADD COLUMN projects jsonb NOT NULL DEFAULT '[]';
