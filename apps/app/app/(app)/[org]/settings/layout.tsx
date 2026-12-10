import type { ReactNode } from "react";
import { SettingsNav } from "@/features/settings/settings-nav";

/** Org settings (S21–S25): the sections in the shell's tab row (P64), and the section. */
export default async function SettingsLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org } = await params;
  return (
    <div className="flex flex-col gap-4">
      <SettingsNav org={org} />
      {children}
    </div>
  );
}
