"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { useSearchParams } from "next/navigation";

/**
 * The sheet's selected line, opened from elsewhere by `?line=` (the viewer's "Open in the sheet", the palette's line
 * hits). The parameter is followed while the sheet stays mounted, not only read when it mounts (QA BUG-139): picking a
 * line of the BoQ that is already open changes `?line=` on the same page, and that line is selected (its detail opens).
 * A parameter that goes away leaves the selection as it is.
 */
export function useLineParam(): [string | null, Dispatch<SetStateAction<string | null>>] {
  const line = useSearchParams().get("line");
  const [selected, setSelected] = useState<string | null>(line);
  const [followed, setFollowed] = useState<string | null>(line);
  if (line !== followed) {
    // Adjusting state while rendering (React's pattern for state that follows a prop): no extra render with the old line.
    setFollowed(line);
    if (line) setSelected(line);
  }
  return [selected, setSelected];
}
