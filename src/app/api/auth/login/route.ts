import { NextResponse } from "next/server";
import { login, setSessionCookie } from "@/lib/auth";
import { extractClientIp } from "@/lib/http";
import { ROLE_HOME } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  // Validasi Origin jika dikirim oleh browser untuk mencegah CSRF lintas situs.
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return NextResponse.json({ error: "Origin tidak diizinkan." }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "Origin tidak valid." }, { status: 403 });
    }
  }

  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const r = await login(
    String(body.username ?? ""),
    String(body.password ?? ""),
    extractClientIp(req.headers),
    req.headers.get("user-agent") ?? "",
  );

  if (!r.ok) {
    return NextResponse.json({ error: r.error }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  await setSessionCookie(r.token, r.mfaRequired);
  return NextResponse.json(
    { ok: true, role: r.role, mfaRequired: r.mfaRequired, redirect: r.mfaRequired ? "/login/mfa" : (ROLE_HOME[r.role] ?? "/") },
    { headers: { "Cache-Control": "no-store" } },
  );
}
