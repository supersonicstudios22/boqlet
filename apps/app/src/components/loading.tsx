import { Skeleton } from "@/components/ui/skeleton";
import { LoadingMark } from "@/components/shell/logo";
import { cn } from "@/lib/utils";

/**
 * A screen's or a panel's loading state (screens.md; TF-017): a few grey lines in the shape of what comes, led by the
 * logo's loading mark turning (P69), so a wait shows the brand's loader and not only grey bars.
 */
export function LoadingLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-busy="true" data-testid="loading">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="flex items-center gap-2">
          {i === 0 ? <LoadingMark decorative className="size-4" /> : <span aria-hidden className="size-4 shrink-0" />}
          <Skeleton className={cn("h-4", i === lines - 1 ? "w-2/3" : "flex-1")} />
        </div>
      ))}
    </div>
  );
}
