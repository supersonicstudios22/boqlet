/**
 * A name made safe for a downloaded file: letters and digits of every script stay (with their combining
 * marks), as do `_`, `.` and `-`; each run of anything else becomes one `-`. JavaScript's `\w` is ASCII only:
 * with it a project named in Cyrillic, or with č or ß, lost those letters from its file names (QA BUG-061).
 * The server's exports keep the same characters (`BoqExports.safe`).
 */
export function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, "-");
}
