import type { ReactElement, ReactNode } from "react";
import { vi } from "vitest";

/** Unit tests render a tooltip's trigger only (`vitest.config.ts`). */
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactElement }) => children,
  TooltipProvider: ({ children }: { children: ReactNode }) => children,
}));
