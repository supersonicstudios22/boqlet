import type { ReactNode } from "react";
import { PlanBanner } from "./plan-banner";
import { ShellFrame } from "./shell-frame";

/** The chrome of every `/{org}` route (`ShellFrame`), with the org's plan banner over the page (review D-17). */
export function AppShell({ org, children }: { org: string; children: ReactNode }) {
  return (
    <ShellFrame org={org} notices={<PlanBanner />}>
      {children}
    </ShellFrame>
  );
}
