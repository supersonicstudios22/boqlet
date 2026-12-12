import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/auth/auth-gate";
import { AppProviders } from "@/components/providers";
import { PageLoading } from "@/components/page-loading";
import { NotFoundGate } from "@/components/errors/not-found-gate";
import { AdminShell } from "@/features/admin/admin-shell";

/** The platform admin console (F19, S36) has its own layout, outside the org chrome. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      {/* A wait before the gate shows the page loader, never a blank page (P71). */}
      <Suspense fallback={<PageLoading />}>
        <AuthGate>
          <AdminShell>
            <NotFoundGate framed>{children}</NotFoundGate>
          </AdminShell>
        </AuthGate>
      </Suspense>
    </AppProviders>
  );
}
