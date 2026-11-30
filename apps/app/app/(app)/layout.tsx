import { Suspense, type ReactNode } from "react";
import { AuthGate } from "@/auth/auth-gate";
import { AppProviders } from "@/components/providers";
import { TermsGate } from "@/features/legal/terms-gate";
import { LocaleSync } from "@/i18n/locale-sync";
import { RealtimeProvider } from "@/realtime/realtime-provider";

/** The signed-in app: query cache, global error handling, the auth gate, the SSE connection and the terms gate (D-10). */
export default function SignedInLayout({ children }: { children: ReactNode }) {
  return (
    <AppProviders>
      <Suspense>
        <AuthGate>
          <RealtimeProvider>{children}</RealtimeProvider>
          <TermsGate />
          <LocaleSync />
        </AuthGate>
      </Suspense>
    </AppProviders>
  );
}
