# Accounts, projects and administration

How people get in, how a firm is organised (orgs, members, teams, projects), what they are told (notifications),
which language and formats they see, and the platform admin console. Each section is one feature (F-id) as built;
code and tests cite its numbered items (`F01 §10`) and acceptance criteria (`F01-AC5`). Roles and what each may do:
[permissions](../domain/permissions.md). Plans, seats and limits: [plans and limits](plans-and-limits.md). Gaps:
[known limitations](known-limitations.md#product-app-java-backend-worker).

## F01 Accounts, organisations, members

Anyone can sign up, create their firm's organisation (org) and invite colleagues. One login works across several
orgs and, with the [pricing module](pricing-module.md), as a vendor. There are no logged-in guests: people outside
the firm get share links (P28).

1. **Sign-in is native** (P50): email and password on the boqlet domain, behind the auth adapter seam (P10), plus
   an org's own OpenID Connect provider (item 13). After sign-in the app calls `GET /me`.
2. **`GET /me`** returns `{user, memberships: [{org, role}], preferences, session, terms, modules}`; modules add
   their fields under `modules` (pricing: `{vendor, linkedFirms, openRequests}`).
3. **Routing after sign-in:** a pending invitation token → accept it and open that org; else one membership →
   `/{orgSlug}`; else several → the last-used org (kept in the browser), else an org picker; else a module account
   only (a vendor with no org) → that module's area (`/vendor`); else → `/onboarding`.
4. **Create org:** a name; the slug (the org's **web address**, `booqlet.com/{slug}`) is suggested from the name as
   it is typed and editable behind "Change": lower-case `a-z0-9-`, 3–40 characters, unique (`409 slug_taken`). A
   name with no letter a–z or digit suggests none and asks for one (never "000"). A slug may not be one of the
   app's own route names (`admin`, `account`, `api`, `app`, `invite`, `notifications`, `onboarding`, `s`,
   `session-conflict`, `sign-in`, `sign-up`, `settings`, `help`, `support`, `docs`, `status`, `www`, `static`,
   `public`, `areas`, `terms`, `privacy`, `legal`) or any installed module's area segment (pricing: `vendor`;
   `CoreModule.reservedSlugs`); those answer `409 slug_taken` too. The creator becomes `owner`; the org starts on
   the default plan. A person owns at most `ownedOrgsPerUser` orgs on a plan (Free: 1, P57): another is
   `402 limit_reached` (a taken slug is still `409` first). Optional at creation: default currency, unit system and
   country, used as project defaults. Country and currency are searchable pickers by name in the person's language
   that store the ISO code ("Ireland" → `IE`), the same in org settings and project forms (C-29). When the plan has
   seats for colleagues, onboarding's second step invites them (emails and a role each, "Skip for now"; C-30); on a
   one-seat plan it goes straight to the setup wizard ([F16](library-and-setup.md#f16-setup-wizard)).
   A new org starts empty (P70; it got the sample Duplex until then, C-34): "Import a sample project" offers the
   [public sample models](sample-projects.md).
5. **Invite:** email and org role, optionally projects to join on accepting, each with its own project role (D-31,
   E-38). Seats are checked when sending (`402 limit_reached`, `limit: "seats"`); pending invitations count. An
   address that already belongs to a member is `409 already_member`. Invitations expire after 14 days and can be
   resent (a new token and a new 14 days) or revoked. At most 20 invitation mails an hour per org. The email names
   the inviter, the org and the role and says in one line what boqlet is (C-31).
6. **Accept:** the signed-in email must match the invited one (case-insensitive); otherwise the page says so and
   offers "sign in with another account". For an address **without an account** the main action is "Create your
   account and join": a name and a password, and the account is made, signed in and joined in one screen (C-28,
   C-31). An invitation accepted after the org hit its seats still works: the seat was counted when it was sent.
7. **Roles** ([permissions](../domain/permissions.md)): no one changes their own role; the last owner can't leave,
   be removed or be demoted (`409 last_owner`). Ownership moves by "make someone owner" (owner only); that, and
   accepting an owner invitation, counts the orgs the person already owns on this org's plan: at
   `ownedOrgsPerUser` it is `402 limit_reached` with their id in `details.userId` ("This person already owns …";
   D-14, DEC-70).
8. **Remove member:** their project memberships in the org go too; their past actions stay in the audit log under
   their name.
9. **Delete org (owner):** type the org name to confirm; status becomes `deleting`, members are emailed, and the
   data is removed within 30 days (BR-52).
10. **One active session per account** (P22, BR-54). After sign-in the app opens a session (`POST /sessions` with a
    device label). If another session is active the API answers `409 session_active` with that session's browser
    and system, taken from its User-Agent ("Chrome on Windows"; no IP geolocation, D-13), and its last activity:
    "You're signed in on Chrome on Windows, last active 3 minutes ago. Continue here and sign out there?"
    **Continue here** → `POST /sessions {takeover: true}`: the other session ends, its next request gets
    `401 session_replaced` and the SSE event `session.revoked` shows it "You were signed out because your account
    was opened on another device". **Cancel** signs out here and changes nothing there. A session stays active
    until sign-out, takeover or an idle time: 12 h by default, set by the platform admin (15 minutes to 7 days);
    an org may set a shorter one for its members ("Sign members out after inactivity"; someone in several orgs gets
    the shortest; D-13). Tabs of one browser share one session. Applies to everyone: members, vendors, platform
    admins. Takeovers are audited (`session.replaced`, both device labels) in each of the person's orgs.
11. **Public sign-up and password reset** (P57). While the platform admin has sign-up open, `/sign-up` asks for an
    email and sends a one-hour link (`/sign-up?token=…`) that proves the address; the account is made when the
    password is set. An address with an account gets an email saying so. "Forgot your password?"
    (`/reset-password`) sends a one-hour reset link; setting it ends the active session. Both answer `202` whatever
    the address and are throttled per 15 minutes (20 requests per address, 3 per email; `429 auth_throttled`).
    Bot protection: a filled hidden field or a form sent within 3 s (measured by the server from a signed form
    token, D-12) is accepted and sends nothing. When the operator turns on a **human check** (`BOQLET_HUMAN_CHECK`:
    Cloudflare Turnstile or Friendly Captcha), the form shows the provider's widget and waits for its answer; a
    refused answer sends nothing, and while the provider can't be reached a source address gets 3 sign-ups in 15
    minutes ([security](../architecture/security.md#human-check)). **Attribution without cookies:** the page reads
    `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` and `ref` from its own URL and sends them with the
    request (each at most 100 characters); they travel with the emailed link and are kept on the account it makes,
    for the platform admin (users table, org members, the funnel's sources). Nothing is stored in the browser. Closed, `/sign-up`
    says accounts come from invitations and sign-in shows no sign-up link. Passwords need 15 characters, checked
    on the page in words ("12 / 15 characters"). **Setting the password signs the person in** (C-28) and goes on to
    onboarding or back to the invitation; with no other session open, no takeover question arises.
12. **Terms, second factor, export, account deletion.** Every new account accepts the terms of use (a checkbox on
    the set-password and invitation forms; version and time stored and audited); a newer published version asks
    everyone again (D-10). Two-step sign-in (D-47, D188): an authenticator app (TOTP) with ten one-time recovery
    codes, added or removed on the account page with a current code; sign-in then asks for a code after the
    password and after an org's SSO alike (D300); a reset link sets the password without signing in. Platform
    admins need it for the console; an org may require it (`requireMfa`): a member without it opens nothing but
    the account page's two-step section until it is on. Owners and admins export the org's data on Settings ›
    General (a zip written in the background: presets with every version, projects, models with their files, BoQs
    with their versions, line edits, manual lines, decisions, the audit log; kept 7 days), also while suspended. A
    person deletes their own account by typing their email: they are anonymised as "Deleted user" wherever named;
    refused while they are an org's only owner (D-48, D190).
13. **Enterprise sign-in per org** (D-51, D192, D193). An owner verifies email domains (DNS TXT), connects one
    OpenID Connect provider (Settings › Sign-in; sign-in by email routes there, `/sso/callback`, accounts made just
    in time, optionally required for the domain) and gives the provider a SCIM 2.0 token (`/api/v1/scim/v2`: Users
    are the org's people, Groups its teams; deprovisioning removes the membership and ends the session).
14. **Teams** (D-31, D177): owners and admins keep teams on Settings › Members (a name, a default project role,
    people; every member sees them). A project is staffed from a team in one step ([F02 §4](#f02-projects)); a
    project's members list says which team added someone.

Also: account events are audited (password set or reset, terms accepted, session opened and ended, failed sign-in,
`user.mfa_enabled`, `user.mfa_recovery_codes_regenerated`, `user.mfa_disabled`; for a person in no org, an account
event). The members table shows name, email, role, joined and last active; the invitations table email, role, sent,
expires, resend and revoke. Screens: `/sign-in`, `/sign-up`, `/reset-password`, `/session-conflict`, `/onboarding`,
`/invite/[token]`, `/{org}/settings/general`, `/{org}/settings/members`, `/{org}/settings/sso`, `/account` (name,
language, orgs, leave org, two-step sign-in, delete account), the org switcher in the top bar. API: `openapi.yaml`
`/me`, `/orgs`, `/orgs/{orgId}/members`, `/orgs/{orgId}/invitations`, `/invitations/{token}`, `/sessions`, `/auth/*`.
Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker) (bot protection, terms
placeholders, SAML, SSO limits).

**Acceptance** (cited as F01-AC1…):
- AC1 A new user signs up, creates an org and lands on its dashboard in under a minute.
- AC2 An invited user signed in with a different email can't accept the invitation.
- AC3 Inviting beyond the seat limit returns `402` with `limit: "seats"`, and the UI says why.
- AC4 The last owner can't leave or be demoted.
- AC5 Signing in on a second browser asks the takeover question; continuing ends the first session (`401
  session_replaced`, signed-out message within 5 s); cancelling leaves the first session working.
- AC6 A user in two orgs switches between them, and every request after the switch uses the new org.
- AC7 Every action above is audited (`member.invited`, `member.joined`, `member.role_changed`, `member.removed`,
  `org.created`, `org.updated`).

## F02 Projects

A project is one building or job: it holds the models, BoQs and decisions, and decides who works on it.

1. **Create:** checks `activeProjects` (`402`). Fields: name (required), code, client, country, address, currency,
   unit system and locale (the last three default to the org's). The creator becomes `lead`. Who may create is the
   org setting `projectCreation` (C-32, DEC-72): `everyone` (default) or `leads_and_admins` (owners, admins and
   people who lead an active project); anyone else gets `403 forbidden` with `details.setting: "projectCreation"`.
   A sample project stays open to everyone, and leading one doesn't count as leading for this setting (BUG-006).
2. **Default presets:** a rule set version, classification versions (ordered; the first is the default grouping)
   and dictionary versions (ordered, most general first). They prefill new BoQs; any BoQ can use others (P19).
   Initial defaults: the org presets a library editor marked **Default for new projects** (one rule set, any
   number of classifications and dictionaries; A-45, D107), else the system "As modelled" rule set, the global seed
   dictionary and no classification. When the project locale's language has a seed (`seed-nl`, `seed-de`,
   `seed-fr`, `seed-sr`; "nl-NL" gives `seed-nl`) it follows the global seed (D-06, D147). After the setup wizard
   the defaults are the presets it published. Defaults are **versions, never "the latest"** (BR-07, DEC-44, D106):
   project settings › **Defaults for new BoQs** picks preset and version; a newer published version shows "version
   n is published" with **Use version n**; an archived default shows a warning and keeps working. BoQs already made
   keep their inputs: each moves from its Setup tab or header ("Use version n"), or all at once from the preset's
   Where used (**Move working BoQs to version n**, [F10 §9](library-and-setup.md#f10-library)).
3. **Project dictionary:** created automatically (an empty project-layer dictionary) and always applied as the most
   specific layer; edited in the project's Library tab.
4. **Members:** org members only (P28), with a project role (`lead`, `estimator`, `approver`, `viewer`). Staffed in
   one step from project settings: a team (its people with the team's default role), another project's members
   (with their roles there), or people one by one; someone already on the project keeps their role; ticked members
   leave together, and the project always keeps a lead (D-31).
5. **Dashboard** (`/{org}`): project cards with name, code, status, last activity and counts as label and value
   rows (BoQs with the confirmed ones, open questions with the blocking ones, reviews when there are some; C-50).
   **Needs you** lists reviews assigned to me, my runs that need input, new model versions for my BoQs and my failed
   jobs of the last 7 days (a failed parse names its model and version and opens it; any can be dismissed; it
   leaves on its own once the version is removed or parsed again; C-39). Someone who leads a project (owners and
   admins lead every one) may tick "Also my projects' reviews and questions" (`needsYouProjectWide`, D-30) to see
   every waiting review and run in those projects. A member with no project reads "You haven't been added to a
   project yet" with the owners and admins to ask and the sample to learn with; owners and admins see "Start your
   first project". "Import a sample project" is on the dashboard and the projects list (P70).

   5a. **Team view** (`/{org}/team`, D-30, D173): for owners and admins over every active project, for a member over
   the projects they lead (others `403`; the nav shows "Team" only to them): open reviews (who submitted to whom,
   since when), BoQs with unanswered blocking questions, BoQs whose working version uses an older model version,
   and the confirmations of the last 30 days; filters by project and person. Sample projects are left out.
6. **Project overview** (`/{org}/projects/{id}`): models with latest version and status, BoQs with status (working
   with the last saved version's label, or confirmed), recent activity from the audit log. Modules may add cards
   (`project.overviewCards`).
7. **Archive:** always allowed (modules hear `project.archived`). An archived project is read-only (writes →
   `409 project_archived`) except `archive` (to restore it), revoking share links and promoting a name answer (P54
   Q42, Q53). Restoring needs room in `activeProjects`.

Also: changing the unit system after BoQs exist affects future runs only; existing runs keep their units. The sample
Duplex has one example decision by the system user "boqlet sample", leaves the party wall's volume contradiction
open, and uses "Duplex project answers". Screens: `/{org}`, `/{org}/projects/new`, `/{org}/projects/{projectId}`,
`/{org}/projects/{projectId}/settings` (general, defaults, members, danger zone), `/{org}/team`. API: `/orgs/{orgId}/projects`,
`/projects/{projectId}` (+ `/archive`, `/unarchive`, `/members`, `/audit`), `/orgs/{orgId}/project-defaults`,
`/orgs/{orgId}/attention` (Needs you), `/orgs/{orgId}/team`. Not built: imperial presets and descriptions, see
[known limitations](known-limitations.md#engine).

**Acceptance** (cited as F02-AC1…):
- AC1 Creating a project beyond `activeProjects` returns `402`; archiving one frees the slot.
- AC2 A member without a project role doesn't see the project in lists and gets `404` on direct access.
- AC3 Project members are org members only; an outside email is refused with a hint to use a share link.
- AC4 An archived project rejects writes with `409 project_archived` and shows a read-only banner.
- AC5 Needs you shows a review request within 5 s of submission (live).
- AC6 An owner sees every open review in the team view, a lead those of their projects; with "Also my projects'
  reviews and questions", Needs you lists them too (D-30).

## F13 Notifications

People are told when something needs them or finished, in the app and by email.

**Channels.** In the app: a bell with an unread count and live updates over the SSE stream `GET /events`, toasts
for one's own job results, and `/notifications`. In-app is always on. Email: only where someone must act or would
want to know while away, switchable per category (not per event) on the account page. Core categories: `jobs`,
`versions`, `reviews`, `membership`, `limits`, and `onboarding` ("Tips for getting started", listed only while the
server sends them; below); the pricing module adds `offers`.

**Events** (core kinds, as the Java backend sends them; `apps/app/src/features/notifications/kinds.test.ts`
mirrors this list). Whoever acts is not told of their own action, except a job's creator of its result.

| Kind | To | Email (category) |
|---|---|---|
| `job.succeeded` (run without blocking questions, preview, export, import) | the job's creator | no |
| `job.failed` (any job type) | the job's creator | yes (`jobs`) |
| `model_version.ready` | the uploader | yes when the parse took over 2 min (`jobs`), whether or not they are online |
| `run.needs_input` (a run finished with blocking questions) | the run's creator | no |
| `boq.new_version_available` | leads and estimators of the project, and org owners and admins, for each working BoQ on an older version of the model | no |
| `version.saved` | project members and org owners and admins | no |
| `boq.confirmed` / `boq.reopened` | project members and org owners and admins | yes (`versions`) |
| `revision.review_requested` | the chosen reviewers | yes (`reviews`) |
| `revision.changes_requested` / `revision.approved` | the submitter, and the other chosen reviewers | yes (`reviews`) |
| `revision.review_withdrawn` | the reviewers | no |
| `project_member.added` | the person added | yes (`membership`) |
| `decision.replaced` (someone changed or cleared your answer; one per request, with the count; C-17) | the previous author | no |
| `decision.proposed` (an answer proposed for the firm; D-24) | the org's library editors (owners and admins when it has none) | no |
| `decision.proposal_accepted` / `decision.proposal_declined` (D-24) | the proposer | no |
| `preset.submitted` (a company preset submitted for approval; D-27) | the org's other owners, admins and library editors | no |
| `preset.approved` / `preset.changes_requested` (D-27) | the submitter | no |
| `limit.near` (80 % of a limit) / `limit.reached` | owners and admins; once per limit and month; not for a one-seat plan's seat | yes (`limits`) |
| `plan.ending` (a trial or pass ends in 7 days, and in 1 day) / `plan.ended` (D-16) | owners and admins | yes (`limits`) |
| `plan.projects_locked` (a plan change made projects beyond `activeProjects` read-only; D-17) | owners and admins | yes (`limits`) |

Not notifications but emails or events: the invitation (to the invitee), the sign-up and reset links, "you already
have an account", "organisation deleted" (to its members), plan requests and support messages (to the operator), and
`session.revoked` (SSE only, to the replaced session). The pricing module's kinds are `pricing.*`
([pricing module](pricing-module.md)): the vendor gets `pricing.offer_requested`, `pricing.offer_updated`,
`pricing.offer_reminder`, `pricing.offer_closed`, `pricing.vendor_invited` and `pricing.vendor_linked`; the
request's sender `pricing.offer_submitted` and `pricing.offer_declined` (category `offers`).

**Behaviour.**
- A notification row is `{kind, params, entity, url}`. The app renders its text from the i18n catalogue by `kind`
  with `params` (P07, P35); the backend stores no rendered text except in sent emails.
- Notices name what happened to what and in which project (C-49, D141): "Garage v2 (S13.ifc) could not be
  processed: file cut short", an export by its BoQ and file; the project shows under the text in the bell and on
  the notifications page. Email subjects carry the subject and the project ("A BoQ is ready for your review:
  Tender A · Duplex"); a review request carries the submitter's message and how many questions are open.
- **Email language** follows the recipient's UI language (the user's `locale`): English, Serbian, German or
  Croatian. `de-AT` reads German, `sr-Latn-RS` Serbian; Bosnian (`bs`) and Montenegrin (`cnr`) read the Croatian
  texts (ijekavian, as theirs); any other language English. An invitation, which may have no user yet, uses the
  invitee's language when they have an account, else the inviter's (D155).
- Emails are plain text, rendered by the backend per kind and language, with one link into the app, and sent
  through an SMTP outbox with retries (MailHog locally). Their words are data, not code:
  `services/api/src/main/resources/mail/{family}_{language}.properties` (UTF-8, `{named}` placeholders; the core's
  family is `messages`, the pricing module's `pricing`), read by `MailTexts`. Every language has every key of English
  with the same placeholders (`MailTextsTest`); a new language is four files and a line in `MailTexts.LANGUAGES`.
- SSE event types: `job.progress`, `job.finished`, `notification.created`, `entity.changed`, `boq.line_edited`,
  `boq.presence`, `session.revoked`.

API: `GET /notifications` (paged, `unreadOnly`), `POST /notifications/{id}/read`, `POST /notifications/read-all`,
`GET`/`PUT /me/notification-preferences`, `GET /events`.

**Onboarding emails** (getting-started tips). Off unless `BOQLET_ONBOARDING_EMAILS=true`. A short series from a person
at boqlet (From name and signature `BOQLET_ONBOARDING_SENDER_NAME`, e.g. "Ana from boqlet"; blank: the address alone,
signed "The boqlet team"; replies to `BOQLET_ONBOARDING_REPLY_TO`, else the support address), plain text, sent through
the same outbox, to whoever created an org themselves: an org is enrolled when it is created while the emails are on
and its creator is no platform admin, so neither invited members nor orgs made before get them. In the person's
language; each has one link into the org and an opt-out line with a one-click link.

| Day | Subject (English) | Link |
|---|---|---|
| 0 | Your first BoQ in 15 minutes: import a sample, generate it, open a line's "How it is calculated" | Projects |
| 1 | Try it on your own model: the Revit and Archicad IFC export articles (`/{lang}/blog/…`), then upload | New project |
| 3 | It asked you a question. Good.: questions instead of guesses; answers carry to the next version. Without a generated BoQ yet: "Stuck? Reply with your IFC export problem." | Projects |
| 5 | Measure the way your office measures: the Library; importing items from an old BoQ | Library |
| 8 | The second BoQ is the cheap one: a revised model, the change report | Projects |
| 12 | Send it to the client without an account: share links, what the client sees | Projects |
| 16 | 20 minutes on your model?: a setup call, by replying; only while the org is on a trial | Projects |

The job (`Onboarding`, every `BOQLET_ONBOARDING_POLL_MS`, 10 minutes by default) queues the latest step whose day has
come (days counted from the org's creation, in the database's time), at most one email in 20 hours, and never a
step more than a day late (a missed one is skipped, not sent late). It stops for good when the person opts out, the
org is suspended or being deleted, or the person no longer owns it; the outbox checks the same again when it sends.
Several API instances are safe: each org is handled in its own transaction with its enrolment row locked, and the
sent log (`onboarding_emails`, one row per org and step) makes a second attempt a no-op.

**Unsubscribe.** The opt-out is the email category `onboarding`, also on the account page. The emails' link
(`/unsubscribe/{token}`, a page that needs no sign-in) and their `List-Unsubscribe` header with
`List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058) both use `POST /public/email-unsubscribe/{token}`: the
token is signed with the link secret (`BOQLET_INVITATION_SECRET`) and names the person and the category, never
expires, and needs no session or Origin. Without the link secret the onboarding emails are not sent.

**Acceptance** (cited as F13-AC1…):
- AC1 A run finishing in another tab shows a toast and updates the open BoQ page within 2 s.
- AC2 A vendor gets the offer request by bell and email with a working deep link.
- AC3 Turning off email for "Offers" stops offer emails and keeps bell notifications.
- AC4 With onboarding emails on, a person who signs up and creates an org gets day 0's email in their language within
  the poll interval; the unsubscribe link, opened without signing in, stops the rest and shows the category off on
  the account page.

## F15 i18n, units, locale, currency

What language people see, and how quantities, money and dates are written. How the catalogues are built and checked:
[frontend](../architecture/frontend.md).

1. **Every UI string is translatable:** nothing user-facing is written in code; sentences, labels and lists come
   whole from the catalogue.
2. **Languages:** English (the default, D04) and Serbian in the Latin script (`sr`, formatted as `sr-Latn`; D155).
   Each person picks their language on the account page; a browser without the language cookie takes the
   account's language. A new language is a catalogue folder, no code change (P07, P35).
3. **Pseudo-locale** `en-XA` (accented, about 30 % longer) tests layout and missing keys; it is offered in the
   language picker only outside production.
4. **Engine messages:** questions, warnings and log entries carry a `code` and `params`; the UI shows
   `engine.{code}` in the person's language when the key exists, else the engine's English `message`.
5. **Domain vocabulary is data, not UI text:** item names, rule descriptions, code titles and dictionary term labels
   show as authored in the presets and are not translated.
6. **Locale formatting:** numbers, dates and relative times use the person's locale for UI chrome and the
   **project locale** for BoQ values and exports.
7. **Units:** the engine emits unit codes (`m`, `m2`, `m3`, `kg`, `t`, `nr`, `item`, …); the UI shows them from
   the units catalogue (`m2` → `m²`). Only the engine converts (BR-01). An imperial project's quantities are shown
   and exported in ft, ft², yd³, lb and short tons, converted by the engine after measuring and rounding (D-09,
   D156); every unit-system choice says so (C-45).
8. **Currency:** per org (default) and per project, and in the pricing module per estimate and offer request.
   Amounts round to the currency's minor units (BR-47); rates allow up to 4 decimals.
9. **Time:** stored in UTC. Pricing deadlines carry an IANA time zone and show in it and in the viewer's zone.
10. **Right-to-left** is not supported; layouts use logical CSS properties so it stays cheap.
11. **Org formats** (P35): decimal and thousands separators and the date format are org settings (Settings ›
    General), applied wherever BoQ numbers show: sheet, line detail, changes, viewer, previews, the share page
    and exports (TF-021). Currency, unit system and locale are set per project too. A new org's thousands
    separator is a narrow no-break space (U+202F, "3 800"); the decimal mark follows the locale ("12 450.75" in
    English, "12 450,75" in Serbian or German) ([design](../development/design.md)). Nothing assumes a country:
    no market is built into rules, the wizard or the UI.

Not built: a native review of the Serbian text, and engine log codes and answer options that stay in English; see
[known limitations](known-limitations.md#product-app-java-backend-worker).

**Acceptance** (cited as F15-AC1…):
- AC1 The pseudo-locale build shows no untranslated strings on the core screens (v1 criterion 11).
- AC2 Changing the user's locale changes UI number and date formats; BoQ values keep the project locale.
- AC3 Every engine question in the Duplex run renders from a message key (no fallback).

## F19 Platform admin console

One place for the people running the product to see every org, user and seat and how the product is used: who
signed up, who got stuck, who hits limits. `/admin`, its own layout, outside any org.

**Who.** Platform admins are users with `platformRole = "admin"`, set from the command line
(`npm run local:admin -- <email>` locally) or a database seed, never from the UI. They need two-step sign-in for
the console (D-47) and the single-session rule applies (BR-54). The role grants no access to org endpoints: an admin
who wants to use the product signs up an org like anyone else.

**Metadata only** (BR-57). The console shows account metadata, counts and usage: orgs, plans, seats, members,
project and BoQ counts, jobs, limits hit, activation steps, vendor and share-link counts. It never shows project
content: models, BoQ lines, item texts, decisions, offers, prices, file names or project names. `/admin/*` answers
`404` to a signed-in non-admin (whatever spelling of the path, `PlatformAdminGate`) and `401` when not signed in
(P54 Q51).

1. **Overview:** a period (7 / 30 / 90 days, custom) and tiles with trend lines: sign-ups, new orgs, active orgs
   (any run in the period), orgs by plan, orgs on a priced plan (price above 0), orgs on a trial, priced plans set
   by hand, revenue per month at the configured prices (D-21), seats used and available, active projects, models
   parsed, runs, processing minutes, Excel exports, share-link views, BoQs confirmed; modules add tiles through
   `admin.metrics`. Plan requests from owners are listed here and on the org page (D-19, E-25).
2. **Activation funnel:** sign-up → org created → setup wizard finished → first model ready → first BoQ generated →
   first saved version → first export or share link; conversion and median time per step (minutes under an hour),
   by sign-up week; click a step to list the orgs stuck there. The steps are the first audit event of each kind per
   org. Then **where sign-ups came from**: the period's new accounts by their sign-up page's `utm_source` (else
   `ref`; "none given" for the rest), at most 20, with how many own an org now (`AdminFunnel.signUpSources`). Below
   it, the **pilot measures** of the [overview](overview.md) for the same period (D-23, `GET /admin/measures`).
3. **Orgs:** name, country, plan, subscription status, trial end, seats, active projects and processing minutes
   against their limits, limit hits in the last 30 days, last activity, created, owner email, tags; sort, filter
   (plan, status, country, tag, "hit a limit", "inactive 30 days", "trial ends in 7 days"), search, CSV export.
4. **Org detail:** profile and settings; subscription and its history; plan version; effective entitlements with
   overrides; members (last active, active session, sign-up source); counts; usage per month and kind; limit events (a
   `LimitEvent` is written on every `402`); setup wizard progress; internal notes and tags. Actions, each with a
   required reason and audited: change plan (the `manual` billing provider), set a trial or a plan until a date (a
   pass; D-16), override an entitlement, set a billing discount (a regional level such as the Western Balkans, only for
   a firm whose company ID and invoice address were checked; DEC-437, [plans](plans-and-limits.md#paddle-payments)),
   suspend or reactivate. A suspended org shows a banner and the app hides
   every write; reads and billing stay (C-46).
5. **Users:** name, email, orgs and roles, vendor, last sign-in, created, sign-up source (the attribution its public
   sign-up sent). Action: end a user's active session.
6. **Vendors:** counts only, from the pricing module (`GET /pricing/admin/vendors`, D-62).
7. **Health:** failed jobs per day, job duration percentiles, billing webhooks the payment-provider seam refused
   and email bounces (emails the SMTP server refused for good at send time) in the last 30 days, and named links
   to the ops dashboards (at most ten, http or https; `opsLinks`; D-15, D-57). What isn't measured reads "not
   tracked yet", never 0.
8. **Support inbox and announcements** (D-57): Help → Contact support (`/help/contact`: subject, message, one of
   the person's orgs, the page they came from; five an hour) lands in `/admin/support` (open, handled, all) and is
   emailed to the support address (or each platform admin while none is set) with the sender as Reply-To; the admin
   answers by email and marks it handled. **Announcements** (`/admin/announcements`): a text (500 characters), an
   optional link, a level (information, warning, critical), a start and an end; every signed-in person sees the
   running ones at the top of every page until they dismiss one (per account). The list shows each one's state and
   dismissals; end now, edit, delete.
   **Contact form messages** (below the support inbox on `/admin/support`): messages from the public site's contact
   form (below), open, handled or all, newest first, with the sender, company, country, topic, language, page, where
   they came from and whether the human check passed or was skipped; answer by email, mark handled or open again
   (`GET /admin/contact-messages`, `PATCH /admin/contact-messages/{messageId}`).
9. **Plans and platform settings** (P57): the plans table and editor, with each change's effect on the orgs on the
   plan shown before saving and new terms published as a plan version (D-18); details in
   [plans and limits](plans-and-limits.md). Platform settings: the platform currency (ISO 4217), whether anyone may
   sign up, the session idle expiry (15 minutes to 7 days, 12 h by default; D-13), the support email (shown in Help,
   under the sign-in and legal pages and with errors that say to contact support; `GET /support`; D-11), the terms
   and privacy texts in Markdown (each publish a new version, `PUT /admin/legal/{kind}`; a new terms version asks
   every account to accept it; the sign-up switch warns while either is unpublished; D-10), and whether orgs may
   switch on the bSDD lookup and the name suggester (E-29, D210). Every change needs a reason and is audited
   (`plan.created`, `plan.updated`, `plan.deleted`, `platform.settings_changed`, `platform.legal_published`).

Also: every admin read is audited with `actorKind: "platform_admin"` (Q59, TF-156): `admin.overview_viewed`,
`admin.funnel_viewed`, `admin.measures_viewed`, `admin.health_viewed`, `admin.orgs_listed`, `admin.orgs_exported`,
`admin.org_viewed`, `admin.notes_viewed`, `admin.users_listed`, `admin.plans_viewed`, `admin.settings_viewed`,
`admin.plan_requests_listed`, `admin.support_listed`, `admin.contact_listed`, `admin.announcements_listed`. Support,
contact and announcement changes are audited without their text (`admin.support_handled`, `admin.support_reopened`,
`admin.contact_handled`, `admin.contact_reopened`, `admin.announcement_created`,
`admin.announcement_updated`, `admin.announcement_deleted`). Actions also appear in the org's own audit log; ending a
session (`admin.session_ended`) in the log of each of the person's orgs. A trial ends on a day in UTC (TF-153). For
everyone signed in: `POST /support/messages`, `GET /announcements`, `POST /announcements/{announcementId}/dismiss`.
API: `openapi.yaml` `/admin/*`. Not built: see [known limitations](known-limitations.md#product-app-java-backend-worker)
(revenue is configured prices, bounces at send time only, no threaded support, announcements to everyone).

**Public contact form.** The site's `/{lang}/contact` page (the component `features/contact/contact-form.tsx`,
`ContactForm({ locale, defaultTopic })`) asks for a name, a work email, the company and country (optional), a topic
(demo, prices and plans, joining the pilot, partnership, help with an account, something else), a message (5,000
characters) and consent to be contacted (required; next to a link to the privacy notice), with the human check's
widget when configured. It sends the page's language and path and the page's own `utm_*` and `ref` (no cookies) to
`POST /contact` (no account). The message is kept for the platform admin (above) and emailed to the operator:
`BOQLET_CONTACT_TO`, else the support address, else each platform admin, with the sender as Reply-To. Abuse
controls: a signed form token (`GET /contact`; a form sent within 3 s is a bot's), a hidden field, the human check,
5 messages an hour per source address and 3 per sender email ([security](../architecture/security.md#public-contact-form)).
**Retention:** a message is deleted 12 months after it arrived (hourly, with its unsent email); the sender's IP
address is never stored.

**Acceptance** (cited as F19-AC1…):
- AC1 A non-admin calling any `/admin/*` endpoint gets `404` (isolation suite).
- AC2 The org table's seats, active projects and processing minutes equal the org's own usage page.
- AC3 An org that hit `activeProjects` appears under "hit a limit" with the time of the hit.
- AC4 Changing an org's plan from the console needs a reason, takes effect at once and shows in the org's audit log.
- AC5 A plan change applies at once to every org on it, or, for new terms, at renewal or never (D-18); the editor
  shows the orgs over a lowered limit before saving; the default plan can't be unset or deleted.
- AC6 A plan or an override accepts only the keys the backend enforces.
- AC7 No `/admin/*` response contains project names, file names, line descriptions or prices.
