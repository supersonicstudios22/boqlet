"use server";

import { content } from "./content";

/**
 * The site's English text of the terms or the privacy notice (`content/legal/en/`), placeholders filled, as Markdown:
 * what the admin console's "Insert the default text" puts in the editor (review D-10), so the version the platform
 * admin publishes, and people accept, is the text the site shows. Public text, so anyone may ask for it.
 */
export async function defaultLegalText(kind: string): Promise<string | null> {
  if (kind !== "terms" && kind !== "privacy") return null;
  const text = content.legal("en", kind);
  return text ? `# ${text.title}\n\n${text.body.trim()}\n` : null;
}
