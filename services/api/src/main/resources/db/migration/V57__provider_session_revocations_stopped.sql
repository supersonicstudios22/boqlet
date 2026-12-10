-- Review E-24b (D209): the legacy OIDC sign-in is removed, and with it ProviderSessionRevocations, the only reader
-- of provider_session_revocations (V14), which ended Keycloak sessions. The trigger that queued every session that
-- ended (native ones too) stops, and the queue is emptied.
--
-- The table stays for now: the previous release, which a rollback starts on this schema (TF-186), still prunes it
-- (Maintenance) and must not fail on it. A later migration drops it once no rollback reaches such an image.
DROP TRIGGER IF EXISTS sessions_revoke_provider ON sessions;
DROP FUNCTION IF EXISTS queue_provider_session_revocation();
TRUNCATE provider_session_revocations;
