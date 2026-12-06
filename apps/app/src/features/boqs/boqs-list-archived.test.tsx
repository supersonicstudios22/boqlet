// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqsMessages from "../../../messages/en/boqs.json";
import common from "../../../messages/en/common.json";
import errors from "../../../messages/en/errors.json";

/**
 * The BoQs list and archived BoQs (F04 §6). QA BUG-007: the list read `GET /projects/{id}/boqs`, which leaves
 * archived BoQs out, so "Show archived" (shown when one is listed) never appeared and an archived BoQ could not be
 * found. The list asks for them (`includeArchived`), hides them by default and shows them on request.
 */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  const messages = { boqs: boqsMessages, common, errors };
  return { useTranslations: (namespace?: string) => createTranslator({ locale: "en", messages: messages as never, namespace: namespace as never }) };
});
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/features/orgs/org-context", () => ({ useOrg: () => ({ org: { id: "o1", slug: "acme" } }), useOrgScope: () => ({ org: { id: "o1", slug: "acme" } }) }));
vi.mock("@/features/projects/project-context", () => ({ useProjectScope: () => ({ project: { id: "p1" }, can: () => false }) }));
vi.mock("@/features/boqs/create-boq-dialog", () => ({ CreateBoqDialog: () => null }));
vi.mock("@/api/hooks/models", () => ({ useModels: () => ({ data: [] }) }));
vi.mock("@/i18n/use-relative-time", () => ({ useRelativeTime: () => () => "" }));

const boq = (name: string, archived: boolean) => ({
  id: name, name, archived, status: "working", newModelVersionsAvailable: false,
  currentRevision: { label: "Working", status: "draft", currentRun: null },
});
const requests = vi.hoisted(() => [] as unknown[]);
vi.mock("@/api/client", () => ({
  api: {
    // As the API answers: archived BoQs only when the request asks for them.
    GET: vi.fn(async (_path: string, init: { params: { query?: { includeArchived?: boolean } } }) => {
      requests.push(init.params.query);
      const all = [boq("Tender", false), boq("Abandoned variant", true)];
      return { data: init.params.query?.includeArchived ? all : all.filter((b) => !b.archived) };
    }),
  },
}));

const { default: BoqsPage } = await import("../../../app/(app)/[org]/projects/[projectId]/boqs/page");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = null;
  requests.length = 0;
});

async function mount() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root!.render(<QueryClientProvider client={client}><BoqsPage /></QueryClientProvider>));
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  return host;
}
const rows = (el: HTMLElement) => [...el.querySelectorAll('[data-testid^="boq-row-"]')].map((r) => r.getAttribute("data-testid"));

describe("the BoQs list and archived BoQs", () => {
  it("hides an archived BoQ by default and offers Show archived", async () => {
    const el = await mount();
    expect(requests).toEqual([{ includeArchived: true }]);
    expect(rows(el)).toEqual(["boq-row-Tender"]);
    expect(el.querySelector('[data-testid="show-archived"]')).not.toBeNull();
  });

  it("Show archived lists it, marked archived, with its link", async () => {
    const el = await mount();
    const toggle = el.querySelector<HTMLInputElement>('[data-testid="show-archived"]')!;
    act(() => toggle.click());
    expect(rows(el)).toEqual(["boq-row-Tender", "boq-row-Abandoned variant"]);
    const archived = el.querySelector('[data-testid="boq-row-Abandoned variant"]')!;
    expect(archived.textContent).toContain(boqsMessages.list.archived);
    expect(archived.querySelector("a")!.getAttribute("href")).toBe("/acme/projects/p1/boqs/Abandoned variant");
  });
});
