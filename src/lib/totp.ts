import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { hashPassword, verifyPassword } from "./crypto";

// RFC 4648 Base32 (tanpa padding) untuk rahasia TOTP.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20)); // 160-bit sesuai RFC 4226
}

/** Hitung kode TOTP 6 digit (RFC 6238, SHA-1, periode 30 detik). */
export function totpToken(secret: string, timeMs = Date.now(), periodSec = 30): string {
  const counter = Math.floor(timeMs / 1000 / periodSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const key = base32Decode(secret);
  const hmac = createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotp(secret: string, input: string, window = 1, timeMs = Date.now()): boolean {
  const clean = input.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const target = Buffer.from(clean, "utf8");
  for (let delta = -window; delta <= window; delta++) {
    const candidate = Buffer.from(totpToken(secret, timeMs + delta * 30_000), "utf8");
    if (candidate.length === target.length && timingSafeEqual(candidate, target)) return true;
  }
  return false;
}

export function totpOtpAuthUri(username: string, secret: string, issuer = "Jejak Bansos"): string {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

/** Menghasilkan SVG QR Code secara lokal di server (rahasia tidak pernah dikirim ke pihak ketiga). */
export async function totpQrSvg(uri: string): Promise<string> {
  return QRCode.toString(uri, { type: "svg", width: 200, margin: 1 });
}

export function generateRecoveryCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(4).toString("hex").toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plain.push(formatted);
    hashes.push(hashPassword(formatted));
  }
  return { plain, hashes };
}

/** Cek kode pemulihan sekali pakai; kembalikan indeks cocok (-1 jika tidak cocok). */
export function matchRecoveryCode(input: string, hashes: string[]): number {
  const norm = input.trim().toUpperCase();
  if (!/^[A-F0-9]{4}-[A-F0-9]{4}$/.test(norm)) return -1;
  for (let i = 0; i < hashes.length; i++) {
    if (verifyPassword(norm, hashes[i])) return i;
  }
  return -1;
}
