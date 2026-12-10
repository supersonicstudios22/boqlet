// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../../../messages/en/admin.json";
import auth from "../../../messages/en/auth.json";
import common from "../../../messages/en/common.json";

/** Review E-37 (N-80): the admin's user list names a session by its browser and system, as the takeover question does. */
vi.mock("next-intl", async () => {
  const { createTranslator } = await import("use-intl/core");
  return {
    useTranslations: (namespace: string) => createTranslator({ locale: "en", messages: { admin, auth, common } as never, namespace: namespace as never }),
    useFormatter: () => ({ dateTime: (d: Date) => d.toISOString() }),
  };
});
vi.mock("sonner", () => ({ toast: { success: () => {} } }));
const user = (email: string, activeSession?: Record<string, unknown>) => ({ id: email, name: email, email, orgs: [], createdAt: "2026-12-01T09:00:00Z", activeSession });
vi.mock("@/api/hooks/admin", () => ({
  useAdminUsers: () => ({
    data: {
      pages: [
        {
          items: [
            user("a@example.com", { id: "s1", status: "active", deviceLabel: "Web browser", browser: "Chrome", os: "Windows", lastSeenAt: "2026-12-01T09:00:00Z" }),
            user("b@example.com", { id: "s2", status: "active", deviceLabel: "Web browser", lastSeenAt: "2026-12-01T09:00:00Z" }),
          ],
        },
      ],
    },
    isPending: false,
    isError: false,
    hasNextPage: false,
  }),
  useAdminEndSession: () => ({ mutateAsync: async () => {} }),
}));
vi.mock("@/components/confirm-dialog", () => ({ ConfirmDialog: ({ trigger }: { trigger: ReactNode }) => trigger }));
vi.mock("@/components/ui/button", () => ({
  Button: (props: Record<string, unknown>) => <button {...Object.fromEntries(Object.entries(props).filter(([k]) => k !== "variant" && k !== "size"))} />,
}));
vi.mock("@/components/ui/input", () => ({ Input: (props: Record<string, unknown>) => <input {...(props as object)} /> }));

const { AdminUsersView } = await import("./users");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("admin users (E-37)", () => {
  it("a session reads 'Chrome on Windows'; without them, the device's label", () => {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<AdminUsersView />));
    expect(host.querySelector("[data-testid='users-session-a@example.com']")!.textContent).toBe("Chrome on Windows");
    expect(host.querySelector("[data-testid='users-session-b@example.com']")!.textContent).toBe("Web browser");
  });
});
