-- Review D-17 (PRD-004, FM-54): after a downgrade, the active projects beyond the plan's activeProjects
-- are archived by the plan: status 'archived' (so every write check that keeps an archived project
-- read-only keeps these read-only too, and they no longer count as active) with plan_locked_at set, so
-- an upgrade, or the owner when the plan has room, makes them writable again. Nothing is deleted (P57).
-- An older image reads them as archived projects, which they are.
ALTER TABLE projects ADD COLUMN plan_locked_at timestamptz;
CREATE INDEX projects_plan_locked ON projects (org_id) WHERE plan_locked_at IS NOT NULL;
