import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { md5Hex } from "./md5";

const text = (s: string) => new TextEncoder().encode(s);

describe("md5Hex (review E-27: a held part's ETag against the chosen file)", () => {
  it("matches RFC 1321's test suite", () => {
    expect(md5Hex(text(""))).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(md5Hex(text("a"))).toBe("0cc175b9c0f1b6a831c399e269772661");
    expect(md5Hex(text("abc"))).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(md5Hex(text("message digest"))).toBe("f96b697d7cb7938d525a2f31aaf161d0");
    expect(md5Hex(text("12345678901234567890123456789012345678901234567890123456789012345678901234567890"))).toBe("57edf4a22be3c955ac49da2e2107b67a");
  });
  it("agrees with Node's MD5 at the block edges and on a larger buffer", () => {
    for (const n of [55, 56, 63, 64, 65, 119, 120, 128, 1_000_003]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 0xff);
      expect(md5Hex(bytes), `${n} bytes`).toBe(createHash("md5").update(bytes).digest("hex"));
    }
  });
});
