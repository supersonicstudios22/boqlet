/**
 * The project a notification is about, as "Duplex · " before its time, or "" when it names none (review C-49):
 * the bell and the notifications page show it the same way, for someone in many projects (G-009).
 */
export function projectPrefix(n: { params?: Record<string, unknown> }): string {
  const project = n.params?.project;
  return typeof project === "string" && project.trim() ? `${project} · ` : "";
}
