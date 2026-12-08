import { describe, it, expect } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  totpToken,
  verifyTotp,
  totpOtpAuthUri,
  totpQrSvg,
  generateRecoveryCodes,
  matchRecoveryCode,
} from "@/lib/totp";

describe("totp — RFC 6238 & recovery codes", () => {
  it("round-trips Base32 encoding/decoding", () => {
    const raw = Buffer.from("12345678901234567890", "utf8");
    const b32 = base32Encode(raw);
    expect(b32).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(b32).toString("utf8")).toBe("12345678901234567890");
  });

  it("matches RFC 6238 SHA-1 test vector (t = 59s -> 287082)", () => {
    // RFC 6238 Appendix B: secret = "12345678901234567890", T = 59s (step 1) -> 6-digit = 287082
    const secret = base32Encode(Buffer.from("12345678901234567890", "utf8"));
    expect(totpToken(secret, 59_000)).toBe("287082");
  });

  it("verifies valid TOTP within +/-1 step window and rejects invalid codes", () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000_000;
    const current = totpToken(secret, now);
    const prev = totpToken(secret, now - 30_000);
    const tooOld = totpToken(secret, now - 90_000);

    expect(verifyTotp(secret, current, 1, now)).toBe(true);
    expect(verifyTotp(secret, prev, 1, now)).toBe(true);
    expect(verifyTotp(secret, tooOld, 1, now)).toBe(false);
    expect(verifyTotp(secret, "abcdef", 1, now)).toBe(false);
  });

  it("generates otpauth URI and offline SVG QR code", async () => {
    const secret = generateTotpSecret();
    const uri = totpOtpAuthUri("approver_kemensos", secret);
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(`secret=${secret}`);
    const svg = await totpQrSvg(uri);
    expect(svg).toContain("<svg");
  });

  it("generates and matches one-time recovery codes", () => {
    const { plain, hashes } = generateRecoveryCodes(4);
    expect(plain).toHaveLength(4);
    expect(hashes).toHaveLength(4);
    expect(matchRecoveryCode(plain[2], hashes)).toBe(2);
    expect(matchRecoveryCode(plain[2].toLowerCase(), hashes)).toBe(2);
    expect(matchRecoveryCode("FFFF-0000", hashes)).toBe(-1);
  });
});
