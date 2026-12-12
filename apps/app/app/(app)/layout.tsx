import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/auth/auth-gate";
import { AppProviders } from "@/components/providers";
import { PageLoading } from "@/components/page-loading";
import { NotFoundGate } from "@/components/errors/not-found-gate";
import { TermsGate } from "@/features/legal/terms-gate";
import { LocaleSync } from "@/i18n/locale-sync";
import { RealtimeProvider } from "@/realtime/realtime-provider";

/** The signed-in app: query cache, global error handling, the auth gate, the SSE connection and the terms gate (D-10). */
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      {/* A wait before the gate shows the page loader, never a blank page (P71). */}
      <Suspense fallback={<PageLoading />}>
        <AuthGate>
          <RealtimeProvider>
            <NotFoundGate framed>{children}</NotFoundGate>
          </RealtimeProvider>
          <TermsGate />
          <LocaleSync />
        </AuthGate>
      </Suspense>
    </AppProviders>
  );
}
