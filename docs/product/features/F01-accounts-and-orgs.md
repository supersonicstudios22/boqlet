# F01 Accounts, organisations, members

> **Status (2026-12-01):** Partly built. Public sign-up and self-service password reset by email (P57; sign-up is a platform setting the platform admin opens, off by default; basic bot protection: a hidden field, a minimum fill time measured by the server from a signed form token (review D-12) and throttling per address and per email; `NativeAuthController`, `apps/app/src/auth/adapters/native-links.tsx`). A person owns at most as many orgs on a plan as it allows (`ownedOrgsPerUser`, Free: 1; `402 limit_reached` when creating another, and when someone is made owner of, or accepts an owner invitation to, an org on a plan where they already own that many; review D-14). Orgs, invitations (at most 20 invitation mails an hour per org; an invitation over the plan's seats is refused), roles, multi-org, single session and takeover are built (native sign-in, P50). Every new account accepts the terms of use (a checkbox on the set-password and invitation forms; the version and time are stored and audited), and a newer published version asks everyone to accept it again (review D-10). Account events are audited (password set or reset, terms accepted, session opened and ended, failed sign-in); a takeover is written into each of the user's orgs with both device labels, and so is a change to the second factor (`user.mfa_enabled`, `user.mfa_recovery_codes_regenerated`, `user.mfa_disabled`; an account event for a person in no org; QA BUG-013); the members list shows when each member was last active (TF-044, TF-114, TF-118, TF-043, TF-076). Owners and admins keep teams on Settings › Members (a name, a default project role, people; every member sees them), and an invitation can name projects to join on accepting, each with its own project role (review D-31, E-38); a project's members list says which team added someone. Two-step sign-in (review D-47, D188): an authenticator app (TOTP) with ten one-time recovery codes, added and removed on the account page with a current code; sign-in then asks for a code, after a password and after an organisation's SSO alike (D300), a reset link sets the password without signing in; platform admins need it to use the console; an org may require it of its members (Settings › General, `requireMfa`): a member without it is taken to the account page's two-step section and opens nothing else until it is on (QA BUG-015). Owners and admins export the organisation's data on Settings › General (a zip written in the background: presets with every version, projects, models with their original files, BoQs with their versions, line edits, manual lines, decisions and the audit log; kept 7 days), also while it is suspended; a person deletes their own account on the account page (typing their email), which anonymises them as "Deleted user" wherever they are named and is refused while they are an organisation's only owner (review D-48, D190). Enterprise sign-in per org (review D-51, D192, D193): an owner verifies email domains (DNS TXT), connects an OpenID Connect provider (Settings › Sign-in; sign-in by email routes there, `/sso/callback`, accounts made just in time, optionally required for the domain) and gives the provider a SCIM 2.0 token (`/api/v1/scim/v2`: Users are the org's people, Groups its teams; deprovisioning removes the membership and ends the session). SAML is not built.
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - Bot protection is basic (P57): a hidden field, a 3 s minimum measured by the server from a signed form token (review D-12) and throttling; no captcha or proof-of-work provider is plugged in (`HumanCheck`).
> - The terms of use and the privacy notice are placeholders until the owner's texts are published (review D-10); acceptance is recorded either way.
> - Ownership transfer is "make someone owner" (owner only, `Orgs.java`); no separate transfer action.

## Purpose

Anyone can sign up, create their firm's organisation and invite colleagues. One login works
across several orgs and, with the pricing module, as a vendor. There are no logged-in guests (P28).

## Stories

- As a visitor, I sign up with email (and whatever methods the chosen auth provider offers) and
  land in onboarding.
- As a new user with no org, I create an org (name → slug) and start on the Free plan.
- As an owner/admin, I invite colleagues by email with a role; they get an email link.
- As an invitee, I open the link, sign in or sign up, and join the org.
- As a user in several orgs, I switch orgs from the top bar. The URL carries the org slug.
- As an owner, I change roles, remove members, transfer ownership.
- As any user, I edit my name and locale.
- As a user signing in while my account is open on another device, I'm told where it is open
  and confirm ending that session before I continue (P22).

## Behaviour

1. **Sign-up / sign-in is delegated to the auth adapter** (P10). The app never shows a
   password form of its own unless the chosen provider requires embedded forms. After
   authentication the frontend calls `GET /me`.
2. `GET /me` returns `{user, memberships: [{org, role}], session, modules: {…}}`; modules add
   their own fields under `modules` (pricing: `{vendor, linkedFirms, openRequests}`).
   The backend creates the `User` row on first sight of a new `authSubject` (just in time).
3. **Routing after sign-in:**
   - pending invitation token in the session → accept it, go to that org;
   - else one membership → `/{orgSlug}`;
   - else several → the last-used org (stored client-side), else an org picker;
   - else a module account kind only (pricing: a vendor with no org) → that module's area (`/vendor`);
   - else → `/onboarding` (create org).
4. **Create org:** name required; slug suggested from the name (lower-case, `a-z0-9-`, 3–40
   chars), editable, unique (`409 slug_taken`). The creator becomes `owner`. The org starts on
   the default plan (Free). A person may own as many orgs on the default plan as its
   `ownedOrgsPerUser` allows (Free: 1, P57); another is `402 limit_reached`, and a taken slug is
   still `409` first. Optional fields at creation: default currency, unit system and
   country, used for project defaults. Onboarding shows the slug as the org's **web address**
   (`booqlet.com/{slug}`), derived from the name as it is typed and editable behind "Change"; a
   name with no letter a–z or digit suggests none and asks for one (never "000"). Country and
   currency are searchable pickers by name in the person's language (`Intl.DisplayNames`) that
   store the ISO code ("Ireland" → `IE`); org settings and the project forms use the same
   pickers (review C-29). When the new org's plan has seats for colleagues, onboarding's second
   step invites them (emails and an org role each, "Skip for now"; review C-30,
   `features/orgs/invite-step.tsx`); on a one-seat plan (Free) it goes straight to the wizard and
   the first step says invitations come from Settings › Members when the plan allows.
5. **Invite:** email + role. `seats` is checked when sending (`402 limit_reached` with
   `limit: "seats"`). Pending invitations count towards seats. Inviting an email that is
   already a member returns `409 already_member`. Invitations expire after 14 days and can be
   resent (new token) or revoked. The email names the inviter, the org, the role and says in one
   line what boqlet is (review C-31).
6. **Accept:** the signed-in user's email must match the invitation email
   (case-insensitive). Otherwise the page explains it and offers "sign in with another account".
   The invitation page names the inviter; for an address **without an account** its main action
   is "Create your account and join": a name and a password, and the account is made, signed in
   (C-28's `signIn`) and joined in one screen, then the org's page (review C-31). An address with
   an account signs in to accept, as before (`hasAccount` on the invitation preview).
7. **Roles:** see `docs/domain/permissions.md`. Changing one's own role is not allowed. The
   last owner can't be removed or demoted (`409 last_owner`). Making someone owner (and accepting
   an owner invitation) counts the orgs they already own on this org's plan: at the plan's
   `ownedOrgsPerUser` it is `402 limit_reached` with that person's id in `details.userId`, and the
   dialog says "This person already owns …" (review D-14, DEC-70).
8. **Remove member:** their project memberships in this org are removed. Their past actions
   stay in the audit log with their name.
9. **Delete org (owner):** type the org name to confirm. Status becomes `deleting`. Data is
   removed within 30 days (BR-52). Members are notified.
10. **One active session per account** (P22, BR-54). After the auth adapter signs the user
    in, the app opens a session (`POST /sessions` with a device label such as "Chrome on
    Windows"). If the account has another active session, the API answers
    `409 session_active` with that session's device label, approximate place (country/city
    from the IP, when known) and last activity. The screen says: "You're signed in on Chrome
    on Windows (Belgrade), last active 3 minutes ago. Continue here and sign out there?"
    - **Continue here** → `POST /sessions {takeover: true}`: the other session is ended. Its
      next request gets `401 session_replaced`, and an SSE event `session.revoked` shows it
      "You were signed out because your account was opened on another device".
    - **Cancel** → signs out here; nothing changes on the other device.
    A session counts as active until sign-out, takeover, or a time without any request: 12 hours
    by default, set by the platform admin (15 minutes to 7 days), and an org may choose a shorter
    one for its members in General settings ("Sign members out after inactivity"; someone in
    several orgs gets the shortest; review D-13). The question names the other session's
    browser and system ("Chrome on Windows") from the User-Agent it was opened with. Tabs of one browser share one session. Applies to every account: members,
    vendors and platform admins. Takeovers are audited (`session.replaced`, both device
    labels) so an owner can see an account being passed around. The session is the backend's
    own record, whatever the auth provider (07-backend D1).

11. **Public sign-up and reset (native sign-in, P57).** While the platform admin has sign-up
    open, `/sign-up` without a link asks for an email; the backend emails a one-hour link to
    set the password (`/sign-up?token=…`), which proves the address, and the account is made
    when the password is set. An address with an account gets an email saying so instead. A
    hidden field filled in, or a form sent within 3 seconds, is accepted and sends nothing.
    Sign-in links to "Forgot your password?" (`/reset-password`): an account with a password
    gets a one-hour reset link (`&reset=1`, no name field); setting it ends the active session.
    Both answer `202` whatever the address, and are throttled (20 requests per address and 3
    per email in 15 minutes, `429 auth_throttled`). Closed, `/sign-up` says accounts come from
    setup links and invitations, and sign-in shows no sign-up link.
    The set-password form names the address the link is for (`POST /auth/setup-link`) and checks
    the 15-character rule on the page, in words ("12 / 15 characters"), not with the browser's
    bubble. **Setting the password signs the account in** (`signIn` on `POST /auth/set-password`,
    review C-28): the person goes straight on to onboarding, or back to the invitation, without
    a second sign-in. A new account has no other session and a reset has just ended them, so the
    single-session rule (P22) holds without a takeover question.

## Screens

- `/sign-in`, `/sign-up`, `/reset-password` (auth adapter pages), `/session-conflict` (the takeover question),
  `/onboarding` (create org, then the setup wizard, F16), `/invite/[token]`.
- `/{org}/settings/general`, `/{org}/settings/members` (members table: name, email, role,
  joined, last active; invitations table: email, role, sent, expires, resend/revoke).
- `/account` (name, locale, my orgs, leave org).
- Org switcher in the top bar.

## Edge cases

- A user invited to two orgs accepts both. Both appear in the switcher.
- An invitation is accepted after the org hit its seat limit (e.g. after a downgrade): accept
  still works, because the seat was counted when it was sent.
- An email change at the auth provider: matching is by `authSubject`, and the email is updated
  on the next `GET /me`.

## API

`GET /me`, `PATCH /me`, `GET /orgs`, `POST /orgs`, `GET /orgs/{orgId}`, `PATCH /orgs/{orgId}`,
`DELETE /orgs/{orgId}`, `GET /orgs/{orgId}/members`, `PATCH /orgs/{orgId}/members/{userId}`,
`DELETE /orgs/{orgId}/members/{userId}`, `GET /orgs/{orgId}/invitations`,
`POST /orgs/{orgId}/invitations`, `DELETE /orgs/{orgId}/invitations/{invitationId}`,
`POST /orgs/{orgId}/invitations/{invitationId}/resend`, `GET /invitations/{token}`, `GET /invitations/{token}/state`,
`POST /invitations/{token}/accept`, `POST /sessions`, `DELETE /sessions/current`,
`GET /sessions/current`.

## Acceptance criteria

- [ ] A new user can sign up, create an org and land on its empty dashboard in under a minute.
- [ ] An invited user with a different email address cannot accept the invitation.
- [ ] Inviting beyond the seat limit returns `402` with `limit: "seats"`, and the UI shows the upgrade prompt.
- [ ] The last owner cannot leave or be demoted.
- [ ] Signing in on a second browser shows the takeover question; continuing ends the first session (its next request gets `401 session_replaced` and it shows the signed-out message within 5 s); cancelling leaves the first session working.
- [ ] A user in two orgs switches between them, and every request after the switch uses the new org.
- [ ] Every action above writes an audit event (`member.invited`, `member.joined`, `member.role_changed`, `member.removed`, `org.created`, `org.updated`).
