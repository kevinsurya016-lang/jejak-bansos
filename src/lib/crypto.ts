import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// Kunci diambil dari environment (adapter KMS: ganti isi fungsi key*() dengan
// pemanggilan Vault/KMS saat produksi). DB TIDAK PERNAH melihat kunci ini.
function key(name: string, fallback?: string): Buffer {
  const v = process.env[name] ?? (fallback ? process.env[fallback] : undefined);
  if (!v) throw new Error(`${name} belum di-set`);
  const b = Buffer.from(v, "base64");
  if (b.length !== 32) throw new Error(`${name} harus 32 byte (base64)`);
  return b;
}

export function validNik(nik: string): boolean {
  return /^\d{16}$/.test(nik);
}

export function nikHmac(nik: string): string {
  return createHmac("sha256", key("NIK_HMAC_KEY")).update(nik).digest("hex");
}

function aesGcmEncrypt(plain: string, k: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(".");
}

function aesGcmDecrypt(blob: string, k: Buffer): string {
  const parts = blob.split(".");
  if (parts.length !== 3) throw new Error("Ciphertext tidak valid");
  const [iv, tag, ct] = parts.map((s) => Buffer.from(s, "base64"));
  const d = createDecipheriv("aes-256-gcm", k, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}

export function nikEncrypt(nik: string): string {
  return aesGcmEncrypt(nik, key("NIK_ENC_KEY"));
}

export function nikDecrypt(blob: string): string {
  return aesGcmDecrypt(blob, key("NIK_ENC_KEY"));
}

export function secretEncrypt(plain: string): string {
  return aesGcmEncrypt(plain, key("MFA_ENC_KEY", "NIK_ENC_KEY"));
}

export function secretDecrypt(blob: string): string {
  return aesGcmDecrypt(blob, key("MFA_ENC_KEY", "NIK_ENC_KEY"));
}

export function maskNik(nik: string): string {
  return nik.slice(0, 4) + "********" + nik.slice(-4);
}

// ---- Password (scrypt, parameter OWASP) ----
const N = 16384, R = 8, P = 1, LEN = 64;

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 10) return "Password minimal 10 karakter.";
  if (!/[a-z]/.test(pw)) return "Password harus mengandung huruf kecil.";
  if (!/[A-Z]/.test(pw)) return "Password harus mengandung huruf besar.";
  if (!/\d/.test(pw)) return "Password harus mengandung angka.";
  if (!/[^A-Za-z0-9]/.test(pw)) return "Password harus mengandung simbol (mis. @, #, !).";
  return null;
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, LEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${h.toString("base64")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  if (!stored || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 6) return false;
  const [alg, nStr, rStr, pStr, salt, hash] = parts;
  if (alg !== "scrypt" || !salt || !hash) return false;
  const n = Number(nStr), r = Number(rStr), p = Number(pStr);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || n < 1024 || r < 1 || p < 1) return false;
  try {
    const expect = Buffer.from(hash, "base64");
    const saltBuf = Buffer.from(salt, "base64");
    if (expect.length === 0 || saltBuf.length === 0) return false;
    const got = scryptSync(pw, saltBuf, expect.length, { N: n, r, p });
    return got.length === expect.length && timingSafeEqual(got, expect);
  } catch {
    return false;
  }
}

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256(token) };
}

export function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
