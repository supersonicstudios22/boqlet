/**
 * `?version=` of a BoQ's URL (F09 §3) names one of the BoQ's versions. An id that is none of them (an old or
 * mistyped link) is not found: showing the working version in its place would pass its numbers off as the
 * saved version's (QA BUG-102). Unknown only once the versions are loaded.
 */
export function isUnknownVersion(versionId: string | null, revisions: readonly { id: string }[] | undefined): boolean {
  return !!versionId && !!revisions && !revisions.some((r) => r.id === versionId);
}
