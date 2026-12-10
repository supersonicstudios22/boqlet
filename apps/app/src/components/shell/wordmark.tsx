import { APP_NAME } from "@/config";
import { cn } from "@/lib/utils";
import { LOGO_B, LOGO_LET, LOGO_O, LOGO_Q, LOGO_VIEW_BOX } from "./logo";

/**
 * The wordmark: the owner's logo (docs/brand/boqlet.svg), sized by the font size like text
 * (`text-display-sm` and so on); "boq" in `--brand`, "let" in the text colour (design.md "Brand").
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox={LOGO_VIEW_BOX}
      role="img"
      aria-label={APP_NAME}
      className={cn("inline-block h-[0.94em] w-auto shrink-0 text-[22px]", className)}
    >
      <g fill="var(--brand)">
        <path d={LOGO_B} />
        <path d={LOGO_O} />
        <path d={LOGO_Q} />
      </g>
      <g fill="currentColor">
        {LOGO_LET.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  );
}

/**
 * The collapsed rail's mark (P64): the logo's "b" and "q" in `--brand`, set close together. Drawn from the same
 * letter shapes as the wordmark; the "q" is moved left by the "o"'s advance.
 */
export function BqMark({ className }: { className?: string }) {
  return (
    <svg viewBox="37 -720 1140 940" role="img" aria-label={APP_NAME} className={cn("inline-block h-[0.94em] w-auto shrink-0 text-[22px]", className)}>
      <g fill="var(--brand)">
        <path d={LOGO_B} />
        <path d={LOGO_Q} transform="translate(-628 0)" />
      </g>
    </svg>
  );
}
