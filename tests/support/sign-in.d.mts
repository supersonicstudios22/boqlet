// Types for sign-in.mjs (plain Node, so run.mjs can import it too).
export function appOrigin(): string;
export function suitePassword(): string;
export function setupLink(email: string): Promise<string>;
export function resetAuthLimits(): Promise<void>;
export function createAccount(name: string, email: string): Promise<string>;
