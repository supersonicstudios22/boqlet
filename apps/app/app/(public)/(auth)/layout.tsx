import type { ReactNode } from "react";
import { AuthCard } from "@/components/shell/auth-card";

/** Sign-in, sign-up, password reset, invitations and the takeover question: one card under the wordmark (P66). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <AuthCard>{children}</AuthCard>;
}
