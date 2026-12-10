// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createFormatter, createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Decision } from "@/api/hooks/decisions";
import en from "../../../messages/en/questions.json";
import sr from "../../../messages/sr/questions.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { questions: en }, namespace: namespace as "questions" }) as unknown as (key: string, values?: object) => string;
    return (key: string, values?: object) => t(key, values);
  },
  useFormatter: () => createFormatter({ locale: "en", timeZone: "UTC" }),
  useLocale: () => "en",
}));
const idle = { mutate: () => {}, isPending: false, error: null };
vi.mock("@/api/hooks/decisions", () => ({
  // a colleague's answer is replaced: the flow asks first (review C-17)
  answerImpact: async () => ({ reopened: [], replaced: [{ id: "d", decidedBy: { id: "erin", name: "Erin" }, decidedAt: "2026-11-23T10:00:00Z", answer: "concrete" }], appliesTo: [] }),
  useAnswer: () => idle,
  useClearDecision: () => idle,
  useTerms: () => ({ data: [] }),
}));
vi.mock("@/api/hooks/boqs", () => ({ useBoqs: () => ({ data: [] }) }));
vi.mock("@/api/hooks/me", () => ({ useMe: () => ({ data: { user: { id: "ana" } } }) }));
vi.mock("@/components/errors/use-error-message", () => ({ useErrorMessage: () => () => "" }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "org" } }) }));
vi.mock("@/components/ui/alert-dialog", () => {
  const Box = ({ children, ...rest }: { children?: React.ReactNode; "data-testid"?: string }) => <div data-testid={rest["data-testid"]}>{children}</div>;
  return {
    AlertDialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <div>{children}</div> : null),
    AlertDialogAction: Box, AlertDialogCancel: Box, AlertDialogContent: Box, AlertDialogDescription: Box, AlertDialogFooter: Box, AlertDialogHeader: Box, AlertDialogTitle: Box,
  };
});

const { useAnswerFlow } = await import("./answer-flow");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const decision = (over: Partial<Decision>): Decision => ({
  id: "d", projectId: "p", questionId: "q", kind: "unknown_name", answer: "concrete", decidedAt: "2026-11-23T10:00:00Z", decidedBy: { id: "erin", name: "Erin" }, ...over,
});

type Flow = ReturnType<typeof useAnswerFlow>;
let flow!: Flow;
function Harness({ onFlow }: { onFlow: (flow: Flow) => void }) {
  const current = useAnswerFlow("p");
  useEffect(() => {
    onFlow(current);
  });
  return current.dialog;
}
async function open(act1: () => unknown) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Harness onFlow={(f) => (flow = f)} />));
  await act(async () => void (await act1()));
  return host;
}
const SENTENCE = "The name’s entry in the project dictionary is removed with the answer, and the next run asks about this name again.";
const note = (host: HTMLElement) => host.querySelector("[data-testid=clears-dictionary-entry]");

/** QA BUG-114: since BUG-008 clearing a name answer removes its project-dictionary entry; the confirmation says so. */
describe("the confirmation for clearing an answer", () => {
  it("says that a name answer's project-dictionary entry is removed and the next run asks again", async () => {
    const host = await open(() => flow.remove(decision({})));
    expect(host.querySelector("[data-testid=reopen-warning]")).not.toBeNull();
    expect(note(host)?.textContent).toBe(SENTENCE);
  });

  it("doesn't say it for an answer that has no dictionary entry: another kind, or a name left as it is", async () => {
    let host = await open(() => flow.remove(decision({ kind: "missing_value", answer: 0.2 })));
    expect(host.querySelector("[data-testid=reopen-warning]")).not.toBeNull();
    expect(note(host)).toBeNull();
    act(() => root?.unmount());
    host = await open(() => flow.remove(decision({ answer: null })));
    expect(note(host)).toBeNull();
  });

  it("doesn't say it when an answer is replaced, not cleared", async () => {
    const d = decision({});
    const host = await open(() => flow.submit({ decisions: [{ questionId: d.questionId, kind: d.kind, answer: "brick" }] }, undefined, [d]));
    expect(host.querySelector("[data-testid=reopen-warning]")).not.toBeNull();
    expect(note(host)).toBeNull();
  });

  it("has the sentence in every locale", () => {
    expect(sr.reopen).toHaveProperty("clearsDictionaryEntry");
    expect((sr.reopen as Record<string, string>).clearsDictionaryEntry).not.toBe(SENTENCE);
  });
});
