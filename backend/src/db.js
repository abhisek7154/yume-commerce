import { readFile } from "node:fs/promises";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

export async function openDatabase(settings) {
  let db;
  if (settings.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: settings.databaseUrl,
      max: 8,
    });
    db = {
      query: (sql, params) => pool.query(sql, params),
      async transaction(run) {
        const connection = await pool.connect();
        try {
          await connection.query("BEGIN");
          const result = await run(connection);
          await connection.query("COMMIT");
          return result;
        } catch (error) {
          await connection.query("ROLLBACK");
          throw error;
        } finally {
          connection.release();
        }
      },
      exec: (sql) => pool.query(sql),
      close: () => pool.end(),
    };
  } else {
    if (settings.production)
      throw new Error(
        "Set DATABASE_URL to a persistent PostgreSQL database for production.",
      );
    db = new PGlite(settings.localData);
  }
  await db.exec(
    await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
  );
  return db;
}
export async function one(db, sql, args = []) {
  return (await db.query(sql, args)).rows[0];
}
