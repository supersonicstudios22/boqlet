// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator } from "use-intl/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import boqs from "../../../messages/en/boqs.json";
import sr from "../../../messages/sr/boqs.json";

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const t = createTranslator({ locale: "en", messages: { boqs }, namespace: namespace as "boqs" }) as unknown as (key: string, values?: object) => string;
    return (key: string, values?: object) => t(key, values);
  },
  useFormatter: () => ({ number: (value: number, options: Intl.NumberFormatOptions) => new Intl.NumberFormat("en", options).format(value) }),
}));
vi.mock("lucide-react", () => ({ Download: () => null }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/api/client", () => ({ api: {} }));
// The export's job as the API gives it, per test.
let job: { status?: string; isPending?: boolean; isError?: boolean; progress?: { stage: string; pct: number } } = {};
const asked: (string | undefined)[] = [];
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { queryKey: readonly unknown[]; enabled?: boolean }) => {
    if (options.enabled === false) return { data: undefined, isPending: true, isError: false };
    if (options.queryKey[0] === "export") {
      asked.push(String(options.queryKey[1]));
      return { data: { id: "export-1", jobId: "job-1" }, isPending: false, isError: false };
    }
    return { data: job.status ? { status: job.status, progress: job.progress } : undefined, isPending: !!job.isPending, isError: !!job.isError };
  },
}));

const { VersionExcel, excelState, RECENT_MS } = await import("./version-excel");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  asked.length = 0;
});

const justNow = () => new Date(Date.now() - 5_000).toISOString();
function row(status: typeof job, { issuedAt = justNow(), onDownload = () => {} } = {}) {
  job = status;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<VersionExcel exportId="export-1" issuedAt={issuedAt} busy={false} onDownload={onDownload} />));
  return host;
}
const button = (host: HTMLElement) => host.querySelector<HTMLButtonElement>("[data-testid=version-excel]");
const writing = (host: HTMLElement) => host.querySelector("[data-testid=version-excel-writing]");

/** QA BUG-118: a saved version's Excel is offered when its job has written it (the API answers 409 export_not_ready before). */
describe("VersionExcel", () => {
  it.each(["queued", "running"])("reads 'Writing the Excel…' and offers no download while the job is %s", (status) => {
    const host = row({ status });
    expect(writing(host)?.textContent).toBe("Writing the Excel…");
    expect(button(host)).toBeNull();
    expect(host.firstElementChild?.getAttribute("data-state")).toBe("writing");
  });

  it("says how far the workbook is while the job reports it (QA BUG-047)", () => {
    const host = row({ status: "running", progress: { stage: "export", pct: 60 } });
    expect(writing(host)?.textContent).toBe("Writing the Excel… 60%");
    expect(host.firstElementChild?.getAttribute("data-state")).toBe("writing");
    // every locale has the text
    expect(sr.versions.noExcelProgress).toContain("{percent}");
  });

  it("offers the download when the job has succeeded", () => {
    const onDownload = vi.fn();
    const host = row({ status: "succeeded" }, { onDownload });
    expect(writing(host)).toBeNull();
    expect(button(host)!.disabled).toBe(false);
    act(() => button(host)!.click());
    expect(onDownload).toHaveBeenCalledWith("export-1");
  });

  it.each(["failed", "cancelled"])("says the Excel was not written when the job %s", (status) => {
    const host = row({ status });
    expect(button(host)).toBeNull();
    expect(host.querySelector("[data-testid=version-excel-failed]")?.textContent).toBe("The Excel was not written.");
  });

  it("holds the download back while the job's state is being read, and offers it when the job can't be read", () => {
    let host = row({ isPending: true });
    expect(button(host)!.disabled).toBe(true);
    act(() => root?.unmount());
    host = row({ isError: true });
    expect(button(host)!.disabled).toBe(false);
  });

  it("doesn't ask about the job of a version saved long ago: its file is written, or the download says why not", () => {
    const host = row({ status: "queued" }, { issuedAt: new Date(Date.now() - RECENT_MS - 60_000).toISOString() });
    expect(asked).toEqual([]);
    expect(button(host)!.disabled).toBe(false);
  });

  it("maps a job's status to the row's state", () => {
    expect([undefined, "queued", "running", "succeeded", "failed", "cancelled"].map((s) => excelState(s as never))).toEqual(["ready", "writing", "writing", "ready", "failed", "failed"]);
  });

  it("has the new text in every locale", () => {
    expect(sr.versions).toHaveProperty("excelFailed");
  });
});
