-- Review E-38 (N-96): which team staffed a project member. D177: a team's later changes don't follow into projects,
-- so this is where the person came from, not a link that syncs. While the team exists its current name is shown;
-- when it is deleted (by an admin or by SCIM) its last name is kept here, so the member still says where they came from.
ALTER TABLE project_members
    ADD COLUMN via_team_id uuid REFERENCES teams (id) ON DELETE SET NULL,
    ADD COLUMN via_team_name text;

CREATE FUNCTION keep_via_team_name() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE project_members SET via_team_name = OLD.name WHERE via_team_id = OLD.id;
    RETURN OLD;
END;
$$;

CREATE TRIGGER teams_keep_via_team_name BEFORE DELETE ON teams FOR EACH ROW EXECUTE FUNCTION keep_via_team_name();
