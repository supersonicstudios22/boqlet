/**
 * What is wrong with an email address typed in a form, in the app's words rather than the browser's
 * bubble (review E-35, N-61): missing, or not shaped like `name@domain`. The server decides the rest.
 */
export type EmailProblem = "emailMissing" | "emailInvalid";

const SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*$/;

export function emailProblem(value: string): EmailProblem | null {
  const email = value.trim();
  if (!email) return "emailMissing";
  return SHAPE.test(email) ? null : "emailInvalid";
}
