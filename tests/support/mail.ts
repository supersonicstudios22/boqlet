import { ROOT_URL } from "./env";
import { isLocal, settleMail } from "./local-stack.mjs";

/**
 * Emails the backend sent (invitations carry their token only by email): the MailHog the Java
 * suite test runs (its real SMTP sender delivers there).
 */
export interface SentMail {
  to: string;
  subject: string;
  kind: string;
  links: string[];
}

export async function mailsTo(email: string): Promise<SentMail[]> {
  return mailHog(email);
}

export interface MailHogMessage {
  Content: { Headers: Record<string, string[] | undefined>; Body: string };
  MIME?: { Parts?: { Headers: Record<string, string[] | undefined>; Body: string }[] } | null;
}

/**
 * Java sends real SMTP. The Java suite test runs MailHog and passes its HTTP API as
 * `BOQLET_SUITE_MAILHOG` (the local stack's is http://localhost:8025). MailHog lists the newest message first.
 */
async function mailHog(email: string): Promise<SentMail[]> {
  const base = process.env.BOQLET_SUITE_MAILHOG;
  if (!base) throw new Error("BOQLET_SUITE_MAILHOG is not set (the MailHog API the Java suite test runs)");
  const read = async () => {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/v2/search?kind=to&query=${encodeURIComponent(email)}&limit=250`);
    if (!res.ok) throw new Error(`MailHog answered ${res.status}`);
    const { items } = (await res.json()) as { items: MailHogMessage[] };
    return items.map(sentMail);
  };
  // Java's sender polls its outbox: wait until everything due is sent (the suite test's /_test/mail/settle;
  // on the local stack the same query on its database).
  if (isLocal()) {
    await settleMail();
  } else {
    const settled = await fetch(`${ROOT_URL}/_test/mail/settle`, { method: "POST" });
    if (!settled.ok) throw new Error(`/_test/mail/settle answered ${settled.status}`);
  }
  return read();
}

/** A MailHog message as the suites read it: its recipient, subject, kind and links. */
export function sentMail(m: MailHogMessage): SentMail {
  // Decoded only where the part says it is quoted-printable (QA BUG-111): a plain 7bit body keeps "=3F…" as written,
  // so a link's `?token=` whose token starts with two of 0-9A-F (1 in 16) is not turned into another character.
  const parts = [m.Content, ...(m.MIME?.Parts ?? [])];
  const body = parts.map((p) => (quotedPrintable(p.Headers) ? decodeQuotedPrintable(p.Body) : p.Body)).join("\n");
  const header = (name: string) => m.Content.Headers[name]?.[0] ?? "";
  return {
    to: header("To"),
    subject: decodeHeader(header("Subject")),
    kind: header("X-Boqlet-Kind"),
    links: [...new Set(body.match(/https?:\/\/[^\s"'<>)]+/g) ?? [])],
  };
}

const quotedPrintable = (headers: Record<string, string[] | undefined>) =>
  Object.entries(headers).some(([name, values]) => name.toLowerCase() === "content-transfer-encoding" && values?.some((v) => /quoted-printable/i.test(v)));

const decodeQuotedPrintable = (text: string) =>
  text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** RFC 2047 encoded words (`=?UTF-8?Q?…?=` / `=?UTF-8?B?…?=`), as JavaMail writes non-ASCII subjects. */
function decodeHeader(value: string) {
  return value.replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, _charset: string, mode: string, text: string) =>
    mode.toUpperCase() === "B"
      ? Buffer.from(text, "base64").toString("utf8")
      : Buffer.from(decodeQuotedPrintable(text.replace(/_/g, " ")), "latin1").toString("utf8"));
}

/** The token of the newest invitation sent to `email` (from its `/invite/<token>` link). */
export async function invitationToken(email: string): Promise<string> {
  const link = (await mailsTo(email)).flatMap((m) => m.links).find((l) => l.includes("/invite/"));
  if (!link) throw new Error(`no invitation mail to ${email}`);
  return link.split("/invite/")[1]!;
}
