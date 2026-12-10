# Permissions

Kinds of principal (P28): **org users** (an org role, and a project role per project),
**public-link visitors** (no account, one share link), **platform admins** (the operator's
console only) and, with the pricing module, **vendor users** (reach only what firms send or
share with them). There are no logged-in guests. One user can be an org user and a vendor in
different contexts. Every signed-in principal has one active session (BR-54).

The backend enforces every rule here on every request. The frontend hides what the user may not
do, using `GET /me` and the `permissions` object returned with each project and BoQ. Hiding in
the UI is never the security boundary.

The org and project role tables below match the code. Project
permission keys are computed in `services/api/src/main/java/com/boqlet/api/project/ProjectAccess.java`;
org checks use `OrgAccess` (billing owner only; usage and settings owner and admin; setup owner,
admin and library editor; making someone owner, owner only). A library editor reads, without a project role, a
preset's use in every project, the answers across projects (and promotes from them) and the Library's part of the
org audit; the projects themselves stay hidden (`404`) unless they are on them (review D-26, LEAD-005, LEAD-018), except the org's sample projects, which they open as a viewer so the setup wizard and the Library can preview on them (D319). Members with no project role get
`404`. Approvers confirm only with approval on; four-eyes answers `403 four_eyes`. The platform
role is `users.platform_role = 'admin'`. **Vendor users** exist with the pricing module (WP-D16): a person with a
boqlet account and a vendor profile (`pricing.vendor_profiles`), signed in with the same native sign-in and session as
everyone (BR-54), checked by the module's own `PricingAccess.vendor` on every vendor route (anyone else: `404`).

## Org roles

| Action | owner | admin | library_editor | member |
|---|---|---|---|---|
| Rename org, change settings (incl. `approvalRequired`, `fourEyes`, `onlyChosenReviewers`, `approverNotSaver`, `libraryApproval`, `presetPolicy`, `publicLinksAllowed`, formats) | ✓ | ✓ | | |
| Billing, plan, see invoices | ✓ | | | |
| Delete org | ✓ | | | |
| Export the org's data (`POST /orgs/{orgId}/data-exports`; also while the org is suspended; review D-48) | ✓ | ✓ | | |
| Invite / remove members, change roles (an invitation may name projects to join, with a project role; review D-31) | ✓ | ✓ | | |
| Teams: create, edit (name, default project role, people), delete (`/orgs/{orgId}/teams`, `/teams/{teamId}`; review D-31) | ✓ | ✓ | | |
| Teams: see them (to add one to a project) | ✓ | ✓ | ✓ | ✓ |
| Make someone owner | ✓ | | | |
| Create projects (org setting `projectCreation`; with `leads_and_admins`, a library editor or member only while they lead an active project of the org, the sample project not counted (QA BUG-006); a sample project always, review C-32) | ✓ | ✓ | ✓ | ✓ |
| See all projects | ✓ | ✓ | | |
| Team view (`GET /orgs/{orgId}/team`, review D-30): owners and admins every active project; a library editor or member the projects they lead, else `403` | ✓ | ✓ | lead | lead |
| Library: view org presets | ✓ | ✓ | ✓ | ✓ |
| Library: where a preset is used, in every project (names; a library editor opens only projects they are on; review D-26) | ✓ | ✓ | ✓ | projects they are on |
| Library: create, edit, publish, archive and un-archive org presets (with `libraryApproval` on, publish is submit; review D-27, D-35) | ✓ | ✓ | ✓ | |
| Library: approve a submitted company preset (publishes it) or send it back; never one's own submission (`403 four_eyes`; review D-27) | ✓ | ✓ | ✓ | |
| Library: preview a preset on a model of a project they can see (any project role; P54 Q43) | ✓ | ✓ | ✓ | ✓ |
| Library: preview names in a model with an unsaved dictionary (`draftDictionaries`, D97) | ✓ | ✓ | ✓ | as lead or estimator of the model's project |
| Promote a decision to the company dictionary (from any project of the org, also one they are not on: review D-26) | ✓ | ✓ | ✓ | |
| See the answers across projects (`GET /orgs/{orgId}/answers`: every active project's answers, by name, with the decisions to promote) and the proposals; accept or decline a proposal (review D-24, D-26) | ✓ | ✓ | ✓ | |
| Propose a project's answer for the firm (review D-24; a member as the project's lead or estimator) | ✓ | ✓ | ✓ | as lead or estimator |
| Finish the setup wizard (F16) | ✓ | ✓ | ✓ | |
| See org usage | ✓ | ✓ | | |
| See org audit log (a library editor: the Library's part, presets, promotions and proposals; review D-26) | ✓ | ✓ | ✓ | |
| See and revoke every share link of the org | ✓ | ✓ | | |
| Enterprise sign-in (review D-51): see the email domains, the SSO connection (never its client secret) and when the SCIM token was made and used (Settings › Sign-in) | ✓ | ✓ | | |
| Enterprise sign-in: claim, verify and remove domains; configure, turn on, require or remove SSO; make, replace and revoke the SCIM token (shown once) | ✓ | | | |

An org must always have at least one owner. The last owner can't leave or be demoted. Anyone may delete their own account (`DELETE /me`, review D-48), except an org's only owner (`409 last_owner`) and the platform's only admin (`409 last_platform_admin`).

**An org's identity provider (review D-51)** is a principal of its own, never a person: its SCIM token
(`/api/v1/scim/v2`) acts on that org only. It adds people whose addresses are in the org's verified
domains (with the SSO connection's default role, never owner), deactivates or deletes them (the
membership goes, their session ends, the account and its audit stay; the last owner can't be
deprovisioned) and keeps teams' members as its groups (projects keep theirs, DEC-218). Its changes are
audited with actor kind `system`. An SSO sign-in that adds someone to the org is that person's own
action (`member.joined`, `via: sso`), with the connection's default role.

## Project roles

Org owners and admins act as `lead` on every project. The creator of a project becomes its
`lead`. Project roles are given to org users only.

| Action | lead | estimator | approver | viewer |
|---|---|---|---|---|
| See project, models, BoQs (working and saved versions), explanations, viewer, change reports (compare runs, the Changes tab; review C-14), exports | ✓ | ✓ | ✓ | ✓ |
| Edit project settings, defaults, archive | ✓ | | | |
| Manage project members: one at a time, or in one step people, a team or another project's members (`members/bulk`; someone already on the project keeps their role), and several off at once (`members/remove`, the project keeps a lead; review D-31) | ✓ | | | |
| Create models, upload versions, edit scope | ✓ | ✓ | | |
| Create BoQs, edit inputs, generate runs | ✓ | ✓ | | |
| Answer questions (project decisions) | ✓ | ✓ | | |
| See how the org's other projects answered a question (`otherAnswers`; such a project is named only to whom can see it, review D-24) | ✓ | ✓ | ✓ | ✓ |
| Edit lines (quantity, text, unit, section, order, exclude), add manual lines, import edits from Excel | ✓ | ✓ | | |
| Edit project-layer presets (project dictionary, patches) | ✓ | ✓ | | |
| Save version (approval off) | ✓ | ✓ | | |
| Submit for review (approval on) | ✓ | ✓ | | |
| Approve / request changes / save the approved version (approval on) | ✓ | | ✓ | |
| Confirm a BoQ | ✓ | | ✓² | |
| Reopen a confirmed BoQ | ✓ | | | |
| Create and edit share links (F18) | ✓ | ✓ | ✓ | |
| Revoke any share link of the project | ✓ | | ✓ | |
| Project audit log | ✓ | | ✓ | |

² Approvers confirm only when approval is on; otherwise confirming is the lead's.

**An archived project** is read-only (`409 project_archived`), with three exceptions (P54): the
lead may still restore it (`archive` stays `true`, Q53), the lead or an approver may revoke its
share links (`revokeShares` stays `true`, Q42), and an org owner, admin or library editor may
promote a name answer of it to a company dictionary (an org action, Q42). Everything else is
refused, its BoQs' archive and restore and review comments included (TF-012).

**Permission keys** in the `permissions` object of a `Project` (UI hints; the API enforces
anyway). Every implementation returns exactly these keys, `false` for every write while the
project is archived except `archive` and `revokeShares` (above):

| Key | Rows above |
|---|---|
| `view` | See project, models, BoQs… |
| `edit` | Edit project settings, defaults |
| `archive` | Archive and restore (lead) |
| `manageMembers` | Manage project members |
| `editModels` | Create models, upload versions, edit scope |
| `editBoqs` | Create BoQs, edit inputs, generate runs |
| `answerQuestions` | Answer questions |
| `editLines` | Edit lines, manual lines, import edits |
| `editPresets` | Edit project-layer presets |
| `saveVersion` | Save version (approval off) / submit for review (approval on) |
| `approve` | Approve, request changes |
| `confirm` | Confirm a BoQ |
| `reopen` | Reopen a confirmed BoQ |
| `share` | Create and edit share links (`false` on an archived BoQ's revision permissions, D100) |
| `revokeShares` | Revoke any share link of the project |
| `seeAudit` | Project audit log |

Four-eyes (org setting `fourEyes`, plan feature `approvalWorkflow`, only with approval on): the
user who submitted a version cannot approve or save it, even as lead. Two more options of the approval (review D-28,
DEC-61, LEAD-009): **Only the chosen reviewers may approve** (`onlyChosenReviewers`): approving and requesting changes
are left to the reviewers the version was sent to, so an owner or admin who wasn't asked gets `403 not_chosen_reviewer`
(the revision's `approve` permission is `false` for them), and an approver who wasn't asked can't end the review by
Withdraw either (`withdraw` `false`, `403 not_chosen_reviewer`; Withdraw stays with the submitter, estimators, leads
and the reviewers asked; QA BUG-009); **strict four-eyes** (`approverNotSaver`): the approved
version is saved by another approver or lead, not its approver (`403 approver_not_saver`, `saveApproved` `false`).
Both are off by default: any approver or lead approves, as F09 has it ([features-boq.md](../product/features-boq.md)). Library changes have their own switch
(`libraryApproval`, any plan; review D-27): a company preset is submitted and approved by another owner, admin or
library editor, and a promotion is a proposal someone other than its proposer accepts.

Sharing a version that is not saved (review A-46, D105): with approval on, only the project's lead or
an approver (an estimator gets `403 approval_required_for_share`, `required: approver`); with the org
setting `shareOnlySavedVersions`, nobody (`403 saved_versions_only`). Saved versions and "latest saved"
links stay open to everyone with `share`. A revision's permissions carry `shareWorking` for it.

Members of the org with no project role and no admin rights don't see the project at all (it
isn't listed, and direct access returns `404`, not `403`, so its existence isn't revealed).

## Public-link visitors

No account. With a valid token they read, through `/public/shares/{token}/*`, only what the
link includes (F18, BR-56). Nothing else, and no writes.

## Platform admins

`User.platformRole = "admin"`. They reach only `/admin/*` (F19): metadata, counts, usage,
subscription and entitlement changes, notes, ending a user's session. They have no access to
org endpoints or project content by that role (BR-57). Signed-in non-admins get `404` on `/admin/*`; without a session (or with one that ended) it
answers `401` like every other route (P54 Q51, TF-081).

## Pricing module (P36)

The pricing module is built and optional ([modules](../architecture/modules.md)). These rules apply
while it is switched on; the module enforces them in its own `PricingAccess`, on its own `/pricing/*`
endpoints.

| Action | owner | admin | library_editor | member |
|---|---|---|---|---|
| See the vendor directory and vendors' shared price lists | ✓ | ✓ | ✓ | ✓ |
| Invite and edit vendors | ✓ | ✓ | ✓¹ | ✓¹ |
| Remove vendors | ✓ | ✓ | | |
| See org pricebooks | ✓ | ✓ | ✓ | ✓ |
| Edit org pricebooks | ✓ | ✓ | ✓ | ✓³ |
| Module settings | ✓ | ✓ | | |

¹ While `membersCanInviteVendors` is on (default). ³ While `membersCanEditPricebooks` is on (default off).

| Action | lead | estimator | approver | viewer |
|---|---|---|---|---|
| See the Pricing tab (estimate) and offer requests, offers, comparisons | ✓ | ✓ | ✓ | |
| Edit the estimate | ✓ | ✓ | | |
| Send, update, close offer requests; use offer rates in the estimate | ✓ | ✓ | ✓ | |

**Vendor users** reach only `/pricing/vendor/*`, `/pricing/vendor-invitations/*` and their own
pricebooks. A vendor link grants a firm nothing over the vendor except seeing the one price list
the vendor chose to share with it (read-only; changing it is `403`, and once the link is removed or the module off,
`404`). Every vendor read is keyed on the vendor's own user id through the firm's link to them: another vendor's
invitation, link, offer or pricebook is `404`. A vendor invitation is accepted only by the account of the invited
address (`409 email_mismatch`). The firm's side uses the tables above; "use offer rates in the
estimate" needs the estimate's edit roles (lead, estimator), as every estimate change does; sending, updating and
closing offer requests are lead, estimator and approver.

| Action | Vendor |
|---|---|
| Manage their own pricebooks and remembered matches | ✓ |
| Choose which price list each linked firm sees (or none) | ✓ |
| See an offer request's firm, name, message, deadline, attachments and its lines (current update) | ✓ |
| See other requests' lines, other vendors, other offers, models, viewer, explanations | ✗ |
| Create / edit / submit / withdraw their offer while the request is open; Excel round-trip; decline | ✓ |

## System actions

The system actor can: close offer requests at their deadline, expire invitations, retry jobs,
expire sessions, and write usage and audit events. System actions are audited with
`actorKind: "system"`: an expired invitation as `member.invitation_expired` in its org's log, an expired idle
session as the account event `session.expired`.

## Errors

| Situation | Response |
|---|---|
| Not signed in | `401 unauthenticated` |
| Session ended by a sign-in elsewhere | `401 session_replaced` |
| Resource exists but the user may not know it (other org, project without access, module off) | `404 not_found`, the same body as an id that doesn't exist (D99) |
| Resource visible but the action is not allowed by role | `403 forbidden` with `{"required": "approver"}` |
| Allowed by role but refused by an org setting (`projectCreation: leads_and_admins`) | `403 forbidden` with `{"setting": "projectCreation"}` (review C-32) |
| Allowed by role but blocked by state | `409` with a specific code (`revision_locked`, `boq_confirmed`, `invalid_transition`, `deadline_passed`) |
| Blocked by plan | `402 limit_reached` |
