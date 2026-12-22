/**
 * Applies db/migrations/*.sql in name order, each once and in its own transaction.
 * Runs before `npm run dev` and `npm start`; safe to run again at any time.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");
const LOCK = 727_001; // one migrator at a time

/** @param {{ query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>, exec?: (sql: string) => Promise<any> }} client one connection */
export async function migrate(client) {
  const run = (sql) => (client.exec ? client.exec(sql) : client.query(sql));
  const applied = [];
  await client.query("SELECT pg_advisory_lock($1)", [LOCK]);
  try {
    await run("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const name of (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      const sql = await readFile(path.join(DIR, name), "utf8");
      await run("BEGIN");
      try {
        await run(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        await run("COMMIT");
      } catch (e) {
        await run("ROLLBACK");
        throw new Error(`Migration ${name} failed: ${e.message}`);
      }
      applied.push(name);
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK]);
  }
  return applied;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL isn't set. Copy .env.example to .env first.");
    process.exit(1);
  }
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    const applied = await migrate(client);
    console.log(applied.length ? `Database updated: ${applied.join(", ")}` : "Database is up to date.");
  } catch (e) {
    console.error(e.code === "ECONNREFUSED" ? "Can't reach Postgres. Start it with: npm run services" : `Database setup failed: ${e.message || e.code}`);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}
