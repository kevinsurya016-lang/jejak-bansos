import { describe, it, expect, beforeAll } from "vitest";
import { randomBytes } from "node:crypto";
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  nikEncrypt,
  nikDecrypt,
  nikHmac,
  maskNik,
  validNik,
  secretEncrypt,
  secretDecrypt,
  newToken,
  sha256,
} from "@/lib/crypto";

beforeAll(() => {
  process.env.NIK_ENC_KEY = randomBytes(32).toString("base64");
  process.env.NIK_HMAC_KEY = randomBytes(32).toString("base64");
  process.env.MFA_ENC_KEY = randomBytes(32).toString("base64");
});

describe("crypto — NIK & AES-256-GCM", () => {
  it("validates 16-digit NIK format strictly", () => {
    expect(validNik("3573011503990001")).toBe(true);
    expect(validNik("357301150399000")).toBe(false);
    expect(validNik("357301150399000a")).toBe(false);
    expect(validNik("")).toBe(false);
  });

  it("encrypts and decrypts NIK with random IV and detects tampering", () => {
    const nik = "3573011503990001";
    const c1 = nikEncrypt(nik);
    const c2 = nikEncrypt(nik);
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain(nik);
    expect(nikDecrypt(c1)).toBe(nik);
    expect(nikDecrypt(c2)).toBe(nik);

    // Tamper ciphertext auth tag / payload
    const parts = c1.split(".");
    const badCt = Buffer.from(parts[2], "base64");
    badCt[0] ^= 0xff;
    const tampered = [parts[0], parts[1], badCt.toString("base64")].join(".");
    expect(() => nikDecrypt(tampered)).toThrow();
  });

  it("computes deterministic HMAC blind index and masks NIK", () => {
    const nik = "3573011503990001";
    expect(nikHmac(nik)).toBe(nikHmac(nik));
    expect(nikHmac(nik)).not.toBe(nikHmac("3573011503990002"));
    expect(maskNik(nik)).toBe("3573********0001");
  });

  it("encrypts/decrypts MFA secrets separately", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const enc = secretEncrypt(secret);
    expect(enc).not.toContain(secret);
    expect(secretDecrypt(enc)).toBe(secret);
  });
});

describe("crypto — password & tokens", () => {
  it("hashes and verifies password safely and rejects malformed hashes", () => {
    const h = hashPassword("Str0ng@Pass2026");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("Str0ng@Pass2026", h)).toBe(true);
    expect(verifyPassword("Wrong@Pass2026", h)).toBe(false);
    expect(verifyPassword("x", "DISABLED")).toBe(false);
    expect(verifyPassword("x", "scrypt$bad$8$1$a$b")).toBe(false);
    expect(verifyPassword("x", "")).toBe(false);
  });

  it("enforces OWASP password strength rules", () => {
    expect(validatePasswordStrength("short1!A")).not.toBeNull();
    expect(validatePasswordStrength("lowercase123!")).not.toBeNull();
    expect(validatePasswordStrength("UPPERCASE123!")).not.toBeNull();
    expect(validatePasswordStrength("NoDigitsHere!")).not.toBeNull();
    expect(validatePasswordStrength("NoSymbol12345")).not.toBeNull();
    expect(validatePasswordStrength("Aman@Bansos2026")).toBeNull();
  });

  it("generates high-entropy session tokens", () => {
    const t1 = newToken();
    const t2 = newToken();
    expect(t1.token).not.toBe(t2.token);
    expect(t1.hash).toBe(sha256(t1.token));
    expect(t1.hash).toHaveLength(64);
  });
});
