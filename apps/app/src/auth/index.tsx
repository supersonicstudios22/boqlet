"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { setAccessTokenSource } from "@/api/client";
import { registerGlobalErrorHandler } from "@/api/global-errors";
import type { AuthAdapter, SessionNeed } from "./AuthAdapter";
import { nativeAuthAdapter } from "./adapters/native";
import { isLeaving, startLeaving } from "./leaving";

/** Native sign-in (P50); the legacy Keycloak adapter is gone (D209, review E-24). Enterprise sign-in ends in the same session (D192). */
export const authAdapter: AuthAdapter = nativeAuthAdapter;

// The API client asks the adapter for the token on every request.
setAccessTokenSource(() => authAdapter.getAccessToken());

const AuthContext = createContext<AuthAdapter>(authAdapter);

/** 401 codes that mean "signed out on purpose", with a message on the sign-in page (F01 §10). */
export const SIGNED_OUT_REASONS = new Set(["session_replaced", "session_expired", "session_ended"]);

/**
 * Signs out because the app's session ended elsewhere (taken over, or idle): the sign-in page
 * says why. Used by the 401 handler and by the `session.revoked` event.
 */
export function signedOut(reason: string) {
  if (isLeaving()) return;
  startLeaving();
  void authAdapter.signOut({ returnTo: window.location.pathname + window.location.search, reason });
}

/**
 * Provides the adapter and sends every 401 to its sign-in, back to where the user was; a replaced or
 * expired session signs out with the reason (F01 §10).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(
    () =>
      registerGlobalErrorHandler("unauthorized", (error) => {
        if (isLeaving()) return;
        if (SIGNED_OUT_REASONS.has(error.code)) signedOut(error.code);
        else {
          startLeaving();
          void authAdapter.signIn({ returnTo: window.location.pathname + window.location.search });
        }
      }),
    [],
  );
  return <AuthContext.Provider value={authAdapter}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
export const useSession = (need?: SessionNeed) => authAdapter.useSession(need);
