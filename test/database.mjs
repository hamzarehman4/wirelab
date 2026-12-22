/**
 * A clean, migrated database for a test file. Uses PGlite (Postgres compiled to WebAssembly), so the
 * tests need nothing installed. Set TEST_DATABASE_URL to run them on a real server instead — in a
 * throw-away schema, which is dropped afterwards.
 */
import { randomBytes } from "node:crypto";
import { migrate } from "../scripts/migrate.mjs";

export async function testDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg");
    const schema = `lab_test_${randomBytes(6).toString("hex")}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    const client = await pool.connect();
    await migrate(client);
    client.release();
    return {
      db: pool,
      real: true,
      close: async () => {
        await pool.end();
        await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        await admin.end();
      }
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const lite = await PGlite.create();
  await migrate(lite);
  const query = (sql, params) => lite.query(sql, params);
  return { db: { query, connect: async () => ({ query, release() {} }) }, real: false, close: () => lite.close() };
}
