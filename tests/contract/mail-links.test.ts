import { describe, expect, it } from "vitest";
import { sentMail } from "../support/mail";

// QA BUG-111: the suites read every mail body as quoted-printable, so in a plain (7bit) mail a link's
// `?token=3F…` became `?token?…`, and a vendor invitation "never arrived" (1 in 16 tokens, the nightly's pricing suite).
const token = "3FabcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNO";
const link = `http://localhost:3000/sign-up?token=${token}&returnTo=%2Fvendor%2Finvite%2F${token}`;

describe("the suites read a sent mail's links as written", () => {
  it("a plain body is not decoded: a token after `=` keeps its first characters", () => {
    const mail = sentMail({
      Content: { Headers: { To: ["v@example.com"], "Content-Transfer-Encoding": ["7bit"] }, Body: `Accept: ${link}\r\n` },
    });
    expect(mail.links).toEqual([link]);
  });

  it("a quoted-printable body is decoded: soft line breaks and =3D", () => {
    const encoded = `Accept: ${link.replace(/=/g, "=3D").replace("returnTo", "return=\r\nTo")}\r\n`;
    const mail = sentMail({
      Content: { Headers: { To: ["v@example.com"], "Content-Transfer-Encoding": ["quoted-printable"] }, Body: encoded },
    });
    expect(mail.links).toEqual([link]);
  });
});
