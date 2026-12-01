"use client";

import dynamic from "next/dynamic";

/**
 * The 3D view, loaded when it is first shown (review D-54/D-55): the BoQ workspace's first load stays within its
 * bundle budget (DEC-197) whichever tab opens, and three.js itself still loads on demand inside it (`scene-view.ts`).
 */
export const LazyModelViewer = dynamic(() => import("./model-viewer").then((m) => m.ModelViewer), {
  ssr: false,
  loading: () => <div className="min-h-[520px] border border-border bg-muted/40" aria-busy="true" data-testid="viewer-loading" />,
});
