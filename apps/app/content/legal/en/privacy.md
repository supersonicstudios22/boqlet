---
title: Privacy Notice
description: What personal data boqlet processes, why, for how long, who receives it, where it is kept, and the rights you have.
date: 2026-12-15
key: privacy
---

*This notice takes effect on {{effectiveDate}}.*

## 1. Who we are

1. boqlet is a web application at {{siteHost}} that turns IFC building models into bills of quantities. It is provided by {{companyName}}, {{companyAddress}} ("we", "us").
2. This notice explains how we handle personal data when you visit our website, use boqlet, or contact us. It is written for the EU General Data Protection Regulation (GDPR) and the UK GDPR, and is meant to be clear wherever you are.
3. For questions about privacy or to exercise your rights, write to **{{privacyEmail}}**.
4. Our representative in the European Union under Article 27 GDPR: {{euRepresentative}}.
5. Our representative in the United Kingdom under Article 27 UK GDPR: {{ukRepresentative?}}.

## 2. Two roles: controller and processor

1. **We are the controller** for the personal data we need to run our relationship with you: accounts, organisations, billing, security, support and our website. This notice covers that data.
2. **We are a processor** for the content that our customers put into boqlet: models, bills of quantities (BoQs), decisions, edits, comments and libraries ("Customer Content"). If Customer Content contains personal data, for example an author's name in an IFC file, the customer organisation is the controller and decides what happens to it. We process it only on its instructions, under our [Data Processing Agreement](/dpa). If your personal data is in a customer's content, please contact that organisation first; we will help it answer you.

## 3. What data we process and why

| Data | Examples | Why we process it | Legal basis |
|---|---|---|---|
| Account data | Name, business email address, password (stored only as an Argon2id hash), language, preferences, notification settings, two-step sign-in secret and hashed recovery codes, the identity provider and its user id if you use single sign-on | To create and run your account, sign you in, and keep it secure | Performance of a contract (Art. 6(1)(b)); for members invited by their employer, our and the customer's legitimate interest in providing the service the customer ordered (Art. 6(1)(f)) |
| Organisation and membership data | Organisation name and web address, country, currency, settings, members and their roles, teams, invitations (the invitee's email address and role), verified email domains | To provide the workspace and its permissions | Contract; legitimate interests |
| Session and security data | Session identifiers, the browser and operating system named by your browser (for example "Chrome on Windows", no version), time of last activity, IP address, failed sign-in attempts | To keep you signed in, show you where your account is open, limit sign-in attempts and protect against abuse | Legitimate interests in securing the service (Art. 6(1)(f)) |
| Audit log | Who did what and when in an organisation (for example "uploaded a model version", "confirmed a BoQ", "changed a role"), sign-ins, sign-outs and changes to the second factor | To give the organisation a record of its work, and to investigate security events | Contract; legitimate interests |
| Usage data | Processing jobs and their durations, file sizes, element counts, limits reached, counts of projects, BoQs, exports and share-link views | To count plan limits, bill correctly, run the service and improve it. Our administration console shows such metadata, never project content | Contract; legitimate interests |
| Billing data | Plan and subscription status; for invoiced customers the billing contact, company name, address and VAT number | To sell and bill plans, and keep accounting records | Contract; legal obligation (Art. 6(1)(c)) |
| Support and contact messages | Your name, email, organisation, the page you came from and the text you send us | To answer you and improve our help | Legitimate interests; contract where it concerns your account |
| Emails we send | Your name and email address, and the content of the email (for example an invitation, a sign-in link, or a notice that a BoQ is ready for review, which may name a project) | To deliver service emails you need or have chosen in your notification settings | Contract; legitimate interests |
| Server logs | IP address, time, requested path, response status and duration, request id | To operate, secure and troubleshoot the service | Legitimate interests |
| Website visits, if analytics is enabled | Pages viewed, referrer, browser type, country, measured without cookies and without storing your IP address | To understand how the website is used, in aggregate | Legitimate interests |
| Human check, if enabled | IP address and browser signals on the sign-up and contact forms | To keep automated abuse out | Legitimate interests |
| Error reports, if enabled | Technical details of an error, the page, browser and operating system, your user id | To find and fix errors | Legitimate interests |

We do not use personal data for advertising, we do not sell it, and we do not use Customer Content to train machine-learning models. Where we rely on legitimate interests, you can object (section 10).

## 4. Payments through Paddle

Self-serve plans and passes are sold by **Paddle.com Market Limited** (United Kingdom), our reseller and merchant of record. Paddle collects your payment and billing details in its checkout and is an independent controller for that data under its own privacy notice ([paddle.com/legal/privacy](https://www.paddle.com/legal/privacy)). Paddle tells us what is needed to give your organisation its plan and to answer billing questions, such as the plan bought, the subscription status and the buyer's email address. We never receive full card details.

## 5. Where the data comes from

Mostly from you. Some data comes from others: an owner or admin of your organisation who invites you or changes your role; your organisation's identity provider if it uses single sign-on or SCIM provisioning (name, email address, user id, group membership); Paddle (section 4).

## 6. How long we keep it

| Data | How long |
|---|---|
| Account data | As long as the account exists. When you delete your account we anonymise it at once: your name becomes "Deleted user", and your email address, password, sessions, memberships and notifications are removed. Records that refer to you (audit entries, decisions) keep only an anonymous reference. |
| Organisation data and Customer Content | As long as the organisation exists. When an owner deletes it, we erase it after a short grace period and at the latest within 30 days. |
| Audit log | For the retention period of the organisation's plan (shown on the [pricing page](/pricing)), then deleted automatically; earlier if the organisation is deleted. |
| Sessions | A session ends at sign-out, when a new session replaces it, or after inactivity (12 hours by default, shorter if your organisation sets it). |
| Invitations and sign-in links | Invitations are valid for 14 days; sign-up, set-password and reset links for one hour. |
| Data export files | 7 days after they are created. |
| Billing records | As long as tax and accounting law requires. |
| Support messages | As long as needed to handle the request and keep a record of it, then deleted. |
| Server logs | A limited period needed for security and troubleshooting, then deleted or overwritten. |
| Backups | Backups are kept for 14 days; data deleted from the service disappears from backups within that time. |

## 7. Who receives the data

1. **Inside your organisation.** Other members see your name, email address and role, and your actions appear in the organisation's audit log for its owners and admins.
2. **People you share with.** A share link shows what its creator included. It never shows member names.
3. **Our service providers (subprocessors)** host the service, keep backups and send emails, and, if enabled, check for bots, count page views and report errors. They act on our instructions under data processing agreements. The current list, with what each does and where, is on our [subprocessors page](/subprocessors).
4. **Paddle**, as an independent controller for payments (section 4).
5. **Outside services your organisation switches on.** If an owner or admin turns on the buildingSMART Data Dictionary lookup, element names from models are sent to buildingSMART's public service; no personal data about people is sent.
6. **Authorities and advisers**, where the law requires it, or to establish or defend legal claims; and a successor if our business is sold or merged, under this notice.

## 8. Where the data is kept and international transfers

1. boqlet is hosted in the European Union: the application, database and file storage run with {{hostingProvider}} in {{hostingLocation}}. Backups are kept in {{backupLocation}}.
2. {{companyName}} is established outside the European Union and the United Kingdom, in a country that may not have an adequacy decision from the European Commission or the UK. When our staff access the service remotely to operate and support it, this can count as an international transfer. We protect such access with the measures in section 9, keep it to what is necessary, and, where the law requires a transfer mechanism, rely on the European Commission's Standard Contractual Clauses (and the UK Addendum to them).
3. Some subprocessors are established outside the European Economic Area (see the [subprocessors page](/subprocessors)). Transfers to them are covered by an adequacy decision or by Standard Contractual Clauses.
4. You can ask us for a copy of the safeguards at {{privacyEmail}}.

## 9. How we protect it

In short: encrypted connections (TLS with HSTS); passwords stored only as Argon2id hashes; optional and enforceable two-step sign-in; single sign-on with OpenID Connect and SCIM provisioning for organisations; strict separation between organisations, checked on every request; files accessed only through short-lived signed links; uploaded models processed in separate workers without storage credentials; an audit log of every change; and an administration console that shows metadata only, never project content. Details are on our [trust page](/trust) and in the [Data Processing Agreement](/dpa).

If a personal data breach affects your data, we will inform those affected and the authorities as the law requires.

## 10. Your rights

1. Under the GDPR and UK GDPR you have the right to:
   - **access** your personal data and receive a copy;
   - have inaccurate data **corrected**;
   - have your data **erased**;
   - **restrict** how we use it;
   - receive data you gave us in a portable format (**portability**);
   - **object** to processing based on legitimate interests;
   - **withdraw consent** where we rely on consent, without affecting earlier processing.
2. Much of this you can do yourself in boqlet: change your name and language on the account page, turn off email categories, and delete your account. Owners and admins can export their organisation's data.
3. To exercise a right, write to {{privacyEmail}}. We may ask you to confirm your identity. We answer within one month; if a request is complex we may extend this by up to two more months and will tell you why.
4. For personal data in Customer Content, the customer organisation is the controller (section 2.2). We will pass your request to it.
5. You have the right to complain to a data protection supervisory authority, in particular in the EU country where you live, work, or where you think an infringement happened. In the United Kingdom this is the Information Commissioner's Office ([ico.org.uk](https://ico.org.uk)). We would appreciate the chance to answer your concern first.

## 11. Cookies and browser storage

1. boqlet uses **only cookies that are strictly necessary** for the service or that remember a choice you made. We do not use advertising or tracking cookies, so we do not ask for cookie consent.

| Name | Purpose | Lifetime |
|---|---|---|
| `boqlet_session` | Keeps you signed in. Only sent to our API, not readable by scripts (HttpOnly, Secure, SameSite=Lax) | Until you close the browser or sign out; the session itself ends on our server after inactivity (12 hours by default) |
| `boqlet_sso` | Ties a single sign-on attempt to the browser that started it, to prevent forged sign-ins (HttpOnly, Secure) | 10 minutes; removed when the sign-in completes |
| `boqlet-signed-in` | Remembers that this browser was signed in, so our home page can take you straight to the app. It is not a credential | 30 days, or until you sign out |
| `boqlet-locale` | Remembers the language you chose for the app | 1 year |
| `boqlet-site-locale` | Remembers the language you chose for the public website | 1 year |

2. The app also keeps some settings in your browser's local storage, which never leaves your device: the theme, the last organisation you opened, layout choices (such as panel and column widths), hints you have dismissed, and, only until you reopen the sheet, line edits that could not be saved because your session ended.
3. When you open the website without choosing a language, we pick one from your browser's language settings and the country your connection comes from, as reported by our network edge. We use this only to choose the language and do not store it.
4. **Analytics, if enabled**, works without cookies and without storing IP addresses; it counts visits in aggregate. **A human check, if enabled** on the sign-up and contact forms, is used without advertising or tracking cookies.
5. You can delete cookies in your browser at any time; you will then need to sign in again.

## 12. Automated decisions

We make no decisions about people based solely on automated processing that have legal or similarly significant effects. boqlet automates calculations about buildings, not decisions about people.

## 13. Children

boqlet is a business service and is not meant for children. We do not knowingly collect children's data.

## 14. Changes to this notice

We may update this notice. We publish every version with its date, and we tell account holders about material changes by email or in the app before they take effect.

## 15. Contact

{{companyName}}, {{companyAddress}}

- Privacy questions and requests: {{privacyEmail}}
- EU representative: {{euRepresentative}}
- UK representative: {{ukRepresentative?}}
