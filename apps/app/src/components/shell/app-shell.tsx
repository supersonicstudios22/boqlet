import type { ReactNode } from "react";
import { ShellFrame } from "./shell-frame";

/** The chrome of every `/{org}` route (`ShellFrame`). */
export function AppShell({ org, children }: { org: string; children: ReactNode }) {
  return <ShellFrame org={org}>{children}</ShellFrame>;
}
