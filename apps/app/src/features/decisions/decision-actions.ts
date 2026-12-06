import type { Decision } from "@/api/hooks/decisions";

/**
 * Whether a person who may promote (owner, admin, library editor) puts a name answer into a company dictionary
 * directly. Not while the org asks for a second person on library changes (`libraryApproval`, F10): the API refuses
 * the promotion (409 `library_approval_required`), and the answer is proposed instead (QA BUG-023).
 */
export function promotesDirectly(canPromote: boolean, org: { settings?: { libraryApproval?: boolean } | null }): boolean {
  return canPromote && org.settings?.libraryApproval !== true;
}

/**
 * What a decision's row offers for the firm (F05 §6, review D-24): a library editor promotes a name answer directly;
 * anyone who answers here, or may promote, proposes any other answer; and with library approval on a name answer too.
 * No second proposal while one is open.
 */
export function firmActions(
  decision: Pick<Decision, "kind" | "answer" | "proposal">,
  who: { canAnswer: boolean; canPromote: boolean; libraryApproval: boolean },
): { promote: boolean; propose: boolean } {
  const promote = promotesDirectly(who.canPromote, { settings: { libraryApproval: who.libraryApproval } }) && decision.kind === "unknown_name" && typeof decision.answer === "string";
  return { promote, propose: (who.canAnswer || who.canPromote) && !promote && decision.proposal?.status !== "open" };
}
