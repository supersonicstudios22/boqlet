# Landing page design review

**2026-11-28.** A design review of the public landing page (`/`, P58), built from the brief "boqlet
landing page — build brief (Option A)". The review audited the page (Phase 1), defined the identity to
push (Phase 2, now [docs/brand/identity.md](../brand/identity.md)), and made the changes the owner
approved (Phase 3). The owner approved everything, chose to drop "Request access" from the header,
and has no contact address to publish yet.

## Verdict

The page was well built and already felt like a drafting office's work rather than a SaaS template.
It used tokens only, had no sideways scroll at any width, was fully drawn without JavaScript or with
reduced motion, and its proof section was strong. It fell short in four places:

- **The only call to action led nowhere.** "Request access" opened a page saying sign-up wasn't open.
- **The hero put the logo above the message.** The animated wordmark outranked the h1.
- **The running dimension didn't close.** The rail ran past its turn into the footer.
- **The drafting language broke at tablet widths.** The steps' ruler didn't match the steps under it.

All of it is now fixed, together with the owner's new logo animation.

## Findings

Screenshots: `landing/before/` and `landing/after/`. Both are at 1440, 1024, 768 and 390 px, in light
and dark, with motion (`*-motion-*`) and reduced motion (`*-reduced-*`), plus without JavaScript
(`*-nojs-*`).

| # | Severity | Finding | Evidence (before) | Fix | Status |
|---|---|---|---|---|---|
| L-01 | Critical | All three "Request access" buttons went to `/sign-up`. While sign-up is closed, that page says "Sign-up isn't open yet", yet the copy promised "we'll send you a link". | `landing.json` `access.body`; `native-links.tsx` closed state | The closing action follows public sign-up (`AccessAction`): "Create an account" while it is open; while it is closed, "accounts are made by invitation" and "Sign in". The hero's second button became "How to get access" (to `#access`). | Fixed (a contact address is left for later) |
| L-02 | Major | The hero hierarchy was upside down. The 560 px wordmark repeated the header logo and outranked the h1. "IFC → BoQ" was only in an 11 px muted label. | `before/1440-light-reduced-fold.png` | The wordmark is at most 320 px, its letters no bigger than the h1's. The h1 grows to 80 px. The kicker is 12 px ink. | Fixed |
| L-03 | Major | The type scale was flat: h1 56 px, h2 52 px, closing h2 72 px. Item titles were 16 px in one section and 18 px in another. | `landing.module.css` before | h1 42–80 px, closing 36–64 px, h2 30–48 px, notes 28–40 px, every h3 18 px. | Fixed |
| L-04 | Major | At 1024 px both grids left one orphan (3 + 1). The steps' ruler had 5 ticks over 3 or 2 columns, a dimension that didn't measure what was under it. | `before/1024-light-reduced-full.png`, `before/768-light-reduced-full.png` | Explicit 4, 2 or 1 columns (`.fourUp`). The ruler is a grid with the steps' columns, with a tick where each step starts, and shows only when the steps are in one row. | Fixed |
| L-05 | Major | The thread didn't close. The rail ran about 64 px past the purple turn into the footer, so the purple line read as a divider. | `before/1440-light-reduced-full.png` (foot) | The last section has no bottom padding: the purple line's bottom is the rail's bottom, one corner. | Fixed |
| L-06 | Major | Three numbering systems collided. The rail said "01 — measured", the kicker "No. 01 — What it is", the items "01–04". Section 04 had no number and 05 no label. | `landing.json` `rail`, `*.label` | One station per section. The rail shows the station number ("01"), and the kicker says the same number with the name ("01 — What it is" … "05 — Access"). The items in 01 lost their numbers (they aren't a sequence); "Step 01–04" stays. | Fixed (see the note on L-06 below) |
| L-07 | Major | Two primary buttons in the first viewport (header and hero), against P55. | fold screenshots | The owner chose option (b): the header keeps only "Sign in". | Fixed |
| L-08 | Major | At 390 px the scrollable sample sheet wasn't keyboard-focusable (axe rated it serious; WCAG 2.1.1), and its Qty column was cut with no cue. | `before/_report.json` | A named, focusable region with a focus ring. Below 520 px the Code column is hidden. | Fixed (axe now finds nothing at 1440 or 390, light or dark) |
| L-09 | Major | On phones the poster took a whole screen between the hero buttons and section 01. At 768 px it hung left with half the width empty. | `before/390-light-reduced-full.png`, `before/768-light-reduced-fold.png` | The hero is a grid that stacks below 860 px. Stacked, the poster is at most 300 px and hangs right. | Fixed |
| L-10 | Major | Two focal points at once: the logo kept changing for about 4 s while the poster faded in and its lines drew. | `before/motion-hero-1440-*.png` | The shapes rise one by one while the logo plays (0.2–1.5 s). The dimension lines, ticks and all, appear and draw as "boqlet" settles (2.3–3.4 s), and their values follow. | Fixed (`after/hero-motion-frames.png`) |
| L-11 | Minor | The footer said "2026 BOQLET", because `label-caps` uppercased the brand name. | `before/1440-light-reduced-full.png` (footer) | That cell keeps the name's case. | Fixed |
| L-12 | Minor | Three left edges at 1440 px: header and footer at 168, rail at 160, content at 224. | `before/1440-light-reduced-fold.png` | Header and footer start on the rail's line (`.edges`). | Fixed |
| L-13 | Minor | The selected row, D.01, wrapped "417 mm" onto a second line at 1440 px. | `before/1440-light-reduced-full.png` (section 03) | The sheet gets 7/11 of the panel. | Fixed |
| L-14 | Minor | In dark theme the red circle covered a corner of the measured square (no multiply blend). | `before/1440-dark-reduced-full.png` | In dark, the circle sits behind the square. | Fixed |
| L-15 | Minor | The footer's "Sign in" link floated under the title block. The block's rules broke where its cells wrapped on a phone. | `before/390-light-reduced-full.png` (footer) | The block is a grid whose rules are its gaps, so they hold at any wrap. "Sign in" is a cell ("Account"). | Fixed |
| L-16 | Minor | No smooth scrolling for the anchor links (the brief asked for it), and no skip link (the app pages have one). | `globals.css` | Smooth scrolling only without reduced motion; a "Skip to content" link. | Fixed |
| L-17 | Polish | A 232 px dead band under the hero, and a closing label that didn't say which model. | screenshots | The hero's bottom padding drops to 24–56 px. The label reads "Duplex sample · 41 lines, each one traceable". | Fixed |

Three more things were found and fixed while building:

- **Hero:** the dimension lines' end ticks used to show alone for 2.3 s before their lines drew.
- **Phone:** the closing label ran into the rail. It now starts on the content's edge and may wrap.
- **Logo:** the new split briefly showed "b" and "q" as a dark blob through the "o"'s hole. They now
  fade in over the first 0.12 s of the split.

**A note on L-06.** The plan said the rail would show "the same number and word" as the kicker. With
the word on both, the same text appears twice, 60 px apart, so the rail carries the number only.
The station still matches its kicker.

**A note on L-01.** The closing action checks whether sign-up is open in the browser
(`GET /auth/sign-up`, as the sign-in page does). On the pilot the app server has no internal address
for the API: only the ingress routes `/api/v1`. So the server render and a visit without JavaScript
show the closed wording, which is never a false promise.

## The owner's change: the logo animation

The split and the turn into "b" and "q" are one movement now. As the two letters slide out from
behind the middle "o", they are already "b" and "q", and their stems grow over the same span (one
clip in each letter's own moving coordinates). There is no "ooo" beat. The pop and the final
slide, tint and "let" keep their character, with the same overshoot and easing.

| | Before | After |
|---|---|---|
| Pop of the "o" | 0–0.5 s | 0–0.5 s |
| Split | 0.8–1.6 s, "ooo" | 0.6–1.45 s, "b" and "q" with growing stems |
| Turn into b and q | 2.03–2.63 s (crossfade, then stems) | the same movement as the split |
| Slide, tint, "let" | 3.13–3.97 s | 1.7–2.54 s |
| Hold, length | to 5.33 s | to 3.8 s (`ANIMATED_WORDMARK_MS`) |

- **Where it changed.** It's one component, `AnimatedWordmark`, so the sign-in splash, the landing hero and the
  sign-in poster all get it. The poster's dimension line now waits 2.5 s instead of 3.9 s.
- **Reduced motion and the splash.** Reduced motion shows the finished logo (300 ms on the splash,
  no fade). The splash plays once per sign-in and can be skipped. Unit tests: `splash.test.tsx`. A new
  browser test checks that it plays, ends on its own, and doesn't play again on a reload.
- **The owner's originals.** `docs/brand/boqlet.mp4` and `boqlet.gif` are the owner's originals and
  were not changed. **They no longer match the in-app animation.**

Frames: `before/logo-animation-frames.png` (the old splash, real time) and
`after/logo-animation-frames.png` (fixed times).

## What changed outside the landing page

- `components/shell/animated-wordmark.tsx` and `.module.css`: the new animation.
- `components/shell/splash.tsx` and `splash.test.tsx`: the timing comment and the 3.8 s test.
- `components/shell/auth-split.tsx`: one delay, 3.9 s to 2.5 s.
- `src/auth/sign-up-open.ts`: `useSignUpOpen`, moved out of the native adapter so the landing page can
  use it. Its behaviour is unchanged.
- `docs/development/design-guidelines.md`:
  - "Brand": the animation, its length, and "at most one display-size logo per screen, no bigger
    than the headline";
  - "Motion": the animation's length;
  - "The dimension line": purple also for the selected line's result; a dimension line's ticks match
    what is under it.
- No tokens, no `globals.css`, no new dependencies. Poster and DimensionRule are unchanged.

## Checks

- **Unit:** the app's 526 unit tests pass, typecheck is clean, and lint on the changed files is clean.
- **Browser, against Java** (`BOQLET_BROWSER_SMOKE_FILTER="P58|L-01|P56"`): 5 passed. They cover:
  - the landing page signed out, with no CSP violations;
  - both sign-up states;
  - signed in, going to the app;
  - the signed-in hint;
  - the splash.
- **Accessibility:** axe (WCAG 2.2 AA) finds nothing at 1440 or 390 px, light or dark (`after/_report.json`).
- **Layout:** no sideways scroll at any of the four widths. The page is fully drawn with reduced
  motion (`*-reduced-*`) and without JavaScript (`*-nojs-*`).
- **Lighthouse, mobile, production build:** before and after, alternated three times on the same
  machine.
  - Before: performance 67, 66, 85.
  - After: performance 82, 82, 75.
  - Accessibility 100, best practices 96 and SEO 91 in every run.
  - **95 isn't reached by either version here:** another session's test suites were loading the
    machine, and the LCP (the hero's lead paragraph) is about 90 % render delay. The changes don't
    lower the score. 95 on a quiet machine is still to be confirmed.

## Left for later

- **A way to ask for access while sign-up is closed.** It needs a contact address or a form, which the owner
  doesn't have yet ([known-limitations.md](../product/known-limitations.md)).
- **The owner's video and GIF.** `boqlet.mp4` and `boqlet.gif` show the old steps. A new recording is the
  owner's to make, if wanted.
- **Lighthouse 95.** It needs a measurement on a quiet machine; if it still falls short, look at the hero
  text's render delay (fonts and hydration).
- **Already listed before this review:** the Open Graph image, favicon and canonical URL. They wait for the
  domain move.
