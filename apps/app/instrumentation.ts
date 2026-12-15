import type { Instrumentation } from "next";

/**
 * Server errors to error tracking when `BOQLET_SENTRY_DSN_APP` is set (src/lib/error-tracking.ts, pilot.md
 * "Observability"); without it nothing is loaded or sent. Server only: nothing here reaches the browser.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!process.env.BOQLET_SENTRY_DSN_APP?.trim()) return;
  const { reportServerError } = await import("./src/lib/error-tracking");
  await reportServerError(error, { path: request.path, method: request.method }, context);
};
