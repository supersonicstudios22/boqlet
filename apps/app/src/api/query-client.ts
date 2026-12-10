import { MutationCache, QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { isApiError } from "./errors";
import { globalErrorHandlers } from "./global-errors";
import { reportNotFound } from "./not-found";

/** Errors a screen shows itself (inline, with retry) versus the ones handled once, globally. */
export function isHandledGlobally(error: unknown): boolean {
  return isApiError(error) && (error.status === 401 || error.status === 402 || error.status === 409);
}

/**
 * 409s about a state someone else may have changed meanwhile (a version saved, a BoQ confirmed or
 * archived, a review started, a draft saved elsewhere): "changed in the meantime" and a refetch. Every
 * other 409 is a refusal with its own reason (last_owner, label_taken, …), shown as that (TF-117).
 */
const STATE_CONFLICTS = new Set(["revision_locked", "revision_in_review", "invalid_transition", "boq_confirmed", "boq_archived", "project_archived", "model_archived", "preset_archived", "draft_conflict"]);
const isStateConflict = (error: { code: string }) => STATE_CONFLICTS.has(error.code);

/** The org requires two-step sign-in and the account has none: every call is refused until it is on (QA BUG-015). */
const isTwoStepHold = (error: { status: number; code: string }) => error.status === 403 && error.code === "mfa_required_by_org";

/**
 * The default `throwOnError`: nothing is thrown to an error boundary. It also marks the queries whose 404 is
 * the page's; a query that reads only a part of a page says `throwOnError: false` and keeps its 404 to itself.
 */
const neverThrow = () => false;
/** A query shown on the page now that hasn't opted out. */
const ownsThePage = (query: Query<unknown, unknown, unknown>) => query.observers.some((o) => o.options.throwOnError === neverThrow);

export function makeQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError(error, query: Query<unknown, unknown, unknown>) {
        if (!isApiError(error)) return;
        const h = globalErrorHandlers();
        if (error.status === 401) h.unauthorized(error);
        else if (isTwoStepHold(error)) h.twoStepRequired(error);
        else if (error.status === 402) h.limitReached(error);
        else if (error.status === 409 && isStateConflict(error)) {
          h.conflict(error);
          void client.invalidateQueries({ queryKey: query.queryKey });
        } else if ((error.status === 404 || (error.status === 400 && error.code === "invalid_parameter")) && ownsThePage(query)) {
          // The page's resource isn't there (or an id in the URL isn't one): the route's NotFoundGate shows the
          // not-found page. Not thrown to an error boundary, which would log it as an error (QA BUG-054, BUG-102).
          reportNotFound(error.status === 404 ? "missing" : "invalid");
        }
      },
    }),
    mutationCache: new MutationCache({
      onError(error, _variables, _context, mutation) {
        if (!isApiError(error)) return;
        const h = globalErrorHandlers();
        if (error.status === 401) h.unauthorized(error);
        else if (isTwoStepHold(error)) h.twoStepRequired(error);
        else if (error.status === 402) h.limitReached(error);
        else if (error.status === 409 && isStateConflict(error)) {
          // A mutation that explains its own conflicts inline (meta.ownConflicts) gets no toast.
          if (!mutation.meta?.ownConflicts) h.conflict(error);
          void client.invalidateQueries();
        } else if (!mutation.options.onError) h.failed(error);
      },
    }),
    defaultOptions: {
      queries: {
        // Mutable lists: 30 s plus SSE invalidation; immutable data sets staleTime: Infinity per query.
        staleTime: 30_000,
        retry: (count, error) => !(isApiError(error) && error.status >= 400 && error.status < 500) && count < 2,
        // A 404 is reported to the route's NotFoundGate (`onError` above), not thrown to an error boundary.
        throwOnError: neverThrow,
      },
    },
  });
  return client;
}
