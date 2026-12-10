-- Review D-13: the takeover question names where the other session is (the browser and system from its
-- User-Agent, no IP geolocation), and the idle expiry is a platform setting an org may shorten.

ALTER TABLE sessions
    ADD COLUMN browser text CHECK (char_length(browser) <= 40),
    ADD COLUMN os text CHECK (char_length(os) <= 40);

-- 12 hours was the hard-coded expiry; bounds: 15 minutes to 7 days.
ALTER TABLE platform_settings
    ADD COLUMN session_idle_minutes integer NOT NULL DEFAULT 720 CHECK (session_idle_minutes BETWEEN 15 AND 10080);

-- How long an account's session may stay idle: the platform's setting, or the shortest
-- `sessionIdleMinutes` of the orgs the account belongs to when that is shorter (an org can only
-- shorten it). Every query that decides whether a session is still active uses this one definition.
CREATE FUNCTION session_idle(account uuid) RETURNS interval LANGUAGE sql STABLE AS $$
    SELECT make_interval(mins => LEAST(p.session_idle_minutes, COALESCE((
        SELECT min((o.settings ->> 'sessionIdleMinutes')::numeric)::integer
        FROM memberships m JOIN orgs o ON o.id = m.org_id
        WHERE m.user_id = account AND jsonb_typeof(o.settings -> 'sessionIdleMinutes') = 'number'
    ), p.session_idle_minutes)))
    FROM platform_settings p
$$;
