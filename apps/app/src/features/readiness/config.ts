/**
 * The readiness check's server-side settings, read at run time (not baked at build), as the API reads them: the page
 * that mounts the check renders it only when it is on and passes the limit to the component.
 */

/** Whether the check is switched on (`BOQLET_READINESS_CHECK=true`), read on the server at run time like the API. */
export function readinessCheckEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.BOQLET_READINESS_CHECK?.trim().toLowerCase() === "true";
}

/** The largest file the check takes (`BOQLET_READINESS_MAX_MB`, 50 by default, at most 100 as the API), for the page to pass to the component. */
export function readinessMaxMb(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.BOQLET_READINESS_MAX_MB);
  return Number.isInteger(value) && value > 0 && value <= 100 ? value : 50;
}
