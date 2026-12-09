// Uji E2E HTTP nyata terhadap production build (`next start`) + PostgreSQL 18.
// Pemakaian: npm run test:e2e   (setelah db:setup, db:seed, dan npm run build)
import { spawn, type ChildProcess } from "node:child_process";
import { Client } from "pg";
import { loadEnv } from "./_env";

loadEnv();

const PORT = Number(process.env.E2E_PORT ?? 3099);
const BASE = `http://127.0.0.1:${PORT}`;
const DEMO_PW = process.env.DEMO_PASSWORD ?? "Demo@Bansos2026";

type Check = { name: string; ok: boolean; detail: string };
const checks: Check[] = [];
function assertCheck(name: string, cond: boolean, detail: string) {
  checks.push({ name, ok: cond, detail });
}

async function waitForHealth(timeoutMs = 25_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* server masih booting */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Server Next.js tidak siap dalam batas waktu");
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const m = raw.match(/jb_session=([^;]+)/);
  return m ? `jb_session=${m[1]}` : "";
}

async function loginAs(username: string, password = DEMO_PW): Promise<{ res: Response; cookie: string; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const raw = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    body = { raw: raw.slice(0, 300), status: res.status };
  }
  return { res, cookie: cookieFrom(res), body };
}

async function main() {
  const isWin = process.platform === "win32";
  const server: ChildProcess = spawn(
    isWin ? "cmd.exe" : "npx",
    isWin ? ["/c", "npx", "next", "start", "-p", String(PORT), "-H", "127.0.0.1"] : ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: "production", COOKIE_SECURE: "false" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stderrBuf = "";
  server.stderr?.on("data", (d) => { stderrBuf += String(d); });

  try {
    await waitForHealth();

    // 1. Public pages & SEO routes (+ pastikan halaman usang sudah dihapus -> 404)
    for (const p of ["/", "/transparansi", "/lacak", "/login", "/warga", "/pejabat", "/admin-login", "/privasi", "/syarat", "/robots.txt", "/sitemap.xml"]) {
      const r = await fetch(`${BASE}${p}`);
      assertCheck(`Public GET ${p} -> 200`, r.status === 200, `status=${r.status}`);
    }
    const gKeamanan = await fetch(`${BASE}/keamanan`, { redirect: "manual" });
    assertCheck("Obsolete GET /keamanan -> 404", gKeamanan.status === 404, `status=${gKeamanan.status}`);
    const gAnomaliUnauth = await fetch(`${BASE}/komdigi/anomali`, { redirect: "manual" });
    assertCheck("Unauth /komdigi/anomali redirects to /pejabat", gAnomaliUnauth.status === 307, `status=${gAnomaliUnauth.status}`);

    // 2. Security headers on production response
    const homeRes = await fetch(`${BASE}/`);
    assertCheck("Header X-Frame-Options: DENY", homeRes.headers.get("x-frame-options") === "DENY", String(homeRes.headers.get("x-frame-options")));
    assertCheck("Header X-Content-Type-Options: nosniff", homeRes.headers.get("x-content-type-options") === "nosniff", String(homeRes.headers.get("x-content-type-options")));
    assertCheck("Header Content-Security-Policy present", !!homeRes.headers.get("content-security-policy"), "CSP set");
    assertCheck("Header Strict-Transport-Security present", !!homeRes.headers.get("strict-transport-security"), "HSTS set");
    assertCheck("Header X-Powered-By removed", !homeRes.headers.get("x-powered-by"), String(homeRes.headers.get("x-powered-by")));

    // 3. Health & Stats reconciliation
    const healthRes = await fetch(`${BASE}/api/health`);
    const health = (await healthRes.json()) as { status: string; db: string; version: string };
    assertCheck("/api/health ok & no-store", healthRes.status === 200 && health.db === "up" && healthRes.headers.get("cache-control") === "no-store", JSON.stringify(health));

    const statsRes = await fetch(`${BASE}/api/stats`);
    const stats = (await statsRes.json()) as { total_disalurkan: number; audit_head_hash: string; per_program: { nilai_disalurkan: number }[] };
    const sumProg = stats.per_program.reduce((acc, x) => acc + Number(x.nilai_disalurkan), 0);
    assertCheck("/api/stats ledger reconciliation exact", statsRes.status === 200 && sumProg === Number(stats.total_disalurkan) && !!stats.audit_head_hash, `sum=${sumProg}, total=${stats.total_disalurkan}, head=${stats.audit_head_hash}`);

    const expJson = await fetch(`${BASE}/api/export/transparansi?format=json`);
    const expCsv = await fetch(`${BASE}/api/export/transparansi?format=csv`);
    assertCheck("/api/export/transparansi JSON & CSV -> 200", expJson.status === 200 && expCsv.status === 200, `json=${expJson.status}, csv=${expCsv.status}`);

    // 4. Lacak public endpoint (find valid warga_demo pengajuan from DB & reset test rate-limit buckets)
    const u = new URL(process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@localhost:5433/postgres");
    const owner = new Client({ host: u.hostname, port: Number(u.port || 5432), user: "jb_owner", password: process.env.JB_OWNER_PASSWORD, database: process.env.DB_NAME ?? "jejak_bansos" });
    await owner.connect();
    await owner.query("DELETE FROM rate_limit WHERE bucket LIKE 'login-%' OR bucket LIKE 'lacak-%'");
    const demoPengajuan = (await owner.query<{ id: string; no_pengajuan: string }>(
      "SELECT p.id, p.no_pengajuan FROM pengajuan p JOIN warga w ON w.id=p.warga_id JOIN app_user u ON u.id=w.user_id WHERE u.username='warga_demo' LIMIT 1",
    )).rows[0];
    await owner.end();

    const lacakOk = await fetch(`${BASE}/api/lacak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ no: demoPengajuan.no_pengajuan, nik: "0000030000000001" }),
    });
    assertCheck("/api/lacak valid NIK+no -> 200 & no-store", lacakOk.status === 200 && lacakOk.headers.get("cache-control") === "no-store", `status=${lacakOk.status}`);

    const lacakWrong = await fetch(`${BASE}/api/lacak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ no: demoPengajuan.no_pengajuan, nik: "0000030000009999" }),
    });
    assertCheck("/api/lacak wrong NIK -> 404", lacakWrong.status === 404, `status=${lacakWrong.status}`);

    const lacakBad = await fetch(`${BASE}/api/lacak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ no: "INVALID", nik: "123" }),
    });
    assertCheck("/api/lacak bad format -> 400", lacakBad.status === 400, `status=${lacakBad.status}`);

    // 5. Unauthenticated RBAC redirect sesuai 3 portal landing page
    const unauthMap: [string, string][] = [
      ["/masyarakat", "/warga"],
      ["/admin", "/admin-login"],
      ["/kecamatan", "/pejabat"],
      ["/kemensos", "/pejabat"],
      ["/komdigi", "/pejabat"],
      ["/pengawas", "/pejabat"],
    ];
    for (const [priv, expectedLogin] of unauthMap) {
      const r = await fetch(`${BASE}${priv}`, { redirect: "manual" });
      const loc = r.headers.get("location") ?? "";
      assertCheck(`Unauth ${priv} redirects to ${expectedLogin}`, r.status === 307 && loc.includes(expectedLogin), `status=${r.status} loc=${loc}`);
    }

    // 6. Auth cookie flags, full NIK & RBAC isolation for warga_demo
    const wargaLogin = await loginAs("warga_demo");
    const sc = wargaLogin.res.headers.get("set-cookie") ?? "";
    assertCheck("Login warga_demo sets HttpOnly SameSite=Lax cookie", wargaLogin.res.status === 200 && sc.includes("HttpOnly") && /SameSite=lax/i.test(sc), `status=${wargaLogin.res.status}`);

    const wargaDash = await fetch(`${BASE}/masyarakat`, { headers: { Cookie: wargaLogin.cookie }, redirect: "manual" });
    assertCheck("warga_demo accesses /masyarakat -> 200", wargaDash.status === 200, `status=${wargaDash.status}`);

    const wargaAjukan = await fetch(`${BASE}/masyarakat/ajukan`, { headers: { Cookie: wargaLogin.cookie }, redirect: "manual" });
    assertCheck("warga_demo accesses /masyarakat/ajukan -> 200", wargaAjukan.status === 200, `status=${wargaAjukan.status}`);

    const wargaDetail = await fetch(`${BASE}/pengajuan/${demoPengajuan.id}`, { headers: { Cookie: wargaLogin.cookie }, redirect: "manual" });
    const wargaDetailHtml = await wargaDetail.text();
    assertCheck("warga_demo accesses own /pengajuan/[id] with full NIK -> 200", wargaDetail.status === 200 && wargaDetailHtml.includes("0000030000000001"), `status=${wargaDetail.status}`);

    for (const blocked of ["/komdigi", "/admin", "/pengawas"]) {
      const r = await fetch(`${BASE}${blocked}`, { headers: { Cookie: wargaLogin.cookie }, redirect: "manual" });
      assertCheck(`warga_demo blocked from ${blocked} (redirect)`, r.status === 307, `status=${r.status}`);
    }

    const wargaAuditCsv = await fetch(`${BASE}/api/export/audit`, { headers: { Cookie: wargaLogin.cookie } });
    assertCheck("warga_demo blocked from /api/export/audit -> 403", wargaAuditCsv.status === 403, `status=${wargaAuditCsv.status}`);

    // 7. Deactivated auditor_komdigi + all active actor dashboards, /pengawas, /admin & full NIK for officials
    const auditorProbe = await loginAs("auditor_komdigi");
    assertCheck("Deactivated auditor_komdigi cannot login -> 401", auditorProbe.res.status === 401, `status=${auditorProbe.res.status}`);

    const roleDashboards: [string, string[]][] = [
      ["operator_klojen", ["/kecamatan", "/kecamatan/input", "/kecamatan/rekap"]],
      ["kasi_klojen", ["/kecamatan", "/kecamatan/rekap", "/kecamatan/reversal", "/pengawas"]],
      ["verifikator_kemensos", ["/kemensos", "/kemensos/sp2d", "/pengawas"]],
      ["approver_kemensos", ["/kemensos", "/kemensos/sp2d", "/kemensos/reversal", "/pengawas"]],
      ["bendahara_kemensos", ["/kemensos", "/kemensos/sp2d"]],
      ["admin_komdigi", ["/admin", "/komdigi", "/komdigi/audit", "/komdigi/konfigurasi", "/komdigi/reversal", "/pengawas"]],
    ];
    let adminCookie = "";
    let operatorCookie = "";
    let kasiCookie = "";
    for (const [user, paths] of roleDashboards) {
      const lg = await loginAs(user);
      if (user === "admin_komdigi") adminCookie = lg.cookie;
      if (user === "operator_klojen") operatorCookie = lg.cookie;
      if (user === "kasi_klojen") kasiCookie = lg.cookie;
      for (const path of paths) {
        const r = await fetch(`${BASE}${path}`, { headers: { Cookie: lg.cookie }, redirect: "manual" });
        assertCheck(`${user} renders ${path} -> 200`, lg.res.status === 200 && r.status === 200, `login=${lg.res.status} page=${r.status}`);
      }
    }

    const kasiDetail = await fetch(`${BASE}/pengajuan/${demoPengajuan.id}`, { headers: { Cookie: kasiCookie }, redirect: "manual" });
    const kasiDetailHtml = await kasiDetail.text();
    assertCheck("Official kasi_klojen sees unmasked NIK on /pengajuan/[id]", kasiDetail.status === 200 && kasiDetailHtml.includes("0000030000000001"), `status=${kasiDetail.status}`);

    const kasiToInput = await fetch(`${BASE}/kecamatan/input`, { headers: { Cookie: kasiCookie }, redirect: "manual" });
    assertCheck("kasi_klojen blocked from /kecamatan/input (redirect)", kasiToInput.status === 307, `status=${kasiToInput.status}`);

    const kasiToAdmin = await fetch(`${BASE}/admin`, { headers: { Cookie: kasiCookie }, redirect: "manual" });
    assertCheck("kasi_klojen blocked from /admin (redirect)", kasiToAdmin.status === 307, `status=${kasiToAdmin.status}`);

    const opToPengawas = await fetch(`${BASE}/pengawas`, { headers: { Cookie: operatorCookie }, redirect: "manual" });
    assertCheck("operator_klojen blocked from /pengawas (redirect)", opToPengawas.status === 307, `status=${opToPengawas.status}`);

    const adminAnomali = await fetch(`${BASE}/komdigi/anomali`, { headers: { Cookie: adminCookie }, redirect: "manual" });
    assertCheck("Obsolete /komdigi/anomali removed (admin gets 404)", adminAnomali.status === 404, `status=${adminAnomali.status}`);

    // 8. Failed login writes to audit_log + admin CSV export includes LOGIN_SUCCESS & LOGIN_FAILED
    const badLogin = await loginAs("nonexistent_probe_user", "WrongPass@123");
    assertCheck("Failed login returns 401", badLogin.res.status === 401, `status=${badLogin.res.status}`);

    const csvRes = await fetch(`${BASE}/api/export/audit`, { headers: { Cookie: adminCookie } });
    const csvText = await csvRes.text();
    assertCheck(
      "admin_komdigi downloads /api/export/audit CSV with auth audit events",
      csvRes.status === 200 && csvRes.headers.get("cache-control") === "no-store" && csvText.includes("LOGIN_SUCCESS") && csvText.includes("LOGIN_FAILED"),
      `status=${csvRes.status} bytes=${csvText.length}`,
    );

    // 9. Logout invalidates session
    await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { Cookie: adminCookie } });
    const afterLogout = await fetch(`${BASE}/api/export/audit`, { headers: { Cookie: adminCookie } });
    assertCheck("Logout revokes session immediately -> 401", afterLogout.status === 401, `status=${afterLogout.status}`);
  } finally {
    if (isWin && server.pid) {
      spawn("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "ignore" });
    } else {
      server.kill("SIGTERM");
    }
  }

  let pass = 0;
  for (const c of checks) {
    console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}\n        ${c.detail}`);
    if (c.ok) pass++;
  }
  if (pass !== checks.length && stderrBuf.trim()) {
    console.error("\n--- SERVER STDERR ---\n" + stderrBuf.slice(-2000));
  }
  console.log(`\nE2E HASIL: ${pass}/${checks.length} lulus`);
  process.exit(pass === checks.length ? 0 : 1);
}

main().catch((e) => { console.error("test-e2e GAGAL:", e); process.exit(2); });
