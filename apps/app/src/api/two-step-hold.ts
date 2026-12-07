/**
 * Held at two-step sign-in (QA BUG-015): an organisation the person belongs to requires it and their account has
 * none, so the API refuses everything but the account's own endpoints (`403 mfa_required_by_org`). The query client
 * reports the refusal here; the app then shows the account page alone, with the way to turn it on, until it is on.
 *
 * No UI dependencies: the account page subscribes.
 */
let held = false;
const listeners = new Set<() => void>();

export function subscribeTwoStepHold(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const heldForTwoStep = () => held;

function set(next: boolean) {
  if (held === next) return;
  held = next;
  listeners.forEach((l) => l());
}

export const holdForTwoStep = () => set(true);
export const releaseTwoStepHold = () => set(false);

/** Where the held person is sent: the account page's two-step section, with the way back to what they opened. */
export function twoStepHoldUrl(from: string) {
  return `/account?${new URLSearchParams({ returnTo: from })}#two-step`;
}
