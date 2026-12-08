import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { q, withUser } from "./db";
import { hashPassword, newToken, secretDecrypt, secretEncrypt, sha256, validatePasswordStrength, verifyPassword } from "./crypto";
import { generateRecoveryCodes, generateTotpSecret, matchRecoveryCode, totpOtpAuthUri, totpQrSvg, verifyTotp } from "./totp";
import { ROLE_HOME } from "./format";

export const COOKIE = "jb_session";
const SESSION_HOURS = 8;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = hashPassword("dummy-untuk-menyamakan-waktu");

export type Session = {
  userId: string;
  username: string;
  nama: string;
  role: string;
  kecamatanId: number | null;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
};

type AuthLookupRow = {
  id: string;
  username: string;
  nama: string;
  role: string;
  kecamatan_id: number | null;
  password_hash: string;
  aktif: boolean;
  failed_attempts: number;
  locked_until: Date | null;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  mfa_recovery_hashes: string[] | null;
  must_change_password: boolean;
};

function isCookieSecure(): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return process.env.NODE_ENV === "production";
}

export async function login(
  username: string,
  password: string,
  ip: string,
  userAgent = "",
): Promise<{ ok: true; token: string; role: string; mfaRequired: boolean } | { ok: false; error: string }> {
  const normUser = username.trim().toLowerCase();
  const [rlIp, rlUser] = await Promise.all([
    q<{ ok: boolean }>("SELECT api_rate_limit($1, 15, 300) AS ok", ["login-ip:" + ip]),
    q<{ ok: boolean }>("SELECT api_rate_limit($1, 10, 300) AS ok", ["login-user:" + (normUser || "empty")]),
  ]);
  if (!rlIp.rows[0].ok || !rlUser.rows[0].ok) {
    return { ok: false, error: "Terlalu banyak percobaan login. Coba lagi beberapa menit lagi." };
  }

  const u = (await q<AuthLookupRow>("SELECT * FROM api_auth_lookup($1)", [normUser])).rows[0];
  const generic = { ok: false as const, error: "Username atau password salah." };
  if (!u) {
    verifyPassword(password, DUMMY_HASH);
    await q("SELECT api_auth_fail(NULL, $1, $2, $3, $4)", [normUser, MAX_FAILED, LOCK_MINUTES, ip]);
    return generic;
  }
  if (u.locked_until && u.locked_until > new Date()) {
    verifyPassword(password, DUMMY_HASH);
    return { ok: false, error: "Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi nanti." };
  }
  if (!u.aktif || !verifyPassword(password, u.password_hash)) {
    await q("SELECT api_auth_fail($1, $2, $3, $4, $5)", [u.id, normUser, MAX_FAILED, LOCK_MINUTES, ip]);
    return generic;
  }

  const { token, hash } = newToken();
  const purpose = u.mfa_enabled ? "MFA_PENDING" : "FULL";
  await q("SELECT api_auth_success($1, $2, $3, $4::session_purpose, $5, $6)", [u.id, hash, SESSION_HOURS, purpose, ip, userAgent]);
  return { ok: true, token, role: u.role, mfaRequired: u.mfa_enabled };
}

export async function setSessionCookie(token: string, shortLived = false) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    maxAge: shortLived ? 600 : SESSION_HOURS * 3600,
  });
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const r = await q<{
    id: string; username: string; nama: string; role: string;
    kecamatan_id: number | null; mfa_enabled: boolean; must_change_password: boolean;
  }>(
    `SELECT u.id, u.username, u.nama, u.role, u.kecamatan_id, u.mfa_enabled, u.must_change_password
       FROM app_session s JOIN app_user u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.purpose = 'FULL' AND s.expires_at > now() AND u.aktif`,
    [sha256(token)],
  );
  const u = r.rows[0];
  return u
    ? {
        userId: u.id,
        username: u.username,
        nama: u.nama,
        role: u.role,
        kecamatanId: u.kecamatan_id,
        mfaEnabled: u.mfa_enabled,
        mustChangePassword: u.must_change_password,
      }
    : null;
}

export async function getPendingMfaSession(): Promise<{ userId: string; username: string; nama: string; role: string; tokenHash: string } | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const tokenHash = sha256(token);
  const r = await q<{ id: string; username: string; nama: string; role: string }>(
    `SELECT u.id, u.username, u.nama, u.role
       FROM app_session s JOIN app_user u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.purpose = 'MFA_PENDING' AND s.expires_at > now() AND u.aktif`,
    [tokenHash],
  );
  const u = r.rows[0];
  return u ? { userId: u.id, username: u.username, nama: u.nama, role: u.role, tokenHash } : null;
}

export async function completeMfaLogin(code: string, ip: string): Promise<{ ok: true; role: string } | { ok: false; error: string }> {
  const pending = await getPendingMfaSession();
  if (!pending) return { ok: false, error: "Sesi verifikasi MFA telah kedaluwarsa. Silakan login ulang." };

  const rl = await q<{ ok: boolean }>("SELECT api_rate_limit($1, 8, 300) AS ok", ["mfa:" + pending.userId]);
  if (!rl.rows[0].ok) return { ok: false, error: "Terlalu banyak percobaan MFA. Coba beberapa menit lagi." };

  const u = (await q<AuthLookupRow>("SELECT * FROM api_auth_lookup_by_id($1)", [pending.userId])).rows[0];
  if (!u || !u.mfa_enabled || !u.mfa_secret_enc) return { ok: false, error: "MFA tidak aktif pada akun ini." };

  const secret = secretDecrypt(u.mfa_secret_enc);
  let valid = verifyTotp(secret, code);
  if (!valid && u.mfa_recovery_hashes?.length) {
    const idx = matchRecoveryCode(code, u.mfa_recovery_hashes);
    if (idx >= 0) {
      const remaining = u.mfa_recovery_hashes.filter((_, i) => i !== idx);
      await q("SELECT api_auth_consume_recovery($1, $2)", [u.id, remaining]);
      valid = true;
    }
  }

  if (!valid) {
    await q("SELECT api_auth_mfa_fail($1, $2)", [u.id, ip]);
    return { ok: false, error: "Kode autentikator atau kode pemulihan tidak valid." };
  }

  // Rotasi token sesi untuk mencegah session fixation.
  const { token, hash } = newToken();
  const upgraded = await q<{ uid: string | null }>("SELECT api_auth_upgrade_session($1, $2, $3) AS uid", [pending.tokenHash, hash, SESSION_HOURS]);
  if (!upgraded.rows[0].uid) return { ok: false, error: "Sesi MFA sudah tidak berlaku. Silakan login ulang." };
  await setSessionCookie(token, false);
  return { ok: true, role: u.role };
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await q("SELECT api_auth_logout($1)", [sha256(token)]);
  jar.delete(COOKIE);
}

/** Otorisasi di tiap halaman/aksi (defense-in-depth; tidak hanya mengandalkan proxy). */
export async function requireRole(...roles: string[]): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (roles.length && !roles.includes(s.role)) redirect(ROLE_HOME[s.role] ?? "/login");
  return s;
}

export async function listMySessions(userId: string) {
  const token = (await cookies()).get(COOKIE)?.value;
  const currentHash = token ? sha256(token) : "";
  const r = await q<{ id: string; ip: string | null; user_agent: string | null; created_at: Date; expires_at: Date; is_current: boolean }>(
    `SELECT id, ip, user_agent, created_at, expires_at, (token_hash = $2) AS is_current
       FROM app_session
      WHERE user_id = $1 AND purpose = 'FULL' AND expires_at > now()
      ORDER BY created_at DESC`,
    [userId, currentHash],
  );
  return r.rows;
}

export async function revokeOtherSessions(userId: string): Promise<number> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) throw new Error("AUDIT_CONTEXT_MISSING: sesi tidak ditemukan");
  return withUser(userId, async (c) => {
    const r = await c.query<{ n: number }>("SELECT api_auth_revoke_other_sessions($1) AS n", [sha256(token)]);
    return r.rows[0].n;
  });
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
  const strengthErr = validatePasswordStrength(newPassword);
  if (strengthErr) throw new Error(strengthErr);
  const u = (await q<AuthLookupRow>("SELECT * FROM api_auth_lookup_by_id($1)", [userId])).rows[0];
  if (!u || !verifyPassword(currentPassword, u.password_hash)) {
    throw new Error("Password saat ini tidak sesuai.");
  }
  if (currentPassword === newPassword) {
    throw new Error("Password baru tidak boleh sama dengan password lama.");
  }
  const token = (await cookies()).get(COOKIE)?.value;
  const keepHash = token ? sha256(token) : "";
  await withUser(userId, async (c) => {
    await c.query("SELECT api_auth_change_password($1, $2)", [hashPassword(newPassword), keepHash]);
  });
}

export async function beginMfaSetup(username: string): Promise<{ secret: string; uri: string; qrSvg: string }> {
  const secret = generateTotpSecret();
  const uri = totpOtpAuthUri(username, secret);
  const qrSvg = await totpQrSvg(uri);
  return { secret, uri, qrSvg };
}

export async function confirmMfaEnrollment(userId: string, secret: string, code: string): Promise<string[]> {
  if (!/^[A-Z2-7]{16,64}$/.test(secret)) throw new Error("Rahasia MFA tidak valid.");
  if (!verifyTotp(secret, code)) throw new Error("Kode 6 digit dari aplikasi autentikator tidak cocok. Pastikan jam perangkat akurat.");
  const { plain, hashes } = generateRecoveryCodes(8);
  await withUser(userId, async (c) => {
    await c.query("SELECT api_auth_set_mfa(true, $1, $2)", [secretEncrypt(secret), hashes]);
  });
  return plain;
}

export async function disableMfa(userId: string, currentPassword: string, code: string): Promise<void> {
  const u = (await q<AuthLookupRow>("SELECT * FROM api_auth_lookup_by_id($1)", [userId])).rows[0];
  if (!u || !verifyPassword(currentPassword, u.password_hash)) {
    throw new Error("Password saat ini tidak sesuai.");
  }
  if (!u.mfa_enabled || !u.mfa_secret_enc) throw new Error("MFA memang belum aktif.");
  const secret = secretDecrypt(u.mfa_secret_enc);
  if (!verifyTotp(secret, code)) throw new Error("Kode autentikator tidak valid.");
  await withUser(userId, async (c) => {
    await c.query("SELECT api_auth_set_mfa(false, NULL, NULL)");
  });
}
