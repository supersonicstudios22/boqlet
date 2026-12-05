# boqlet: visual identity

**Status:** written in the landing page design review (2026-11-28,
[landing-design-review.md](../review/landing-design-review.md)) and approved by the owner. It sits
on top of [design-guidelines.md](../development/design-guidelines.md), which holds the tokens, the
palette and the rules; this page says what those rules are for. If the two disagree, the guidelines
win and this page is fixed.

## What boqlet should feel like

A measuring instrument on drawing paper. It is exact and plain, and a little proud of its
arithmetic. It should read like a good tender drawing: everything dimensioned, nothing decorative that
doesn't also measure something, and one colour for "you are here" and "do this". The people it
is for (quantity surveyors, estimators, contractors, BIM coordinators) read drawings all day and
spot a wrong dimension at once. Credibility comes from precision, not from polish.

## Principles

1. **Measure, don't decorate.** Every line on a page is a dimension, a rule or a tick, and states
   what it measures.
   - Do: a dimension line over the four steps, with a tick where each step starts.
   - Don't: draw ruler marks that don't match what is under them, or lines as ornament.
2. **The shapes are the poster, not the furniture.** The Bauhaus shapes (squares, circles, quarter
   circles, triangles in the poster colours) appear only at moments of arrival: the landing hero
   and steps, sign-in, onboarding and the wizard, the share page, project cards.
   - Do: at most one composition per screen, with the shapes on a grid and, where it fits, measured by
     a dimension line.
   - Don't: use them as icons, bullets, backgrounds or texture, or in the working screens.
3. **Purple means "you are here" or "do this".**
   - Do: use it for the one primary action per screen, the current tab or nav item, the selected line and its
     result, the end of the landing page's thread, and the logo's "boq".
   - Don't: use it for decoration, headings, a second primary button, or status.
4. **Type does the hierarchy.** Inter Tight 800 carries one statement per section; JetBrains Mono
   carries everything that is data or explanation.
   - Do: let the headline lead each screen, with a clear step down to section titles.
   - Don't: let the wordmark stand in for a headline, or set prose in the display face.
5. **Motion draws, once.** Lines draw and shapes settle once, on arrival, one focal point at a
   time; reduced motion and a visit without JavaScript show the finished drawing.
   - Do: draw a dimension line as the thing it measures lands.
   - Don't: loop, add parallax, or animate anything that is being read.

## Signature elements

| Element | Rules |
|---|---|
| **Logo** | The owner's wordmark: "boq" in `--brand`, "let" in the text colour, always lowercase (also in label rows). It is animated once at a moment of arrival (`AnimatedWordmark`: the sign-in splash and the landing hero, P60), and static everywhere else, the sign-in poster included. At most one display-size logo per screen, its letters no bigger than the headline; the small header wordmark is navigation. |
| **Logo animation** | 3.8 s with its hold: one "o" pops in; "b" and "q" slide out from behind it in one movement, their stems growing as they go; the word slides left as "boq" turns purple and "let" fades in. The owner's `boqlet.mp4` and `boqlet.gif` show the earlier steps ("o", "ooo", "boq") and are kept as the originals. |
| **Dimension line** | 2 px rule, 10 px end ticks, the value above it in tabular mono. Ink by default; purple for progress or for the selected line's result. Its ticks match what is under it, or it isn't drawn. |
| **The running dimension** (landing page) | One rail down the left of the page; each section is a station with a slashed tick and its number, the same number as the section's kicker. At the foot of the last section it turns, in one corner, into the purple line under the action. Header and footer share its left edge. |
| **Grid** | A 24 px drafting grid at 5 % ink where the page is expressive (landing, sign-in poster); a 4 px spacing grid everywhere; one left edge per page. |
| **Title block** | The landing footer is a drawing's title block: ink-ruled cells on a grid that holds when it wraps. |
| **Shapes** | Squares, circles, quarter circles, triangles; 3 px corners (`--radius-shape`), round-joined triangle tips; the four poster colours and ink only, from tokens. |
| **Type** | JetBrains Mono for UI, data and prose; Inter Tight 800 for display; caps only in labels. Both are self-hosted. |
| **Motion** | Draw easing `cubic-bezier(0.65, 0, 0.35, 1)`; rises of 10 px over 0.7 s. Longer than 400 ms only in the logo animation and on the landing page. |

## What to avoid

- Gradients, glows, glass, shadows on content, and rounded "cards with icons".
- Stock imagery, illustrations of people, and screenshots used as decoration.
- Emoji, and icons used as ornament.
- Green (success is ink with a check and a word).
- Numbers that aren't real: every figure on a public page comes from the repo (the Duplex sample, the
  test corpus) and is kept in sync ([known-limitations.md](../product/known-limitations.md)).
- Anything that reads as a generic SaaS template: hero gradients, testimonial carousels, logo walls,
  "trusted by" bands.
- Promises the product can't keep, such as an access button that leads nowhere.
