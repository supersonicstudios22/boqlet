"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { HumanCheckConfig } from "./config";

type HumanCheckSetup = { config: HumanCheckConfig | null; nonce?: string };

const HumanCheckContext = createContext<HumanCheckSetup>({ config: null });

/**
 * The human check's widget configuration and the response's CSP nonce, from the root layout (read on the server at
 * request time, `humanCheckConfig`) to the public forms that show the widget.
 */
export function HumanCheckProvider({ config, nonce, children }: HumanCheckSetup & { children: ReactNode }) {
  return <HumanCheckContext.Provider value={{ config, nonce }}>{children}</HumanCheckContext.Provider>;
}

export function useHumanCheck(): HumanCheckSetup {
  return useContext(HumanCheckContext);
}
