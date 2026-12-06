# F02 Projects

> **Status (2026-12-02):** Partly built. A project is staffed in one step from its settings: a team of the org (its people with the team's default role), another project's members (with their roles there), or people one by one; ticked members leave together, the project keeping a lead; someone already on the project keeps their role (review D-31). Dashboard cards list their counts as label and value rows: BoQs with the confirmed ones, questions open with the blocking ones (`counts.openQuestions`), reviews when there are some; each Needs-you row's title is its link (review C-50). A team view for owners, admins and leads, and an opt-in project-wide "Needs you" (review D-30, D173). Create (with rule set, classification and dictionary pickers prefilled from "Default for new projects" and the language seed, `GET /orgs/{orgId}/project-defaults`, review E-36), settings (with the default presets, review A-44; their unit test, G-015), members, archive, dashboard "Needs you" and the sample project are built. Every new org gets the sample Duplex when it is created (review C-34): its one example decision is by the system user "boqlet sample", the party wall's volume contradiction is left open, and it uses "Duplex project answers"; "Explore the sample" is on the dashboard and the projects list. An archived project keeps `archive` (to restore it) and still allows revoking share links and promoting a name answer (P54 Q42, Q53; `permissions.md`).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - An imperial project shows and exports quantities converted after measuring (review D-09, D156; [F15](F15-i18n-units-locale.md)), but there are no imperial presets or descriptions: a rule written in m² stays an m² rule. See [known limitations](../known-limitations.md).

## Purpose

A project is one building or job. It holds the models, BoQs and decisions, and decides
who works on it.

## Stories

- As a member, I create a project with a name, optional code and client, and pick its
  currency, unit system and default presets.
- As a project lead, I add colleagues with project roles. People outside the firm get share
  links (F18), not accounts (P28).
- As a member, I see a dashboard of my projects with what needs attention (questions waiting,
  reviews requested, BoQs with new model versions).
- As a lead, I archive a finished project. It becomes read-only and stops counting as active.

## Behaviour

1. **Create:** checks `activeProjects` (`402`). Fields: name (required), code, client, country,
   address, currency (default org), unit system (default org), locale (default org). The creator
   becomes `lead`. Who may create is an org setting, `projectCreation` (review C-32, DEC-72):
   `everyone` (the default, every org role) or `leads_and_admins` (owners, admins and people who
   lead an active project of the org; anyone else gets `403 forbidden` with
   `details.setting: "projectCreation"`). A sample project stays open to everyone, and leading
   one doesn't make its creator a lead for this setting (QA BUG-006).
2. **Default presets:** rule set version, classification versions (zero or more, ordered:
   the first is the default grouping), dictionary versions (ordered, most general first).
   Defaults prefill new BoQs. Initial defaults: the org presets a library editor chose as
   **Default for new projects** (one rule set; any number of classifications and dictionaries;
   review A-45, D107), else the system "As modelled" rule set, the global seed dictionary and
   no classification. The global seed is always first; when the project's locale has a language seed
   (`seed-nl`, `seed-de`, `seed-fr`, `seed-sr`: "nl-NL" gives `seed-nl`) it follows (review D-06, D147). Starring is only a favourite and saving a draft never changes the
   choice. After the setup wizard (F16) the defaults are the presets it published. Defaults only prefill:
   every BoQ can use other presets (F04 §1–2, P19). Defaults are **versions**, never "the
   latest" (BR-07, DEC-44, D106): project settings › **Defaults for new BoQs** picks the
   preset and version; a newer published version shows as "version n is published" with
   **Use version n**, an archived default as a warning (it keeps working). BoQs already made
   keep their inputs: each moves from its Setup tab or the BoQ header ("Use version n"), or
   all of them from the preset's Where used (**Move working BoQs to version n**, F10 §9).
3. **Project dictionary:** created automatically (an empty project-layer dictionary preset)
   and always applied as the most specific layer. Edited in the project's Library tab (F10).
4. **Members:** add org members by picking them (`lead`, `estimator`, `approver`, `viewer`).
   Only org members can be project members (P28).
5. **Dashboard** (`/{org}`): project cards with name, code, status, last activity, and counts:
   blocking questions, versions in review, BoQs confirmed / working. A "Needs you" list
   aggregates: reviews assigned to me, runs of mine that need input, new model versions for my BoQs,
   failed jobs (a failed parse names its model and version and opens it; any failed job can be dismissed,
   and a failed parse leaves on its own once its version is removed or parsed again, review C-39). Someone who
   leads a project (owners and admins lead every one) may tick "Also my projects' reviews and questions" (the
   preference `needsYouProjectWide`, review D-30): every review waiting and every run needing answers in those
   projects is listed too, not only what is addressed to them. A member who sees only their own projects and has none yet reads "You haven't
   been added to a project yet", with the org's owners and admins by name to ask, and the private
   sample to learn with; "Start your first project" is the owners' and admins' empty state
   (review C-32).
5a. **Team view** (`/{org}/team`, review D-30, LEAD-010): for owners and admins over every active project, for a
   member over the projects they lead (the nav shows "Team" to them only; others `403`): open reviews (who submitted
   to whom, in review or approved and not saved, since when), BoQs with unanswered blocking questions, BoQs whose
   working version uses an older model version than the latest, and the confirmations of the last 30 days; filters
   by project and by person (who submitted, reviews, approved, generated, created or confirmed). Sample projects are
   left out. `GET /orgs/{orgId}/team`.
6. **Project overview** (`/{org}/projects/{id}`): models with latest version and status, BoQs
   with status (working, with the last saved version's label, or confirmed), recent activity
   (from the audit log). Modules may add cards (extension point `project.overviewCards`).
7. **Archive:** always allowed (modules are told through the `project.archived` event). Archived projects are read-only (all writes →
   `409 project_archived`) and can be restored if `activeProjects` allows.

## Screens

- `/{org}` dashboard; `/{org}/projects/new`; `/{org}/projects/{projectId}` overview;
  `/{org}/projects/{projectId}/settings` (general, defaults, members, danger zone).

## Edge cases

- A default preset version is archived in the Library. The project setting shows a warning
  and new BoQs need another choice.
- Unit system change after BoQs exist: affects future runs only. Existing runs keep their
  units, and the next run of each revision shows the converted values.

## API

`GET /orgs/{orgId}/projects`, `POST /orgs/{orgId}/projects`, `GET /projects/{projectId}`,
`PATCH /projects/{projectId}`, `POST /projects/{projectId}/archive`,
`POST /projects/{projectId}/unarchive`, `GET /projects/{projectId}/members`,
`POST /projects/{projectId}/members`, `PATCH /projects/{projectId}/members/{userId}`,
`DELETE /projects/{projectId}/members/{userId}`, `GET /projects/{projectId}/audit`,
`GET /orgs/{orgId}/attention` (the "Needs you" list), `GET /orgs/{orgId}/team` (the team view, review D-30).

## Acceptance criteria

- [ ] Creating a project beyond `activeProjects` returns `402`; archiving one frees the slot.
- [ ] A member without a project role doesn't see the project in lists and gets `404` on direct access.
- [ ] Adding a project member accepts org members only; an email of someone outside the org is refused with a hint to use a share link.
- [ ] An archived project rejects writes with `409 project_archived` and shows a read-only banner.
- [ ] The dashboard's "Needs you" list shows a review request within 5 seconds of submission (live update).
- [ ] An owner sees every open review of the org in the team view, a lead those of the projects they lead; with "Also my projects' reviews and questions", Needs you lists them too (review D-30, `orgs.test.ts`).
