import type { Schemas } from "@ifc-boq/api";

export type ContactTopic = Schemas["ContactTopic"];

/** The topics a contact message can be about, in the form's order (`ContactTopic` in the API contract). */
export const CONTACT_TOPICS: ContactTopic[] = ["demo", "pricing", "pilot", "partnership", "support", "other"];

/** The topic a link preselects (`/{lang}/contact?topic=pricing`), if it names one; a server page reads it from the URL. */
export function contactTopic(value: string | string[] | undefined): ContactTopic | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return CONTACT_TOPICS.find((topic) => topic === first);
}
