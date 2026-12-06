"use client";

import { useEffect, useState } from "react";
import { viewerPalette, type ViewerPalette } from "./palette";

/**
 * The page's colours for the 3D view, read again whenever the theme of the page changes (review C-55).
 * The theme is a class on `<html>` that the theme provider sets after React has rendered, so the tokens are
 * read when that class (or the element's style) changes, never during the render that asked for the change:
 * read there, they are still the previous theme's (QA BUG-100: a dark page with a light viewer).
 */
export function useViewerPalette(read: () => ViewerPalette = viewerPalette): ViewerPalette {
  const [palette, setPalette] = useState(read);
  useEffect(() => {
    const update = () => {
      const next = read();
      setPalette((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => observer.disconnect();
  }, [read]);
  return palette;
}
