import { describe, expect, it } from "vitest";
import type { Decision } from "@/api/hooks/decisions";
import { firmActions, promotesDirectly } from "./decision-actions";

/**
 * QA BUG-023: with "Library changes need approval" on, owners and library editors saw "Promote" on a name answer,
 * which the API refuses (409 library_approval_required), and were never offered "Propose".
 */
const name = { kind: "unknown_name", answer: "term-wall" } as unknown as Decision;
const other = { kind: "overlap", answer: true } as unknown as Decision;
const proposed = { ...name, proposal: { status: "open" } } as unknown as Decision;
const owner = { canAnswer: false, canPromote: true };
const estimator = { canAnswer: true, canPromote: false };

describe("what a decision's row offers for the firm", () => {
  it("with library approval on, an owner or library editor proposes a name answer like anyone else: no Promote", () => {
    expect(firmActions(name, { ...owner, libraryApproval: true })).toEqual({ promote: false, propose: true });
    expect(firmActions(name, { canAnswer: true, canPromote: true, libraryApproval: true })).toEqual({ promote: false, propose: true });
  });

  it("with approval off, they promote a name answer directly", () => {
    expect(firmActions(name, { ...owner, libraryApproval: false })).toEqual({ promote: true, propose: false });
  });

  it("whoever answers proposes; an answer that is no name is proposed, never promoted", () => {
    expect(firmActions(name, { ...estimator, libraryApproval: false })).toEqual({ promote: false, propose: true });
    expect(firmActions(name, { ...estimator, libraryApproval: true })).toEqual({ promote: false, propose: true });
    expect(firmActions(other, { ...owner, libraryApproval: false })).toEqual({ promote: false, propose: true });
  });

  it("offers nothing to someone who may neither answer nor promote, and no second proposal while one is open", () => {
    expect(firmActions(name, { canAnswer: false, canPromote: false, libraryApproval: true })).toEqual({ promote: false, propose: false });
    expect(firmActions(proposed, { ...owner, libraryApproval: true })).toEqual({ promote: false, propose: false });
  });
});

describe("promotesDirectly (the Questions tab, the Library's answers across projects)", () => {
  it("is the role's right while the org doesn't ask for a second person on library changes", () => {
    expect(promotesDirectly(true, { settings: {} })).toBe(true);
    expect(promotesDirectly(true, { settings: { libraryApproval: false } })).toBe(true);
    expect(promotesDirectly(true, { settings: { libraryApproval: true } })).toBe(false);
    expect(promotesDirectly(false, { settings: {} })).toBe(false);
  });
});
