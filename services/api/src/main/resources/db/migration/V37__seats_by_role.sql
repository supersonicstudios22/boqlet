-- Review D-20 (LEAD-011, DEC-55): a plan may let viewers and approvers use no seat, as two plan
-- features (`viewerSeatsFree`, `approverSeatsFree`; absent = false). One function counts an org's
-- seats for the API (EntitlementService.seats) and the admin console (admin_org_rows):
--   neither on: every membership and every pending, unexpired invitation (as before);
--   either on:  owners, admins and library editors; members who hold a project role that isn't free
--               (the sample project doesn't count); pending invitations other than as a member, since a
--               new member holds no project role yet.
CREATE FUNCTION org_seats(target uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
    WITH free AS (
        SELECT array_remove(ARRAY[
            CASE WHEN (p.entitlements || s.overrides) -> 'viewerSeatsFree' = 'true'::jsonb THEN 'viewer' END,
            CASE WHEN (p.entitlements || s.overrides) -> 'approverSeatsFree' = 'true'::jsonb THEN 'approver' END
        ], NULL) AS roles
        FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.org_id = target
    )
    SELECT CASE WHEN cardinality(free.roles) = 0 THEN
            (SELECT count(*) FROM memberships m WHERE m.org_id = target)
          + (SELECT count(*) FROM org_invitations i WHERE i.org_id = target AND i.status = 'pending' AND i.expires_at > now())
        ELSE
            (SELECT count(*) FROM memberships m WHERE m.org_id = target AND (m.role <> 'member' OR EXISTS (
                SELECT 1 FROM project_members pm JOIN projects r ON r.id = pm.project_id
                WHERE pm.org_id = target AND pm.user_id = m.user_id AND NOT r.sample AND pm.role <> ALL (free.roles))))
          + (SELECT count(*) FROM org_invitations i WHERE i.org_id = target AND i.status = 'pending' AND i.expires_at > now()
                AND i.role <> 'member')
        END
    FROM free
$$;

-- The admin console's org rows (V16), with only the seats expression changed.
CREATE OR REPLACE VIEW admin_org_rows AS
SELECT o.id, o.name, o.slug, o.settings->>'country' AS country, o.status, o.tags, o.created_at,
    s.plan_id, s.status AS subscription_status, s.trial_ends_at,
    p.entitlements || s.overrides AS entitlements,
    owner.email AS owner_email, owner.signed_up, o.created_at AS org_at,
    greatest(o.updated_at, (SELECT max(a.created_at) FROM audit_events a WHERE a.org_id = o.id)) AS activity_at,
    org_seats(o.id) AS seats,
    (SELECT count(*) FROM projects r WHERE r.org_id = o.id AND r.status = 'active' AND NOT r.sample) AS active_projects,
    (SELECT round(coalesce(sum(u.duration_ms), 0) / 60000.0, 2)
      FROM usage_events u WHERE u.org_id = o.id AND u.at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
        AND u.at < (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC') AS processing_minutes,
    (SELECT count(*) FROM limit_events l WHERE l.org_id = o.id AND l.at >= now() - interval '30 days') AS limit_hits,
    x.setup_at, x.model_at, x.boq_at, x.saved_at, x.shared_at
FROM orgs o JOIN subscriptions s ON s.org_id = o.id JOIN plans p ON p.id = s.plan_id
LEFT JOIN admin_org_milestones x ON x.org_id = o.id
LEFT JOIN LATERAL (
    SELECT u.email, u.created_at AS signed_up FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.org_id = o.id AND m.role = 'owner' ORDER BY m.created_at, m.user_id LIMIT 1
) owner ON true
WHERE o.status <> 'deleting';
