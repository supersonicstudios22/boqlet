---
title: Trust and security
description: Where boqlet keeps your data, how it is protected, who can see it, and how to report a security problem.
date: 2026-12-15
key: trust
---

Your models and bills of quantities are your firm's work. This page says in plain words how we look after them. The binding commitments are in the [Terms](/terms), the [Data Processing Agreement](/dpa) and the [Privacy Notice](/privacy).

## 1. Where your data lives

1. boqlet runs in the European Union: the application, the database and the file storage are hosted with {{hostingProvider}} in {{hostingLocation}}.
2. Backups are kept in {{backupLocation}}.
3. The companies that help us run boqlet are on the [subprocessors page](/subprocessors).

## 2. Who can see your project content

1. **Your organisation decides.** Inside boqlet, people see a project only if they have a role on it, or are an owner or admin of the organisation. Every request is checked on our server against the person's organisation and role.
2. **Other organisations never can.** Every database query is scoped to one organisation, and automated tests check on every change that one organisation cannot reach another's data.
3. **We don't look at it.** Our administration console shows account metadata, counts and usage, such as how many projects or BoQs an organisation has and how long its jobs took. It never shows models, file or project names, BoQ lines, texts, decisions or prices. Every view and action in the console is recorded, and actions also appear in your organisation's own audit log. We look at your content only if you ask us to, for example in a support request, or if security or the law requires it.
4. **Share links show only what you include.** A share link is read-only, can expire, can be revoked at once, and never shows member names, questions, decisions or edit reasons. An owner or admin can switch off all share links of the organisation at once.
5. **We don't train on it.** We do not use your content to train machine-learning models, and we do not sell it.

## 3. How we protect it

1. **Encryption in transit.** Every connection uses TLS, with HTTP Strict Transport Security.
2. **Encryption of backups.** Backups that leave the main server are encrypted first.
3. **Encryption at rest.** On the main server, data at rest is protected by the measures of our hosting provider.
4. **Passwords** are at least 15 characters and stored only as Argon2id hashes.
5. **Short-lived file links.** Models and exports are downloaded and uploaded only through signed links valid for one file and a few minutes (one hour for an upload).
6. **Isolated processing.** Uploaded models are processed in separate workers with strict limits, which hold no storage credentials and receive links only to the files of their own job.
7. **A strict Content-Security-Policy** in the browser, and limits on sign-in attempts, sign-up and password reset requests, and share link traffic.

## 4. Sign-in and access control

1. **Two-step sign-in** with an authenticator app and recovery codes. Each person can turn it on; an organisation can require it of all its members. Our own administrators must use it.
2. **Single sign-on** with your identity provider over OpenID Connect (with PKCE), for the email domains your organisation has proven it controls. You can make it mandatory for those domains.
3. **SCIM provisioning** keeps your members and teams in step with your directory; removing someone there ends their access and their session in boqlet at once.
4. **One active session per person.** Signing in elsewhere asks to end the other session. Inactive sessions end after 12 hours by default, or sooner if your organisation sets it.
5. **Roles** on the organisation and on each project decide who may edit, approve, confirm, share or administer.

## 5. Audit log

Every change in boqlet writes an entry to the organisation's audit log: who did what, and when. Sign-ins, failed sign-ins, session takeovers and changes to two-step sign-in are recorded too. Owners and admins can read the log; how long it is kept depends on your plan.

## 6. Backups and recovery

The database and the file storage are backed up every hour. Backups are kept for 14 days, copied off the main server to encrypted storage, and restores are tested. Our targets are to lose at most one hour of data and to be back within four hours after a serious failure.

## 7. Your data, your exit

1. **Export at any time.** Owners and admins can download the organisation's data as a zip: presets, projects, models with their original files, BoQs with their versions, edits, decisions and the audit log. The export works even if the organisation is suspended.
2. **Downgrading never deletes data.** If a plan ends, your projects stay; projects over the new plan's limit become read-only.
3. **Deleting an organisation** erases all its data, including files, at the latest within 30 days, and backups expire within 14 days after that.
4. **Deleting your account** anonymises you at once: your name becomes "Deleted user" and your email address is removed.

## 8. If something goes wrong

If a security incident affects your organisation's personal data, we will tell your organisation's owners without undue delay, and in any case within 72 hours of becoming aware of it, with what we know and what we are doing about it.

## 9. What we don't claim

We do not hold security certifications such as ISO/IEC 27001 or SOC 2 today. We describe here what we actually do, and we will update this page when that changes. If your firm needs answers to a security questionnaire, write to {{securityEmail}}.

## 10. Report a vulnerability

We welcome reports from security researchers. Please write to **{{securityEmail}}** with a description of the issue, the steps to reproduce it and its possible impact.

When you test, please:

- use only your own accounts and organisations, and never access, change or delete other people's data;
- not run denial-of-service or load tests, spam, social engineering or physical attacks;
- stop and tell us as soon as you reach data that is not yours;
- give us reasonable time to fix the issue before you publish anything, and agree the timing with us.

We will acknowledge your report, keep you informed while we fix it, and credit you if you wish. If you follow these rules in good faith, we will not take legal action against you for your research. We do not currently run a paid bug bounty.

## 11. Who you contract with

boqlet is provided by {{companyName}}, {{companyAddress}}. Company details are in the [legal notice](/imprint).

- Security: {{securityEmail}}
- Privacy: {{privacyEmail}}
- Everything else: {{contactEmail}}
