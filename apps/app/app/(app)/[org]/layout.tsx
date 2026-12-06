import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { NotFoundGate } from "@/components/errors/not-found-gate";
import { OrgProvider } from "@/features/orgs/org-context";
import { SetupGate } from "@/features/setup/setup-gate";

/** Org chrome: the org is resolved by slug from `GET /me`; orgs the user isn't in show 404, as does a page whose resource the API doesn't have; until setup is finished, pages lead to the wizard (TF-139). */
export default async function OrgLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org } = await params;
  return (
    <OrgProvider slug={org}>
      <AppShell org={org}>
        {/* A page whose project, BoQ, model or preset isn't there: the not-found page inside the shell (QA BUG-054). */}
        <NotFoundGate>
          <SetupGate>{children}</SetupGate>
        </NotFoundGate>
      </AppShell>
    </OrgProvider>
  );
}
