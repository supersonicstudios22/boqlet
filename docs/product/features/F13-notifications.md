# F13 Notifications

> **Status (2026-12-02):** Built (core kinds). Job notices name what happened to what (review C-49, D141): a failed parse "Garage v2 (S13.ifc) could not be processed: file cut short", an export by its BoQ and file, every notice its project (under the text in the bell and on the notifications page; for the BoQ and review notices since G-009, 2026-12-02); email subjects carry the subject and the project ("Processing failed: Garage v2 (S13.ifc) · Duplex", "A BoQ is ready for your review: Tender A · Duplex"), bodies the reason, and a review request the submitter's message and how many questions are open ("2 questions open"); `model_version.ready` is emailed (category `jobs`) when the parse took over 2 minutes; times are never in the future. In-app bell with live updates over SSE, and email through an SMTP outbox (`services/api/src/main/java/com/boqlet/api/realtime`, `mail/EmailDelivery.java`; MailHog locally).
> **Not built / differs:**
> - Emails are plain text (`EmailDelivery`).
> - The `model_version.ready` email after more than 2 minutes of parsing: not verified.
> - The pricing module's kinds (with the module on, F11's status) are named `pricing.*`, not as in the table below:
>   the vendor is told `pricing.offer_requested`, `…_updated`, `…_reminder` and `…_closed` (in the app and by email)
>   and gets `pricing.vendor_invited` / `pricing.vendor_linked` by email; the request's sender gets
>   `pricing.offer_submitted` and `pricing.offer_declined` (category `offers`). No `deadline_soon` kinds, and
>   submitted offers are not batched (`VendorMail`, `apps/app/src/modules/pricing/register.tsx`).

## Channels

- **In-app, live:** a bell with an unread count. Toasts for the user's own job results. Pushed
  over the SSE stream `GET /events`.
- **Email:** only for moments someone must act or would want to know while away.
- Per-user preferences: email on/off per category (not per event). In-app is always on.

## Events

| Kind | To | In-app | Email (default) |
|---|---|---|---|
| `job.succeeded` / `job.failed` (parse, run, preview, export, import) | the job's creator | toast + bell | parse/run failed: yes; others: no |
| `model_version.ready` | uploader | ✓ | yes if parse took > 2 min |
| `boq.new_version_available` | estimators and leads of the project | ✓ | no |
| `run.needs_input` | run creator | ✓ | no (they are usually looking) |
| `version.saved` | project members | ✓ | no |
| `boq.confirmed` / `boq.reopened` | project members | ✓ | yes |
| `revision.review_requested` (approval on) | chosen reviewers | ✓ | yes |
| `revision.changes_requested` / `revision.approved` (approval on) | submitter | ✓ | yes |
| `revision.review_withdrawn` (approval on) | reviewers | ✓ | no |
| `member.invited` (org) | invitee (email only) | — | yes |
| `project_member.added` | the user | ✓ | yes |
| `decision.replaced` (review C-17: someone changed or cleared your answer; one per request, with the count) | the previous author | ✓ | no |
| `decision.proposed` (review D-24: an answer proposed for the firm) | the org's library editors (owners and admins when it has none) | ✓ | no |
| `decision.proposal_accepted` / `decision.proposal_declined` (review D-24) | the proposer | ✓ | no |
| `preset.submitted` (review D-27: a company preset submitted for approval) | the org's other owners, admins and library editors | ✓ | no |
| `preset.approved` / `preset.changes_requested` (review D-27) | the submitter | ✓ | no |
| `session.revoked` | the replaced session (SSE only) | signed-out message | no |
| `vendor.invited` | vendor (email only) | — | yes |
| `vendor.linked` | the inviting member | ✓ | no |
| `offer_request.offer_submitted` | request sender + project leads | ✓ (with total) | no |
| `offer_request.vendor_declined` | request sender | ✓ | no |
| `offer_request.deadline_soon` (24 h, with not-answered count) | request sender | ✓ | yes |
| `offer_request.closed` | request sender | ✓ | no |
| `offer_invitation.invited` | vendor | ✓ | yes |
| `offer_invitation.reminder` | vendor | ✓ | yes |
| `offer_invitation.updated` | vendor | ✓ | yes |
| `offer_invitation.deadline_soon` (24 h, not submitted) | vendor | ✓ | yes |
| `offer_invitation.closed` | vendor | ✓ | no |
| `limit.near` (80% of a limit) / `limit.reached` | owner, admins | ✓ | yes |
| `plan.ending` (a trial or pass ends in 7 days, and in 1 day) / `plan.ended` (review D-16) | owner, admins | ✓ | yes |
| `plan.projects_locked` (a plan change made projects beyond `activeProjects` read-only, review D-17) | owner, admins | ✓ | yes |

## Behaviour

- Notification rows: `{kind, params, entity, url}`. The frontend renders the text from i18n
  messages by `kind` with `params` (P07, P35). The backend never stores rendered text except in
  sent emails, which are rendered in the recipient's language.
- **Email language** (DEC-69, review B-17, FM-49): an email follows its recipient's UI locale (the
  user's `locale`; an invitation, which has no user yet, the org's default language). While the UI
  ships only English, emails are English; the Serbian templates stay for when an `sr` UI ships
  (D-08), and a locale set to `sr` already gets them.
- Emails are rendered by the backend from templates per kind and language, with one clear call
  to action linking into the app. Sent through an email provider adapter (decision in 07-backend).
- **Batching:** several `offer_request.offer_submitted` within 10 minutes merge into one bell item.
- Vendor and offer events exist only while the pricing module is on (P32).

## API

`GET /notifications` (paged, `unreadOnly`), `POST /notifications/{id}/read`,
`POST /notifications/read-all`, `GET /me/notification-preferences`,
`PUT /me/notification-preferences`, SSE `GET /events` (event types: `job.progress`,
`job.finished`, `notification.created`, `entity.changed`, `boq.line_edited`, `boq.presence`,
`session.revoked`).

## Acceptance criteria

- [ ] A run finishing in another tab shows a toast and updates the open BoQ page within 2 s.
- [ ] A vendor gets the offer request by bell and email with a working deep link.
- [ ] Turning off email for "Offers" stops offer emails and keeps bell notifications.
