---
title: Subprocessors
description: The service providers that process personal data for boqlet, what each does, which data it sees and where.
date: 2026-12-15
key: subprocessors
---

## 1. What this page is

1. A subprocessor is a service provider that processes personal data on our behalf so that we can run boqlet. This page lists them, as described in our [Data Processing Agreement](/dpa) (it is Annex 3) and our [Privacy Notice](/privacy).
2. Each subprocessor is bound by a written agreement with data protection obligations at least as protective as ours, and we remain responsible for it.
3. Services marked **if enabled** are used only while we have switched them on. When one is not in use, it receives no data.

## 2. Subprocessors

| Service | Provider and location | Purpose | Personal data | When |
|---|---|---|---|---|
| Hosting | {{hostingProvider}}, {{hostingLocation}} | Runs the application, the database and the file storage | All data in boqlet: account and organisation data, Customer Content (models, BoQs and their contents), logs | Always |
| Backups | {{backupLocation}} | Keeps encrypted copies of the database and file storage for recovery | The same as hosting, encrypted | Always |
| Email delivery | {{emailProvider}} | Sends service emails: invitations, sign-in and reset links, notifications | Recipient name and email address, the email's text (which may name a project or a BoQ) | Always |
| Human check | Cloudflare, Inc. (Cloudflare Turnstile), USA, global network; or Friendly Captcha GmbH, Germany (EU) | Tells people from bots on the sign-up and contact forms | IP address, browser and device signals | If enabled |
| Web analytics | A Plausible-compatible analytics service, run on our own hosting or by Plausible Insights OÜ, Estonia (EU) | Counts website visits in aggregate, without cookies | Pages viewed, referrer, browser type, country; the IP address is used only to count unique visits and is not stored | If enabled |
| Error tracking | Functional Software, Inc. (Sentry), USA, with data stored in its EU region | Reports errors in the application so we can fix them | Technical error details, page address, browser and operating system, user id, IP address | If enabled |

## 3. Not subprocessors, listed for transparency

| Service | Provider and location | Role | Data |
|---|---|---|---|
| Payments | Paddle.com Market Limited, United Kingdom | Merchant of record and reseller for self-serve plans and passes. Paddle is an **independent controller** of the payment data it collects, under its own [privacy notice](https://www.paddle.com/legal/privacy) | Name, email address, billing address, payment details, VAT number, purchase history |
| buildingSMART Data Dictionary lookup | buildingSMART International, public bSDD service | An optional feature that an organisation's owner or admin can switch on. It is used on the customer's instruction | Element names from models only; no data about people |

## 4. Transfers outside the EU

Where a provider above processes personal data outside the European Economic Area or the United Kingdom, the transfer is covered by an adequacy decision or by the European Commission's Standard Contractual Clauses (with the UK Addendum where UK data is concerned). Details are in section 12 of the [Data Processing Agreement](/dpa).

## 5. How we announce changes

1. Before a new or replacement subprocessor starts processing customer personal data, we update this page and tell the owners of every customer organisation by email or in the app, at least **30 days** in advance. In an emergency the notice may be shorter, and we explain why.
2. A customer may object on reasonable data protection grounds within the notice period by writing to {{privacyEmail}}, as set out in section 6 of the [Data Processing Agreement](/dpa).
3. The date at the top of this page shows when it last changed.
