# Security and privacy

What is enforced today, with the code that does it. Items marked **planned** or **gap** are not
built; they are also listed in `docs/product/known-limitations.md`.

## Authentication

**Native sign-in, decided (P50; this closes P10's "provider undecided").** Users sign in with
email and password on the boqlet domain; the Java API owns the credentials:
- `POST /api/v1/auth/sign-in`, `POST /api/v1/auth/set-password` (with `signIn` it opens the session
  too, review C-28), `POST /api/v1/auth/setup-link` (which address a link is for; the token in the
  body, not consumed; a refusal counts as a failed attempt), `GET`/`POST /api/v1/auth/sign-up`
  and `POST /api/v1/auth/password-reset` (`identity/NativeAuthController.java`), enabled by
  `BOQLET_NATIVE_AUTH=true` (local stack and pilot). Without it they answer `404 native_auth_disabled`.
- Passwords are Argon2id hashes in `native_credentials` (`identity/NativeCredentials.java`,
  Spring `Argon2PasswordEncoder`).
- **Setup and reset links** are one-hour tokens in `native_setup_links` (only the token's sha256 is
  stored, one link per address: a new one replaces the last). Operators issue them on the server
  (`ops/pilot/issue-setup-link.sh`; locally `npm run local:user`). Invited users set their password
  from the invitation. Runbook: [operations/pilot.md](../operations/pilot.md#accounts-and-sign-in).
- **Public sign-up and self-service reset** (P57): `POST /auth/sign-up` (only while the platform
  setting `public_sign_up` is on, else `403 sign_up_closed`) and `POST /auth/password-reset` email a
  link; its token is an HMAC of the link's nonce with `BOQLET_INVITATION_SECRET` (`identity/LinkTokens.java`),
  so neither the outbox nor the database holds a usable token, and a newer link or a used one makes
  an older email's link dead. Both answer `202` whatever the address (no account enumeration); an
  address with an account that asks to sign up gets an "you already have an account" email without
  a token. Bot protection: `GET /auth/sign-up` hands the form a token signed with the signing
  secret and carrying its issue time (`identity/FormTokens.java`, review D-12); a sign-up sent within
  3 s of it (measured by the server; the browser's `elapsedMs` is ignored), a hidden `website` field
  filled in, or a failed `HumanCheck` is accepted and sends nothing; a missing or altered token is
  `400 invalid_form`, one older than an hour `400 form_expired`. Every request counts, 20 per source
  address and 3 per email in 15 minutes (`LINK_REQUESTS_PER_*`, `429 auth_throttled`). An optional
  captcha (`BOQLET_HUMAN_CHECK`, [below](#human-check)) adds the provider's verdict; off by default.
- Rate limits on sign-in and set-password (`native_auth_limits`, 15-minute windows; Q56, P54,
  TF-122): only failures count, 45 failed sign-ins and password setups per source address and 12
  failed sign-ins per email; successes count separately against a generous cap of 600 per address,
  so an office behind one address isn't locked out by its own sign-ins (`NativeAuthController`).
  Over a limit the API answers `429 auth_throttled` with a `Retry-After` header.
- The session is an opaque cookie `boqlet_session`: `HttpOnly`, `SameSite=Lax`, `Path=/api/v1`,
  `Secure` unless `BOQLET_SECURE_COOKIE=false` (local plain HTTP only). It is the only credential:
  `NativeIdentityFilter` checks it on every request and requires the exact app origin
  (`BOQLET_APP_URL`) on state-changing requests; a bearer token signs nobody in (a request with only
  one is `401`, `ApiFoundationTest`). SCIM's org token is checked by `ScimController` alone.
- Two-step sign-in (TOTP and recovery codes) is built (D-47): per person, required by an org's
  setting, and required of platform admins for the console (`BOQLET_PLATFORM_ADMIN_MFA`). It is asked
  after a password and after an SSO sign-in alike (D300): an identity provider proves who the person
  is, not the account's own factor, so no session of an account with the factor opens without its code. A vendor
  (pricing module) signs up from an invitation through the same native sign-in. Not built: SAML
  (enterprise SSO is OIDC only, below).
- **The legacy OIDC sign-in is removed (D209, reviews E-24 and E-24b).** No Keycloak adapter, compose
  profile, realm file or `auth.booqlet.com` route, and in Java no bearer-token path: `OidcConfiguration`,
  `IdentityFilter`'s bearer sign-in, `ProviderSessionRevocations`, the `BOQLET_OIDC_*` and
  `BOQLET_PILOT_EMAILS` settings and the OAuth2 resource-server library are gone. The Java tests and the
  shared suites sign in natively, as the pilot does (`docs/testing/README.md`). Enterprise sign-in per
  org (below) is separate code.

**Enterprise sign-in and provisioning per org (review D-51, D192, D193).** An org's owner proves an email
domain, connects the org's identity provider (OpenID Connect) and may give it a SCIM token
(Settings › Sign-in; `docs/domain/permissions.md`).
- **Domains** (`org_domains`, `identity/sso/OrgDomains.java`): claimed by an owner, proven by a DNS TXT
  record `_boqlet-verification.<domain>` = `boqlet-domain-verification=<random token>`, looked up when the
  owner asks (`DnsDomainVerifier`, JNDI DNS, 3 s timeout; `DomainVerifier` is the seam tests replace).
  A verified domain belongs to one org (partial unique index). SSO routes an address to an org, and SCIM
  makes an account for it, only through the org's verified domains: an org can't take over addresses it
  doesn't control. Because the org controls the domain, its identity provider speaks for those addresses:
  an existing account with the address (made by password) is linked at its first SSO sign-in.
- **The connection** (`org_sso_connections`, `SsoConnections`): issuer, client id, client secret, the
  org role a new person gets (never owner), `enabled`, `enforced`. The client secret is sealed with
  AES-256-GCM under a key derived (HMAC-SHA256) from `BOQLET_INVITATION_SECRET`, with the org id as
  associated data (`SecretBox`); the API never returns it and the audit never records it. Saving reads
  the issuer's discovery document and requires its `issuer` to match. `enforced` refuses password
  sign-in for the verified domains (`403 sso_required`); a misconfigured provider then locks the domain
  out until an owner outside it, or the operator (`UPDATE org_sso_connections SET enforced = false`),
  turns it off.
- **Sign-in** (`SsoAuthController`, `SsoSignIn`, `OidcClient`): the sign-in page's email-first step
  (`POST /auth/sso/start`) answers whether the address's domain uses SSO (domain level only, never
  whether an account exists) and, if so, the authorization URL: code flow with PKCE S256, a random
  `state` and `nonce` (`sso_sign_ins` keeps the state's hash, the nonce and the verifier for ten minutes), `login_hint`,
  redirect URI `{BOQLET_APP_URL}/sso/callback`. An HttpOnly `boqlet_sso` cookie (path
  `/api/v1/auth/sso`) binds the sign-in to the browser that started it (login CSRF). The app's callback
  page posts `state` and `code` (`POST /auth/sso/callback`); the verifier is cleared as the code is
  exchanged (once), with `client_secret_basic` (or `_post` when that is all the provider offers). The ID
  token is checked with Nimbus: an asymmetric signature (RS/PS/ES; `HS256` and `none` refused) by a key
  of the issuer's JWKS (cached an hour, fetched again for an unknown key at most every 30 s), `iss`,
  `aud` and `azp`, `exp` and `iat` (60 s skew), `nonce`; the address (`email`, else Entra ID's
  `preferred_username`) must be in a verified domain of the connection and not `email_verified: false`.
  The account is found by `(issuer, sub)` (`sso_identities`), else by address, else made without a
  password (just-in-time); if not a member it joins with the default role through `org/Provisioning`
  (seats checked, `402`; a suspended org adds nobody). The session then opens exactly as a password
  sign-in's (`NativeCredentials.signInVerified` → `Sessions.open`): the same cookie, and P22's
  `409 session_active`, answered with the same `state` and `takeover` (the account checked already, no
  second exchange). An account with two-step sign-in then gives its code (D300, gap G-007):
  `401 mfa_required` and no session (a `200` with `codeRequired` for a sign-in sent with `askCode`, as the app
  sends it, password or SSO: the same question, nothing opened, D322), then the same `state` with `mfaCode` (`signInVerified` checks it
  with `Mfa.verify` in the session's transaction; a wrong code is `401 mfa_invalid`, counted per source
  and per account and audited `auth.sign_in_failed` `wrong_code`). Refusals are `400 sso_failed` with `details.reason` and an org audit row
  `auth.sso_sign_in_failed` (reason only); success is `auth.sso_sign_in`. An account an identity
  provider made has no password; "Forgot your password?" sets one (`NativeCredentials.RESETTABLE`).
- **Outbound calls** (`OutboundHttp`): discovery, JWKS and the token endpoint are https only, no user
  info, no host resolving to a loopback, private, link-local, shared or multicast address (the issuer is
  an org owner's input: no way into the pilot's networks), no redirects, 5 s to connect, 10 s per answer,
  1 MiB at most. `BOQLET_SSO_ALLOW_LOCAL_HTTP=true` also allows loopback (tests, a local identity
  provider). The resolver is asked before the call and again by the HTTP client, so DNS rebinding between
  the two is not prevented (an accepted gap). Nothing logs a code, token, nonce or secret.
- **SCIM 2.0** (`scim/*`, `/api/v1/scim/v2`): inside `/api/v1` so the edge route, request size limits and
  logs apply; `RequestPaths.scim` keeps the session filters and the Origin check off it, and Spring
  Security permits it because `ScimController` checks the org's bearer token on every call
  (`org_scim_tokens`: shown once, sha256 kept, one active per org, `last_used_at`). The token acts on its
  org only. Users are the org's members plus the people SCIM deactivated; Groups are teams.
  Deprovisioning (`active: false` or `DELETE`) removes the membership (and with it the person's project
  and team places), ends the person's session (`session.revoked` on SSE) and blocks SSO from adding them
  back; the account and its audit history stay. The last owner can't be deprovisioned (`409`). Audit:
  `scim.*` events with the token id, actor kind `system`.

**One active session per account** (BR-54) is enforced by the backend: a `sessions` row is
created at sign-in, its id travels in the `boqlet_session` cookie, and every request checks it is
the user's active session. A second sign-in gets `409 session_active` with the active session's
details and may retry with `takeover: true` (the app sends `askTakeover` and gets the same question as a `200`,
and asks `GET /auth/session` whether it is signed in, so neither expected answer is a failed request in the
browser; no access comes with either, D321); takeover marks the old row `replaced` and publishes
`session.revoked` on that user's SSE channel. Sessions expire after the platform's idle time (12 hours
by default, Settings in the admin console), or an org's shorter one for its members (the shortest of
a person's orgs): every check uses the SQL function `session_idle(user)` (V30, review D-13); expired
by `maintenance/Maintenance.java`. A session records the browser and system named by its
User-Agent (`UserAgents.java`; no versions, no IP geolocation) for the takeover question.

## Human check

An optional captcha on the public forms (sign-up and the [contact form](#public-contact-form)), behind the
`HumanCheck` seam (`identity/HumanCheck.java`, `RemoteHumanCheck.java`, `HumanVerification.java`). Off by default:
the signed form token, the hidden field and throttling are then the protection.

| Variable | Default | Purpose |
|---|---|---|
| `BOQLET_HUMAN_CHECK` | `off` | `off`, `turnstile` (Cloudflare Turnstile) or `friendly-captcha` (Friendly Captcha v2). Read by the API and the app |
| `BOQLET_HUMAN_CHECK_SITE_KEY` | empty | The provider's public site key: the app renders the widget with it (no key, no widget); the API sends it to Friendly Captcha with each verification |
| `BOQLET_HUMAN_CHECK_SECRET` | empty | API only: Turnstile's secret key, or Friendly Captcha's API key (`X-API-Key`). A provider without it stops the API from starting |
| `BOQLET_HUMAN_CHECK_ENDPOINT` | `global` | Friendly Captcha: `eu` uses its EU endpoint (verification at `eu.frcapi.com`, the widget's `apiEndpoint: "eu"`); a full URL overrides the verification URL (a proxy, or a test stand-in; Turnstile too) |

- **Configure** the same provider and site key on the app and the API, and the secret on the API only. In the
  provider's dashboard, allow only the site's hostname (`booqlet.com`; for Turnstile the widget's hostname list, for
  Friendly Captcha the application's allowed domains) so the site key can't be used elsewhere. Turnstile's
  documented test keys (always pass, always fail) work for local trials.
- **Browser.** The root layout reads the variables at request time and passes the configuration down
  (`features/human-check`); the sign-up page and the contact form render the widget and send its answer as
  `challengeResponse`, and wait for it before sending (an answer is good for one submission; the widget resets after
  each attempt). Turnstile's script is loaded from Cloudflare with `render=explicit` (never copied or pinned, as
  Cloudflare requires); Friendly Captcha's SDK is pinned to one version from its CDN with a Subresource Integrity hash.
  Both scripts carry the response's CSP nonce. A line of text names the check and says what to do if it doesn't load
  (a blocker).
- **Server.** Turnstile: `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (form: secret, answer, the
  request's address); Friendly Captcha: `POST https://{global|eu}.frcapi.com/api/v2/captcha/siteverify` (JSON: answer
  and site key; the API key in a header). 3 s to connect, 5 s for the answer, no redirects. Neither the answer nor the
  address is logged.
- **Verdicts.** A pass lets the request on. The provider's refusal of the answer (invalid, expired, used, missing)
  **fails closed**: sign-up answers `202` and sends nothing (as for the other bot signals, so it reveals nothing),
  the contact form answers `400 human_check_failed` so a person can try again. **Unavailable** (a timeout, a network
  error, the provider's 5xx, or a reply that says our own key or secret is wrong) **lets the request through** so an
  outage at the provider doesn't lock everyone out, under a stricter limit: 3 sign-ups per source address in 15
  minutes (instead of 20) and 3 contact messages per source address an hour (instead of 5); each such request writes
  an audit row without an org (`human_check.unavailable`, with the form and the provider) and a warning to the log,
  and a contact message records `human_check = unavailable` for the admin.

## Public contact form

`POST /api/v1/contact` (`support/ContactController.java`, `ContactMessages.java`; no session, the exact-Origin check
applies like every state-changing request) stores a message from the site's contact page for the platform admin and
emails the operator. Abuse controls, in order: every request counts against **5 an hour per source address**
(`RateLimits`, the refused ones too; `429 rate_limited` with `Retry-After`); the fields are checked (lengths, an
email's shape, no control characters in single-line fields, consent required; `400 invalid_body` with
`details.field`); **3 an hour per sender email**; the **signed form token** (`GET /contact`, `FormTokens` with the
purpose `contact`: a sign-up token is refused here and the other way round; a form sent within 3 s of being issued,
or a filled hidden `website` field, is answered `202` and dropped); then the [human check](#human-check). The
operator's email has the sender as Reply-To and only header-safe values in its subject (a name with a line break is
refused). Stored: the fields, the page's language, path and attribution, when consent was given and how the human
check went; **not** the sender's IP address (it is hashed into the throttling buckets only). Retention: deleted
12 months after arrival, hourly, with any unsent email (`ContactMessages.forgetOld`).

## Authorisation

- Every request resolves `(user, org)` context. Repository queries filter by `org_id` (and
  project membership where needed) through `OrgAccess` and `ProjectAccess` (BR-50).
- Cross-tenant access returns `404`, not `403` (`docs/domain/permissions.md`), with the same body as an id that
  doesn't exist: every `not_found` says "The resource was not found." (`ApiException.NOT_FOUND_MESSAGE`), so the
  message no longer tells which scope check failed (ENG-014, D99; the specific text stays in the server log).
- **Pricing module endpoints** (`/pricing/*`, P36) are a separate module with its own access
  checks; vendor endpoints (`/pricing/vendor/*`) read only the vendor's own pricebooks, matches,
  links and the lines of requests sent to them; with the module off for an org, its endpoints
  answer `404` for that org. The vendor access kind's security review is in
  [modules.md](modules.md) ("The vendor access kind").
- **Public share endpoints** (`/public/shares/{token}/*`, F18) need no authentication. They
  resolve the token hash, check expiry, revocation and the org's `publicLinksAllowed`, and
  return only what the link includes (BR-56). The app sends `X-Robots-Tag: noindex, nofollow`
  and `Referrer-Policy: no-referrer` for `/s/*` (`apps/app/next.config.ts`). The API rate-limits
  public share requests per client address and token on each instance, default 300/min
  (`BOQLET_PUBLIC_SHARE_REQUESTS_PER_MINUTE`, `boq/ShareController.java`), and 50 different tokens
  per address a minute; over it `429 rate_limited` with `Retry-After` (TF-087). Signed
  URLs are issued per request for geometry and Excel.
- **Admin endpoints** (`/admin/*`, F19) check `platformRole` on every request and answer `404`
  otherwise. They read org metadata through dedicated queries that never select content
  columns (BR-57). Admin views and actions are audited (`admin.*` events).
- Signed URLs are issued only after the same checks. They are short-lived (5 min GET, 1 h PUT;
  `UPLOAD_TTL` and `DOWNLOAD_TTL` in `storage/ObjectStorage.java`) and scoped to one key.
- **Isolation tests** (v1 acceptance 8): `tests/scenarios/isolation.test.ts` (another org's user
  gets `404`), `tests/contract/auth.test.ts` (every secured operation answers `401` to an
  anonymous caller), `tests/contract/admin.test.ts`, `NativeWorkerTest`'s tenant checks, and the
  role matrix `tests/scenarios/permissions.test.ts` (every row of permissions.md's two tables called
  as eleven personas, with approval off, on and the project archived; cells waiting for an open
  finding are `it.fails`). Vendor cases are in the module suite (`tests/modules/pricing-vendors.test.ts`) and `VendorBoundaryTest`.

## Input handling

- IFC uploads: size limit per plan (`maxModelVersionMb`) and `BOQLET_MAX_UPLOAD_MIB`. The first
  bytes must be `ISO-10303-21;`, checked when the upload completes (`ObjectStorage.java`) and again
  by the worker (`worker.py`). Files are parsed only in the worker, a separate container. The
  queue worker's database role may only execute the queue functions
  ([jobs-and-worker.md](jobs-and-worker.md)). Job timeouts: `BOQLET_ENGINE_JOB_TIMEOUT` (default
  30 min) for HTTP jobs and `ENGINE_QUEUE_JOB_TIMEOUT_SECONDS` (default 1800 s) for queue jobs.
  Container CPU and memory limits are set in `ops/pilot/compose.yaml`.
- **Engine workers: a shared secret, per-job signed storage URLs and the network boundary (P54 Q47,
  TF-045, D98, D191).** The HTTP worker (`engine`, port 8788 on all its interfaces) takes jobs and rpc
  calls only with `Authorization: Bearer <BOQLET_WORKER_TOKEN>` (`worker_http.py`, constant-time compare;
  `401` otherwise; `WorkerClient.java` sends it), once the token is set on the API and the engine
  (`ops/local` sets a fixed local value, `ops/pilot` `WORKER_TOKEN` from `pilot.env`); without one it
  accepts every call and logs a warning. The `engine`, `queue` and `queue-interactive` containers hold
  **no storage credentials** (review D-50, `ENGINE_STORAGE=presigned` in both Compose files): each job
  and each rpc that reads a stored file carries signed GET URLs for exactly the keys it reads and signed
  PUT URLs for the fixed names its type writes under its own attempt's prefix
  (`worker/StorageGrants.java`, [jobs-and-worker.md](jobs-and-worker.md#storage-signed-urls)), valid for the
  job's time limit plus 15 minutes (a queued job: plus the hour it may wait to be claimed). A key outside
  them is refused (`storage_denied`). Only the API (and the one-off `storage-config` setup service on
  the pilot) holds the storage key. A parser exploit in a worker therefore reaches the objects of the
  jobs it is given (a queue worker: the jobs it claims, each URL for at most its lifetime), not every
  org's files, and can no longer list or delete anything. What keeps callers
  away from the workers is still the Compose networks: `backend` and `database` are `internal: true`,
  no Boqlet container publishes a host port, and of the backend containers only the API and the storage
  also sit on the ingress network. The edge (`ops/pilot/traefik-routes.json`) routes `/api/v1` to the
  API and only signed GET/PUT requests under the bucket on `files.booqlet.com` to the storage; nothing
  reaches a worker. A foothold on the backend network that is not a worker still meets the storage's
  own signature check. On the pilot the change takes effect once the operator installs the new Compose
  file ([pilot operations](../operations/pilot.md#worker-token)).
- Spreadsheets (code lists, preset templates, BoQ edits; in the planned module also offers and
  pricebooks): parsed only in the worker or rpc, with openpyxl in read-only, data-only mode (no
  formulas evaluated, no macros: `.xlsm` rejected). Size ≤ 20 MB. Before openpyxl reads anything,
  `engine/ifc_boq/sheets/xlsx_guard.py` checks the zip directory: at most 4096 parts, at most 64 MB
  expanded for code lists and templates (rpc) and 256 MB for BoQ edits (a job), and no part over
  1 MB that expands more than 100 times. The rpc engine reads at most two workbooks at once; a third
  waits up to 5 s, then gets `503` (the API answers `engine_unavailable`, try again).
- Attachments: none. The core has no attachment upload; the pricing module takes only offer and price-book
  workbooks, read as tables through the engine (the same workbook guards) and deleted after the read.
- Formulas from users are evaluated only by the engine's safe evaluator (`expr.py`, never
  `eval`, D21).
- Regular expressions from users (dictionary `regex` entries, extractors, `matches` selectors) run
  only on RE2 (`google-re2`, `engine/ifc_boq/user_regex.py`; D97): matching takes time linear in
  the name, so no pattern can stall the shared engine (ENG-006). Patterns RE2 refuses
  (look-arounds, back-references) and patterns over 500 characters are refused by the preset check
  and fail a run with the entry's id. The names preview (`POST /model-versions/{id}/names`) takes
  unsaved dictionaries (`draftDictionaries`) only from someone who may edit presets: an org
  library editor, or a lead or estimator of the model's project (`ProjectAccess.presetEditor`;
  others `403`, `required: estimator`); with saved dictionaries it stays open to every project role.
- No regular expression is built from user text either: the item-text read-back
  (`POST /presets/item-texts/sample`, `templates._read_back`) finds a template's literal pieces in
  the filled text with a left-to-right scan, linear in the text whatever the number of blanks
  (review G-001).
- JSON inputs are validated against the OpenAPI schemas by Java's generated interfaces and bean
  validation: `400 unknown_field`, `invalid_body` (`tests/contract/validation.test.ts`). Every
  free-text request field has a `maxLength` and every request array a `maxItems` (the families are
  listed in the contract's `info.description`); the fields the generated DTOs can't reach are
  checked in code: a decision's text answer (`Decisions`), a manual line (`Adjustments`), the native
  sign-in and set-password bodies (`NativeCredentials`, `Sessions`), a provider's name claim
  (`IdentityService`, cut to 120). The database refuses a person's name over 254 characters (V17).
- Request bodies other than multipart uploads are capped by `RequestSizeFilter`: 1 MiB, 32 MiB for
  the operations that carry engine documents or batches; larger answers `413 too_large` before
  anything parses them (TF-174).

### The public readiness check

The only routes besides sign-in that take a POST without a session are the readiness check's
(`/public/readiness-checks`, `…/{token}/complete`; `RequestPaths.publicAction`), off unless
`BOQLET_READINESS_CHECK=true`. They keep the Origin check. A start passes the human check (`HumanCheck`) and the
throttles (per address hash and in all), the upload is a signed PUT of the declared size under `readiness/`, the
engine work is capped and queued last, and the check belongs to no organisation; its token is stored only as a hash
and everything is deleted within hours ([readiness check](../product/readiness-check.md#abuse-resistance-and-privacy)).

## Data protection

- TLS everywhere (Traefik on the pilot). HSTS (`max-age=31536000; includeSubDomains`) is sent by the
  app's production build on every page (`apps/app/next.config.ts`, TF-046) and by the API on every
  answer when `BOQLET_APP_URL` is https (`http/SecurityConfiguration`; TLS ends at Traefik, so Spring's
  default of secure requests only never sent it), with `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY` and `Cache-Control: no-cache` (Spring defaults). The Traefik routers name a
  `private-headers` middleware that comes from the Narudzbe route file, outside this repo
  (`docs/operations/pilot.md` "Shared proxy and rollback"); neither the app nor the API depends on it.
- Encryption at rest: storage and database encryption are the host's (provider-managed).
- Secrets via environment or a secret manager, never in the repo. The values in
  `ops/local/compose.yaml` are fixed local-only values; never reuse them on the pilot.
- PII held: user name, email, IP-derived data in audit events; vendor company and contact in the
  pricing module. The data map lives in [data-model.md](data-model.md).
- GDPR basics: data processing agreement template for customers (legal, outside this repo);
  deletion per BR-52 (org status `deleting`, purge after `BOQLET_ORG_PURGE_HOURS`). Data export per org
  (owners and admins, also while suspended: a zip of presets, projects, models' files, BoQs, decisions and the
  audit log, kept 7 days) and a person deleting their own account, anonymised so audit references and
  decisions keep the id and show "Deleted user" without an email (review D-48; backend.md).
- **Data sent to outside services** (reviews D-06b, D-07): only where an org opted in, and only names.
  - *bSDD lookup* (`OrgSettings.bsddLookup`, off by default): the name from an unknown-name question
    goes to buildingSMART's public search (`GET https://api.bsdd.buildingsmart.org/api/TextSearch/v2`,
    no account, `BOQLET_BSDD_URL` to change it); no project, model or person data. Answers are cached
    per name for 30 days (`name_lookups`). bSDD publishes no API terms we could find (checked
    2026-11-30); the owner checks them before enabling it for pilot orgs.
  - *Name suggester* (`OrgSettings.aiNameSuggestions`, off by default, and only when the operator set
    `BOQLET_NAME_SUGGESTER_URL`, with `BOQLET_NAME_SUGGESTER_TOKEN` as its bearer token): the name, its
    field and category, and the project's term ids and labels go to the operator's service; whatever
    model sits behind it is the operator's choice and needs a data-protection review before it is
    enabled on the pilot. Nothing is cached.
  - With both off, no outbound call is made (`NameProposalsTest`). A proposal is never applied: a
    person picks it, and it is stored as their decision. Lookups count against the 60-a-minute rpc
    limit per person.
- **Optional services of the public site**, each only when the operator turns it on (no org data, no project
  content):
  - *Human check* (`BOQLET_HUMAN_CHECK`, off by default): on the sign-up and contact forms the visitor's browser
    loads the provider's widget, and the API sends the widget's answer (Turnstile: with the visitor's IP address) to
    the provider to verify ([human check](#human-check)). Named in the privacy notice as an optional service.
  - *Web analytics* (`BOQLET_ANALYTICS_SCRIPT_URL` and `BOQLET_ANALYTICS_DOMAIN`, off by default): see
    [web analytics](#web-analytics).
- Region: cloud-neutral (P09). The deployment chooses the region. EU hosting is recommended for
  European customers.

## Web security

- App response headers (`apps/app/next.config.ts`, TF-046): every page sends
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` with `Content-Security-Policy:
  frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin`, and no `X-Powered-By`.
- **Content-Security-Policy** (review A-38, D101): `apps/app/proxy.ts` sends it on every page with a fresh
  nonce (`src/lib/csp.ts`): `default-src 'self'`; `script-src 'self' 'nonce-…' 'strict-dynamic'` (no
  `'unsafe-inline'`, no `'unsafe-eval'` outside `next dev`; Next puts the nonce on its scripts, the root layout
  on the theme script); `style-src 'self' 'unsafe-inline'` (React's `style` attributes); `img-src` and
  `connect-src` `'self'` plus the storage origin (`BOQLET_STORAGE_ORIGIN`; signed URLs for uploads, geometry and
  Excel); `worker-src 'self' blob:`; `object-src 'none'`; `base-uri` and `form-action 'self'`; `frame-ancestors
  'none'`; `report-uri /csp-report`, which logs each violation as one `csp.violation` line (tokens masked, 60 a
  minute). Every page renders dynamically (the root layout reads the request), so every page gets a nonce.
  Optional third parties are allowed only while configured (`thirdPartyOrigins`): the [human check](#human-check)
  (Turnstile: `script-src` and `frame-src` `https://challenges.cloudflare.com`; Friendly Captcha: `script-src`
  `https://cdn.jsdelivr.net`, `connect-src` and `frame-src` `https://*.frcapi.com`) and the [web analytics](#web-analytics)
  script's origin (`script-src`, `connect-src`). `frame-src` is sent only when a widget needs it. A
  production build sends it as `Content-Security-Policy-Report-Only` until `BOQLET_CSP=enforce` (the pilot:
  `docs/operations/pilot.md`); `next dev` and the browser smoke enforce it, and `main-flow.spec.ts` fails on any
  violation (upload, 3D view, sheet, Excel, share page).
  The bearer links (`/s/*`, `/invite/*`, `/sign-up`) send `Referrer-Policy: no-referrer`; `/s/*` and
  `/invite/*` also `X-Robots-Tag: noindex, nofollow`.
- Cookies: `boqlet_session` as above. No tokens in `localStorage`.
- CSRF: `SameSite=Lax` plus the exact-Origin check on state-changing requests.
- Rate limits **implemented**: native sign-in and set-password, public shares (see above), and
  invitation mail: invitations and resends together, 20 an hour per org
  (`BOQLET_INVITATIONS_PER_HOUR`, `http/RateLimits` over `native_auth_limits`; `429 rate_limited`
  with `Retry-After`, TF-043), and engine rpc calls from the library (check, template export and
  import, code-list read and build, slot rename): 60 a minute per user (`library/LibraryController`);
  item-text samples, one call per page of codes, have their own 240 a minute per user. **Planned,
  not implemented:** the model names rpc, vendor offer submissions (module). Uploads are bounded by plan limits.
- Text input (TF-176, `http/TextInput`): no string in a request body may hold NUL or an unpaired
  surrogate; names and labels (`name`, `label`, `deviceLabel`) also refuse control characters and
  text-direction formatting characters (`400 invalid_body`), as model file names do.
- Logs: the access log masks share and invitation tokens in paths (`/api/v1/public/shares/***`,
  TF-042).
- Webhooks: `POST /webhooks/billing/{provider}` answers `400 unsupported_provider` for any provider but the one
  in use (`BOQLET_BILLING_PROVIDER`). The stub and Paddle verify an HMAC-SHA256 signature over the raw body in
  constant time, with a 5 min replay window and idempotency by event id (a Paddle pass by its transaction id);
  without a secret every webhook is refused. Refusals are audited. The Paddle API key is sent only as the bearer
  token and never logged; the Paddle origins are in the CSP only on `/checkout` and only when Paddle is configured.

## Web analytics

Page views on the public site can be counted with a Plausible-compatible script (Plausible, or a compatible
self-hosted server), on only when the operator sets both `BOQLET_ANALYTICS_SCRIPT_URL` (the script's https URL) and
`BOQLET_ANALYTICS_DOMAIN` (the site's domain as registered there). `features/analytics/analytics-script.tsx`
(`AnalyticsScript`, a server component the site puts on its public pages, never in the signed-in app) reads both at
request time and renders `<script defer data-domain=… src=…>` with the CSP nonce; the CSP then allows the script's
origin for `script-src` and `connect-src` (page views go to `{origin}/api/event`). Cookieless by design: the script
sets no cookie and stores nothing in the browser, so it needs no consent banner; the privacy notice names it as an
optional service.

## Audit

Append-only audit events for every write (BR-51) in `audit_events` (`audit/AuditWriter.java`),
kept for the plan's `auditLogRetentionDays`. The action names are the ones the Java code writes
(for example `model_version.created`, `run.completed`, `line.edited`), which differ in places
from the list in F09. Account events have no org: `user.password_set`, `user.password_reset`,
`session.opened`, `session.ended`, `auth.sign_in_failed` (no actor; the account as the entity
when the address has one); a takeover (`session.replaced`, both device labels) is written into each
of the user's orgs so an owner sees it (TF-044, TF-114), and so is a change to the second factor
(`user.mfa_enabled`, `user.mfa_recovery_codes_regenerated`, `user.mfa_disabled`; an account event when the person
is in no org; QA BUG-013). **Planned:** audit of failed permission
checks on sensitive actions, of webhook signature failures (no provider yet) and of sign-in from
new places (`sessions.place` exists but is never written).
