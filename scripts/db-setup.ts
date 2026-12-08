// Membuat database + role + migrasi + data referensi. Aman diulang dan melacak migrasi baru.
// Pemakaian: npm run db:setup   (atau RESET=1 npm run db:setup)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client, escapeIdentifier, escapeLiteral } from "pg";
import { loadEnv } from "./_env";

loadEnv();
const ADMIN_URL = process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@localhost:5433/postgres";
const DB = process.env.DB_NAME ?? "jejak_bansos";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(DB)) throw new Error(`DB_NAME tidak valid: ${DB}`);
const OWNER_PW = need("JB_OWNER_PASSWORD");
const APP_PW = need("JB_APP_PASSWORD");
function need(k: string) { const v = process.env[k]; if (!v) throw new Error(`${k} belum di-set`); return v; }
const dbDir = join(process.cwd(), "db");

async function main() {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  const dbIdent = escapeIdentifier(DB);
  if (process.env.RESET === "1") {
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [DB]);
    await admin.query(`DROP DATABASE IF EXISTS ${dbIdent}`);
  }
  const roles = readFileSync(join(dbDir, "00_roles.sql"), "utf8")
    .replaceAll("__JB_OWNER_PASSWORD__", escapeLiteral(OWNER_PW))
    .replaceAll("__JB_APP_PASSWORD__", escapeLiteral(APP_PW));
  await admin.query(roles);
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB]);
  if (!exists.rowCount) {
    await admin.query(`CREATE DATABASE ${dbIdent} OWNER jb_owner`);
  } else {
    try { await admin.query("GRANT jb_owner TO CURRENT_USER"); } catch { /* superuser atau sudah anggota */ }
  }
  await admin.query(`REVOKE ALL ON DATABASE ${dbIdent} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO jb_owner, jb_app`);

  // Ekstensi pgcrypto/pg_trgm butuh hak superuser/neon_superuser; pasang via admin sebelum migrasi jb_owner.
  const adminDb = decodeURIComponent(new URL(ADMIN_URL).pathname.replace(/^\//, "")) || "postgres";
  const prepareDb = async (conn: Client) => {
    await conn.query("CREATE EXTENSION IF NOT EXISTS pgcrypto");
    await conn.query("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    if (exists.rowCount) await conn.query("ALTER SCHEMA public OWNER TO jb_owner");
  };
  if (adminDb === DB) {
    await prepareDb(admin);
  } else {
    const dbAdminUrl = new URL(ADMIN_URL);
    dbAdminUrl.pathname = `/${encodeURIComponent(DB)}`;
    const dbAdmin = new Client({ connectionString: dbAdminUrl.toString() });
    await dbAdmin.connect();
    await prepareDb(dbAdmin);
    await dbAdmin.end();
  }
  await admin.end();

  const u = new URL(ADMIN_URL);
  u.username = "jb_owner";
  u.password = OWNER_PW;
  u.pathname = `/${encodeURIComponent(DB)}`;
  const owner = new Client({ connectionString: u.toString() });
  await owner.connect();

  await owner.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = readdirSync(dbDir).filter((f) => /^\d\d_.*\.sql$/.test(f) && !f.startsWith("00_")).sort();
  const migCount = (await owner.query<{ n: number }>("SELECT count(*)::int AS n FROM schema_migrations")).rows[0].n;
  const hasBaseSchema = !!(await owner.query<{ t: string | null }>("SELECT to_regclass('public.kecamatan') AS t")).rows[0].t;

  // Bootstrap tracking untuk DB yang sudah dibuat sebelum ada schema_migrations.
  if (migCount === 0 && hasBaseSchema) {
    for (const f of files.filter((x) => /^0[1-5]_/.test(x))) {
      await owner.query("INSERT INTO schema_migrations(filename) VALUES ($1) ON CONFLICT DO NOTHING", [f]);
    }
  }

  const applied = new Set(
    (await owner.query<{ filename: string }>("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename),
  );

  let count = 0;
  for (const f of files) {
    if (applied.has(f)) continue;
    process.stdout.write(`Migrasi ${f} ... `);
    await owner.query("BEGIN");
    try {
      await owner.query(readFileSync(join(dbDir, f), "utf8"));
      await owner.query("INSERT INTO schema_migrations(filename) VALUES ($1)", [f]);
      await owner.query("COMMIT");
      console.log("ok");
      count++;
    } catch (err) {
      await owner.query("ROLLBACK").catch(() => {});
      throw err;
    }
  }
  if (count === 0) console.log("Semua migrasi sudah diterapkan (gunakan RESET=1 untuk membuat ulang).");
  await owner.end();
  console.log("db-setup selesai.");
}

main().catch((e) => { console.error("db-setup GAGAL:", e.message); process.exit(1); });
