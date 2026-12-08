import { Pool, type PoolClient, type QueryResultRow } from "pg";

// Aplikasi SELALU konek sebagai jb_app (non-owner, tanpa hak DDL, terkena RLS).
const g = globalThis as unknown as { __jbPool?: Pool };

export function pool(): Pool {
  if (!g.__jbPool) {
    const url = process.env.JB_APP_DATABASE_URL || process.env.DATABASE_URL;
    if (!url) throw new Error("JB_APP_DATABASE_URL / DATABASE_URL belum di-set (lihat .env.example)");
    g.__jbPool = new Pool({ connectionString: url, max: 10 });
  }
  return g.__jbPool;
}

/** Query tanpa konteks pengguna (hanya tabel referensi / fungsi API publik / sesi). */
export async function q<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  return pool().query<T>(text, params);
}

/**
 * WAJIB dipakai untuk semua baca/tulis data bansos: membuka transaksi dan
 * men-set app.user_id (SET LOCAL) sehingga trigger audit, guard, dan RLS aktif.
 */
export async function withUser<T>(userId: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
