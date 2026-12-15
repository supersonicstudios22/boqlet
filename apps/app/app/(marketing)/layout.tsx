import type { ReactNode } from "react";

/** The public site: the signed-out pages' fixed look (globals.css "marketing", P66) applies while the marker is on the page. */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div data-ui="marketing" hidden />
      {children}
    </>
  );
}
