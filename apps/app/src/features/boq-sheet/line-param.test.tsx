// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

/** QA BUG-139: a `?line=` that changes while the sheet is open (the palette, a line of the open BoQ) selects that line. */

let params = new URLSearchParams();
vi.mock("next/navigation", () => ({ useSearchParams: () => params }));

const { useLineParam } = await import("./line-param");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

function Sheet() {
  const [selected, setSelected] = useLineParam();
  return (
    <>
      <p>{selected ?? "none"}</p>
      <button data-key="slabs|c" onClick={() => setSelected("slabs|c")} />
      <button data-key="" onClick={() => setSelected(null)} />
    </>
  );
}
const click = (host: HTMLElement, key: string) => act(() => host.querySelector<HTMLButtonElement>(`button[data-key="${key}"]`)!.click());

describe("BUG-139 the sheet follows ?line=", () => {
  it("selects the line the URL names at mount and each line it names later", () => {
    params = new URLSearchParams({ tab: "sheet", line: "walls|a" });
    const host = document.createElement("div");
    root = createRoot(host);
    act(() => root!.render(<Sheet />));
    expect(host.querySelector("p")!.textContent).toBe("walls|a");

    // The palette picks another line of the same BoQ: same page, new parameter.
    params = new URLSearchParams({ tab: "sheet", line: "walls|b" });
    act(() => root!.render(<Sheet />));
    expect(host.querySelector("p")!.textContent).toBe("walls|b");

    // A click in the sheet selects as before; a render with the same parameter doesn't take it back.
    click(host, "slabs|c");
    act(() => root!.render(<Sheet />));
    expect(host.querySelector("p")!.textContent).toBe("slabs|c");

    // The detail closed, then the parameter goes away: the selection stays closed.
    click(host, "");
    params = new URLSearchParams({ tab: "sheet" });
    act(() => root!.render(<Sheet />));
    expect(host.querySelector("p")!.textContent).toBe("none");
  });
});
