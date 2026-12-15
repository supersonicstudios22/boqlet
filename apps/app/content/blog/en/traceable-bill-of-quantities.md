---
title: What a traceable bill of quantities is, and how to defend a number in 30 seconds
description: Formula, values and elements behind every line. What makes a BoQ traceable, why measuring rules should be the firm's data, and how review and sharing fit in.
date: 2026-12-15
key: traceable-bill-of-quantities
tags: [boq, traceability, review, quantities]
---

Sooner or later someone points at a cell and asks: "Where does 412.6 m² come from?" It might be a client, a cost manager, a contractor pricing the tender, or a colleague checking the work before it goes out. If the answer takes an afternoon of digging through a model and a spreadsheet, the number is not really defensible, however carefully it was measured.

A traceable bill of quantities is one where that question has a quick answer for every line. This article describes what that means in practice, what has to be in place for it, and how it fits with review, approval and sharing.

## What "traceable" means

A line in a BoQ is traceable when you can see, without asking anyone:

1. **The formula.** How the quantity was calculated, in words a reviewer can follow: area of both faces, less openings above a certain size, for example.
2. **The values.** Every parameter the formula used: thicknesses, deduction thresholds, factors, and where each came from.
3. **The elements.** Which model elements feed the line, how much each contributes, and where they are in the building.
4. **The decisions.** Which answers to open questions the number rests on, who gave them and when.
5. **The edits.** Whether a person changed the number, what the measured value was, who changed it and why.

Most take-off output gives you the first item at best. A number in an Excel cell carries none of them.

## Defending a number in 30 seconds

Here is what checking a line looks like when all five are there. Take an external wall line, brick on block, 267.16 m².

**Second 0 to 10: the explanation.** The line opens with "How it is calculated", the trace in plain steps, for example:

> Area of both faces of 12 walls = 312.40 m². Minus 8 openings larger than 0.5 m² = −45.24 m². Result 267.16 m².

Each step expands to the elements it covers. Each setting in it, such as the 0.5 m² threshold, links to where the firm's rule set defines it.

**Second 10 to 20: the elements.** "Show in 3D" highlights exactly the walls behind the line and ghosts the rest. Each element is listed with its GlobalId, its model, its share of the quantity, and the inputs it was measured from, each with its source: "Thickness 0.417 m, from the material layer set", or "Net volume 4.587 m³, from the authoring tool's own property set".

**Second 20 to 30: the judgement calls.** If a contradiction between a stated value and the geometry was resolved, or a missing value was supplied, the step names that decision, who answered it and when. If someone overrode the quantity, the line shows the edit, the engine's value under it, who made it and the reason they gave.

At that point the conversation moves from "is this number right?" to "do we agree with how it was measured?", which is the conversation worth having.

## Four kinds of quantity, labelled

A traceable BoQ is honest about where each number came from. boqlet labels every line with its source:

| Source | Meaning | Example |
|---|---|---|
| Measured | From the model, checked against the geometry | Wall area from its measured faces |
| Derived | Calculated from other lines, with the formula shown | Formwork from wall area; paint from plasterboard area |
| Manual | Added by a person, with no model behind it | Site setup, a provisional sum |
| Flagged | Could not be determined; kept with a reason | A length where the model has only a count |

A line can also be marked **to confirm** when it has a quantity but needs a look: some of its elements had no value, or a contradiction is still open. Flagged lines are never dropped. A missing line in a tender is worse than a blank one with a reason.

## Measuring rules are the firm's data

The trace only means something if the rules behind it are visible and owned by someone. In many tools the measuring logic is built into the software: a fixed idea of what to deduct, which face to measure, when to switch from m² to m³. When a client or a local practice wants it differently, you are stuck.

In boqlet, three things are data the firm owns and edits:

- **Rule sets** decide how to measure: what counts, how lines split (by type, by storey, by layer), units, deductions, rounding. These are the settings that change numbers.
- **Classifications** decide how lines are coded and grouped, with item numbers and item texts. They never change a number: switching from one code system to another regroups the same quantities.
- **Dictionaries** decide what names mean, so "BETON C25" and "Concrete - Cast in Situ" both resolve to concrete.

Each is versioned. A firm edits a draft, previews it against a model before publishing, and publishes a numbered version. Every run stores the exact versions it used, so changing the Library tomorrow never changes a BoQ generated today. The trace can always name the rule and the setting that produced a number, and they are the firm's own.

## Review and approval by a qualified person

A traceable BoQ is not a certified one. Model-based quantities are a draft that a qualified person checks and approves; the software's job is to make that check fast and well informed.

In boqlet, a BoQ has a working version that is edited and regenerated as the models change, and saved versions that are locked for good. Firms that want a formal check can turn on approval, on the plans that include it:

- **Submit for review** instead of saving directly, choosing reviewers.
- The **review screen** shows the sheet read-only, the changes since the last saved version, the open questions, every line edit with its reason, author and time, the manual lines and the warnings. Reviewers comment per line or overall.
- The reviewer **approves** or **requests changes**. With a four-eyes rule, the person who submitted cannot approve their own work.
- Once saved, the version is frozen: sheet, position numbers and Excel stay exactly as they were.

Every change of data, from an answer to a line edit to a published rule set, is written to an append-only audit log, with before and after.

## Sharing with clients

Traceability is most valuable when the reader is outside the firm. A client or investor rarely has the authoring tool or the time to open the model, but they can follow a line's explanation in a browser.

boqlet's share links are public, read-only and revocable. They open without an account and show the same sheet, the "How it is calculated" detail and the 3D view the firm sees, as the firm chooses. The firm decides:

- which version the link shows: a version as it is now, or always the latest saved one;
- whether line detail, the 3D view, the calculation log and an Excel download are included;
- whether edits are shown as edits with the measured value;
- when the link expires, and it can be revoked at any time.

Questions, decisions, edit reasons, history and team names are never shown on a shared link. The Excel export can carry a Calculation sheet with the same explanation, and a dimension sheet lists each line's elements with their dimensions, the way a measurer's working papers would.

## A checklist for a traceable BoQ

Whatever tool you use, a reviewer should be able to answer yes to each of these for any line:

1. Can I see the formula in words, not only a number?
2. Can I see every parameter and where its value came from?
3. Can I see the elements behind the line, and select them in the model?
4. Do the element shares add up to the line quantity?
5. Is it clear whether the quantity is measured, derived, manual or flagged?
6. If someone edited the number, can I see the original value, who changed it and why?
7. Are the measuring rules written down somewhere I can read, and versioned?
8. Is the version I am looking at locked, so it cannot change after I approve it?

If any answer is no, the number can still be right, but it cannot be defended quickly.

## Closing

Traceability is what turns a BoQ from a spreadsheet you have to trust into a document you can check. boqlet is built so that every line carries its formula, its values, its elements and its decisions, and keeps them through edits, revisions and sharing. When a design changes, the same applies to the differences: see [comparing two model versions line by line](/blog/boq-revisions-after-design-change). The [plans](/pricing) show what each one includes.
