# F07 3D viewer

> **Status (2026-11-22):** Built. three.js viewer over the engine's `geometry.glb` (`apps/app/src/features/viewer`): highlight, element to lines, colour modes, section box, storey filter, isolate/hide, box select. In the Changes tab a changed element lists its lines from both runs with before, after and delta (TF-102); in the split view the line detail sits above the 3D view (TF-107).
> **Not built / differs** (also in [known limitations](../known-limitations.md)):
> - **Shared filter bar (review D-54, 2026-12-01):** one filter bar for the sheet and the 3D view (`features/boq-sheet/filter-bar.tsx`, the C-01 chips), its filters kept per run while the page is open (`filter-store.ts`), so the split view's two panes and the Viewer tab show the same thing; it adds IFC class and type (from the models' scene index, through each line's elements; only the matching elements of a line are shown strongly), material (the dictionary term a line is keyed by) and "changed since" a saved version (the change report's added and changed lines). A picked element's class, type and materials each have "show only this" in its panel, which sets the same filter. Material comes from the line keys: a line whose rule does not key by material has none, and the scene index carries no material per element.
> - **Viewer at scale (review D-55, 2026-12-01):** the elements are merged per batch (`features/viewer/batches.ts`, at most 262,144 vertices each, one material) with an element index on every vertex; colours and solid / ghost / hidden states are one texel per element in a state texture, so a repaint (colour mode, selection, filter, isolate, storey) is one pass and one upload; picking renders the indices of the elements whose box the cursor's ray crosses to a 1x1 target (the id buffer; review G-006: 5–16 ms at 200k elements, without a GPU); edges are merged per batch. "Show in 3D" from a question with more than 300 GlobalIds carries the question's id (`?question=`), and the Viewer tab takes its elements from the run's questions; the panel lists show at most 200 elements with the count of the rest. Without a GPU (software WebGL, told by the renderer's name: `webgl.ts` `softwareWebGL`; review G-109, DEC-373) each frame is drawn off screen and shown once the browser has drawn it, so the page is never held while it is rasterised (no task over 169 ms at 200k elements, against 1.5–2.8 s before); there it draws without anti-aliasing, leaves the outlines out while the camera moves, and picks a click made while a frame is being drawn once it is shown. With a GPU nothing changes. WebGL 2 is required (three.js needs it). Not yet: the glTF parse runs on the main thread (a long task while a large model loads); the 200k budget is measured by the nightly `@perf-viewer` spec only.
> - That Open Engine (D66) is not used; it stays a later option.

## Purpose

Show where a number comes from. Click a line and see its elements. Click an element and see
which lines it feeds. Spot what is not measured.

## Behaviour

1. **Source of geometry:** the engine's per-version `geometry.glb` (one mesh node per GlobalId,
   float32, for display) and `scene.json` (engine `SceneIndex`: per element IFC class, name,
   type, storey, parent, the mesh nodes that draw it; spaces; openings). Fetched by
   `GET /model-versions/{id}/geometry` (302 to a signed URL, cached by the browser:
   immutable) and `GET /model-versions/{id}/scene`.
2. **Several models:** the viewer loads every model version in the run's inputs into one
   scene, with a toggle per model (and its discipline colour). Models are shown where they are
   modelled: an `alignment` answer aligns them for the engine's checks only (BR-32).
3. **Line → elements:** selecting a line (sheet or detail) highlights `trace.elements[].guid`,
   mapping through `scene.elements[guid].parts` for aggregates (roofs, stairs), and frames
   them. Everything else is ghosted (setting: ghost / hide / normal).
4. **Element → lines:** clicking an element shows a panel: IFC class, name, type, storey,
   model, key properties, and **the lines it contributes to** (`GET /runs/{runId}/elements/{guid}`
   → `{element, lines: [{lineKey, description, quantity share}]}`). Each line is clickable back
   to the sheet.
5. **Colour modes:**
   - *Coverage*: measured (in at least one line), excluded (by scope or rule), unmatched
     (question), covered by parent. Built from `RunLineElement` + run questions.
   - *Code group*: colour by top-level group of the chosen classification.
   - *Source*: measured / derived-from / overridden.
   - *Model*: colour per discipline.
   - *Changes* (revisions, F08): added, changed and unchanged elements against the compared
     run; removed elements drawn as ghosts from the earlier version when its geometry is
     available.
   - *Edited*: elements whose lines carry an edit (F06 §6): the current edits, as the sheet shows them, in the Viewer tab and the sheet's model pane alike (QA BUG-035).
6. **Tools (v1):** orbit/pan/zoom, fit to selection, storey filter (show one storey), section
   box (one box, axis-aligned), isolate selection, hide selection, reset. No measuring tools in v1.
7. **Entry points:** the Viewer tab in the BoQ workspace (split with the sheet on wide screens),
   "Show in 3D" from line detail, questions and input-check rows, and the model version page
   (no run: coverage mode unavailable, only checks).
8. **Performance:** load glb progressively per model. Show element count and load progress.
   Above 200k elements, merge meshes per material for display and keep picking by an id
   buffer (see `docs/architecture/frontend.md`).

9. **Editing with the model** (P25). The 3D view is part of the work, not a separate tab:
   - On screens 1280 px and wider, the BoQ workspace opens **sheet and model side by side**
     (resizable; the model can be collapsed). Selection is shared both ways. On a first visit
     the model opens narrow (the sheet takes 68 %); whether it is open and the sheet's share of
     the width are the user's preferences, kept on the server (`sheetModelOpen`, `sheetSplit`,
     review C-03), so they are the same in every browser. A line's detail opens as a resizable
     drawer over the model, never as a third column.
   - **One filter bar drives both**: storey, model, IFC class, type, material (dictionary
     term), code group, source, edited, excluded, changed since a revision. Filtering narrows
     the sheet's lines and shows only their elements in the model (others ghosted).
   - **Groups:** selecting a section row highlights all elements of its lines; the legend of
     the *Code group* mode is clickable the same way.
   - **Pick in the model:** click, shift-click or box-select elements → a panel lists "N
     lines from M elements" with the bulk actions of F06 §6 (move, exclude, request prices)
     and a filter "only these lines".
   - **Revisions:** in the Changes tab (F08) the model opens in *Changes* mode; clicking a
     changed element shows its lines before and after with Δ.
   - Keyboard: Esc clears the selection, F frames it, H hides it, I isolates it.

## Implementation

The viewer (`apps/app/src/features/viewer/scene-view.ts`, `batches.ts`, `links.ts`, `model-viewer.tsx`; ported from
the proof of concept, tag `poc-final`) does line ↔ element linking with three.js over `geometry.glb`.
It keeps the GlobalId-named node convention and the `SceneIndex.parts` mapping. D66 (That Open Engine) stays
an option for later sections/plans/measuring; v1 keeps the engine-produced glb so there is one
geometry source of truth.

## API

`GET /model-versions/{versionId}/geometry`, `GET /model-versions/{versionId}/scene`,
`GET /runs/{runId}/elements/{guid}`, `GET /runs/{runId}/coverage` (per GlobalId status for
colour mode; compact arrays).

## Acceptance criteria

- [ ] Selecting a Duplex line highlights exactly its trace elements (roof lines highlight the roof slab parts).
- [ ] Clicking any element lists every line it contributes to, with its share.
- [ ] Coverage mode shows unmatched elements in a distinct colour, and their count equals the `unmatched` question occurrences.
- [ ] A two-model run shows both models, each toggleable.
- [ ] Filtering the sheet by storey and code group shows only those lines and only their elements in the model; box-selecting elements lists their lines with the bulk actions.
- [ ] In the Changes tab, the Duplex v1 → v2 elements are coloured added / changed, and clicking one shows its lines before and after.
- [ ] The Duplex viewer is interactive within 3 s of opening the tab on a warm cache.
