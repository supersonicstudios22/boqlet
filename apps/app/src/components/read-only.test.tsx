// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ReadOnlyRegion, useReadOnly } from "./read-only";

/** Review E-34 (N-68): a read-only preset's controls are disabled one by one, not by a disabled fieldset. */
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
const flush = () => act(async () => await Promise.resolve());

function Probe() {
  const state = useReadOnly() ? "read-only" : "editable";
  return <span data-testid="probe">{state}</span>;
}

describe("ReadOnlyRegion", () => {
  it("disables its form controls, leaves a focusable box and navigation alone, and has no fieldset", () => {
    const host = mount(
      <ReadOnlyRegion readOnly>
        <input data-testid="i" />
        <select data-testid="s" />
        <textarea data-testid="t" />
        <button data-testid="b" />
        <div tabIndex={0} role="region" data-testid="box" />
        <span role="button" tabIndex={0} data-testid="nav" />
        <Probe />
      </ReadOnlyRegion>,
    );
    for (const id of ["i", "s", "t", "b"]) expect((host.querySelector(`[data-testid=${id}]`) as HTMLInputElement).disabled, id).toBe(true);
    expect(host.querySelector("fieldset")).toBeNull();
    expect(host.querySelector("[data-testid=box]")!.getAttribute("tabindex")).toBe("0");
    expect(host.querySelector("[data-testid=nav]")!.getAttribute("tabindex")).toBe("0");
    expect(host.querySelector("[data-testid=probe]")!.textContent).toBe("read-only");
  });

  it("disables controls that mount later and ones a component enables again", async () => {
    function Later() {
      const [shown, setShown] = useState(false);
      const [off, setOff] = useState(true);
      // Spans, not buttons: the region would disable buttons.
      return (
        <>
          <span data-testid="show" onClick={() => setShown(true)} />
          <span data-testid="enable" onClick={() => setOff(false)} />
          <button disabled={off} data-testid="toggled" />
          {shown && <input data-testid="late" />}
        </>
      );
    }
    const host = mount(
      <ReadOnlyRegion readOnly>
        <Later />
      </ReadOnlyRegion>,
    );
    act(() => host.querySelector<HTMLElement>("[data-testid=show]")!.click());
    await flush();
    expect((host.querySelector("[data-testid=late]") as HTMLInputElement).disabled).toBe(true);
    act(() => host.querySelector<HTMLElement>("[data-testid=enable]")!.click());
    await flush();
    expect((host.querySelector("[data-testid=toggled]") as HTMLButtonElement).disabled).toBe(true);
  });

  it("turning editable enables again what it disabled, and only that", () => {
    function Host() {
      const [readOnly, setReadOnly] = useState(true);
      return (
        <>
          <span data-testid="permit" onClick={() => setReadOnly(false)} />
          <ReadOnlyRegion readOnly={readOnly}>
            <button data-testid="b" />
            <button disabled data-testid="own" />
            <Probe />
          </ReadOnlyRegion>
        </>
      );
    }
    const host = mount(<Host />);
    expect(host.querySelector<HTMLButtonElement>("[data-testid=b]")!.disabled).toBe(true);
    // As the permissions arrive: the region turns editable.
    act(() => host.querySelector<HTMLElement>("[data-testid=permit]")!.click());
    expect(host.querySelector<HTMLButtonElement>("[data-testid=b]")!.disabled).toBe(false);
    expect(host.querySelector<HTMLButtonElement>("[data-testid=own]")!.disabled).toBe(true);
    expect(host.querySelector("[data-testid=probe]")!.textContent).toBe("editable");
  });
});
