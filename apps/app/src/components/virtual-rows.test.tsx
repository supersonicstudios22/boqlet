// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import common from "../../messages/en/common.json";

/** Review E-34 (N-67): the virtual Log, Audit and Decisions lists are tables to a screen reader. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return { useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { common } as never, namespace: namespace as never }) };
});
// jsdom has no layout: the virtualizer shows every row.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, start: index * 32, end: index * 32 + 32 })),
    getTotalSize: () => count * 32,
    measureElement: () => {},
  }),
}));
const { VirtualRows } = await import("./virtual-rows");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
const mount = (node: ReactNode) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
};
const items = ["a", "b", "c"];
const [SEQ, MESSAGE] = ["Seq", "Message"];
const messageOf = (i: string) => `message ${i}`;

describe("VirtualRows", () => {
  it("with a header: a table with its row count, a header row and rows numbered after it", () => {
    const host = mount(
      <VirtualRows
        testId="log"
        items={items}
        rowKey={(i) => i}
        header={
          <div>
            <span role="columnheader">{SEQ}</span>
            <span role="columnheader">{MESSAGE}</span>
          </div>
        }
        renderRow={(i) => (
          <div>
            <span role="cell">{i}</span>
            <span role="cell">{messageOf(i)}</span>
          </div>
        )}
      />,
    );
    const table = host.querySelector("[role=table]")!;
    expect(table.getAttribute("aria-rowcount")).toBe("4");
    const rows = [...table.querySelectorAll("[role=row]")];
    expect(rows.map((r) => r.getAttribute("aria-rowindex"))).toEqual(["1", "2", "3", "4"]);
    expect([...rows[0]!.querySelectorAll("[role=columnheader]")].map((c) => c.textContent)).toEqual(["Seq", "Message"]);
    expect([...rows[2]!.querySelectorAll("[role=cell]")].map((c) => c.textContent)).toEqual(["b", "message b"]);
    // Every row sits in a row group under the table.
    for (const row of rows) expect(row.parentElement!.closest("[role=rowgroup]")).not.toBeNull();
  });

  it("while more pages may come the row count is unknown (-1)", () => {
    const host = mount(<VirtualRows items={items} rowKey={(i) => i} header={<div />} renderRow={(i) => <div>{i}</div>} hasMore />);
    expect(host.querySelector("[role=table]")!.getAttribute("aria-rowcount")).toBe("-1");
  });

  it("without a header it stays a plain list region (the activity feed)", () => {
    const host = mount(<VirtualRows items={items} rowKey={(i) => i} renderRow={(i) => <div>{i}</div>} />);
    expect(host.querySelector("[role=table]")).toBeNull();
    expect(host.querySelector("[role=row]")).toBeNull();
    expect(host.querySelector("[role=region]")).not.toBeNull();
  });
});

/**
 * Review G-049: a virtual table's header and each row are separate grids with the same template, so a track sized by
 * its content (`auto`, `min-content`, `max-content`, `fit-content`) resolves differently in each and the columns
 * drift apart (the Decisions table's actions column put the answer under "Question"). Every grid template in a file
 * that renders `VirtualRows` with a header uses fixed sizes and shares of the width only.
 */
describe("virtual tables' column tracks", () => {
  it("no grid template of a virtual table sizes a track by its content", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const src = join(process.cwd(), "src");
    const files = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
      .map((f) => ({ f, text: readFileSync(join(src, f), "utf8") }))
      .filter(({ text }) => /<VirtualRows\b[\s\S]*?\bheader=/.test(text));
    expect(files.map(({ f }) => f.replaceAll("\\", "/")).sort()).toEqual(
      expect.arrayContaining(["features/audit/audit-view.tsx", "features/boq-sheet/log-tab.tsx", "features/decisions/decisions-table.tsx"]),
    );
    const contentSized = files.flatMap(({ f, text }) =>
      [...text.matchAll(/grid-cols-\[([^\]]+)\]/g)].filter((m) => /(^|[_(,])(auto|min-content|max-content|fit-content)\b/.test(m[1]!)).map((m) => `${f}: ${m[0]}`),
    );
    expect(contentSized).toEqual([]);
  });
});
