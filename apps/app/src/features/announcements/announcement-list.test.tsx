// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import shell from "../../../messages/en/shell.json";

/** Review D-57: the shell shows each running announcement with its level and link, and dismisses it per person. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { shell } as never, namespace: namespace as never }),
  };
});
const state = vi.hoisted(() => ({ dismissed: [] as string[], list: [] as unknown[] }));
vi.mock("@/api/hooks/support", () => ({
  useDismissAnnouncement: () => ({ mutate: (id: string) => state.dismissed.push(id) }),
  useAnnouncements: () => ({ data: state.list }),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement("a", { href, ...rest }, children) };
});
vi.mock("next/dynamic", async () => {
  const React = await import("react");
  // Resolve the lazily loaded list at once in tests.
  const { AnnouncementList } = await import("./announcement-list");
  return { default: () => (props: Record<string, unknown>) => React.createElement(AnnouncementList, props as never) };
});
vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  const Button = (props: Record<string, unknown>) => React.createElement("button", Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size")));
  return { Button };
});
vi.mock("lucide-react", async () => {
  const React = await import("react");
  return { XIcon: () => React.createElement("span") };
});

const { AnnouncementList } = await import("./announcement-list");
const { Announcements } = await import("./announcements");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  state.dismissed = [];
  state.list = [];
});
function render(node: ReactNode) {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

const when = { startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-02T00:00:00Z" };

describe("announcements in the shell", () => {
  it("shows each one with its level, text and link; a critical one is an alert", () => {
    const host = render(
      <AnnouncementList
        announcements={[
          { id: "a", text: "Maintenance tonight from 22:00 UTC.", level: "warning", link: "https://status.example.com", ...when },
          { id: "b", text: "Exports are failing.", level: "critical", link: "/help", ...when },
          { id: "c", text: "New: the support form.", level: "info", link: null, ...when },
        ]}
      />,
    );
    const items = [...host.querySelectorAll("[data-testid=announcement]")];
    expect(items.map((i) => i.getAttribute("data-level"))).toEqual(["warning", "critical", "info"]);
    expect(items[0]!.textContent).toContain(shell.announcements.levels.warning);
    expect(items[0]!.textContent).toContain("Maintenance tonight from 22:00 UTC.");
    const external = items[0]!.querySelector("a")!;
    expect(external.getAttribute("href")).toBe("https://status.example.com");
    expect(external.getAttribute("rel")).toBe("noopener noreferrer");
    expect(items[1]!.getAttribute("role")).toBe("alert");
    expect(items[1]!.querySelector("a")!.getAttribute("href")).toBe("/help");
    expect(items[2]!.querySelector("a")).toBeNull();
    expect(host.querySelector("section")!.getAttribute("aria-label")).toBe(shell.announcements.label);
  });

  it("dismisses one", () => {
    const host = render(<AnnouncementList announcements={[{ id: "a", text: "Hello", level: "info", ...when }]} />);
    const button = host.querySelector<HTMLButtonElement>("[data-testid=announcement-dismiss]")!;
    expect(button.getAttribute("aria-label")).toBe(shell.announcements.dismiss);
    act(() => button.click());
    expect(state.dismissed).toEqual(["a"]);
  });

  it("renders nothing while there is nothing to show", () => {
    expect(render(<Announcements />).innerHTML).toBe("");
    state.list = [{ id: "a", text: "Hello", level: "info", ...when }];
    expect(render(<Announcements />).querySelectorAll("[data-testid=announcement]")).toHaveLength(1);
  });
});
