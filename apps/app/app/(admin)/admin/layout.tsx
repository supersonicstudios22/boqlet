import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/auth/auth-gate";
import { AppProviders } from "@/components/providers";
import { NotFoundGate } from "@/components/errors/not-found-gate";
import { AdminShell } from "@/features/admin/admin-shell";

/** The platform admin console (F19, S36) has its own layout, outside the org chrome. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      {/* The Technical direction's tokens (globals.css, P64) apply while this marker is on the page. */}
      <div data-ui="technical" hidden />
      <Suspense>
        <AuthGate>
          <AdminShell>
            <NotFoundGate framed>{children}</NotFoundGate>
          </AdminShell>
        </AuthGate>
      </Suspense>
    </AppProviders>
  );
}
