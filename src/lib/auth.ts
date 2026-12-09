import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { q, withUser } from "./db";
import { hashPassword, newToken, sha256, validatePasswordStrength, verifyPassword } from "./crypto";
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
  await q("SELECT api_auth_success($1, $2, $3, 'FULL'::session_purpose, $4, $5)", [u.id, hash, SESSION_HOURS, ip, userAgent]);
  return { ok: true, token, role: u.role, mfaRequired: false };
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isCookieSecure(),
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const r = await q<{
    id: string; username: string; nama: string; role: string;
    kecamatan_id: number | null; must_change_password: boolean;
  }>(
    `SELECT u.id, u.username, u.nama, u.role, u.kecamatan_id, u.must_change_password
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
        mustChangePassword: u.must_change_password,
      }
    : null;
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
