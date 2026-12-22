/** Postgres connection pool (server only). One pool per process, kept across dev reloads. */
import pg from "pg";

export function getDb() {
  if (!globalThis.__labPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw Object.assign(new Error("DATABASE_URL isn't set"), { code: "NO_DATABASE_URL" });
    const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 8000 });
    // An idle connection dropped by the server must not crash the app; the next query reconnects.
    pool.on("error", (e) => console.warn("[db] idle connection lost:", e.message));
    globalThis.__labPool = pool;
  }
  return globalThis.__labPool;
}

/** Run `fn` in one transaction. */
export async function inTransaction(db, fn) {
  const client = await db.connect();
  let broken;
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch((err) => (broken = err));
    throw e;
  } finally {
    client.release(broken);
  }
}
