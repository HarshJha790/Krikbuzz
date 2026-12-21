import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";
import { matches } from "./schema";

export type Database = Awaited<ReturnType<typeof connect>>;
export async function connect(schema = "public") {
  if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
  if (schema !== "public" && !/^test_[a-f0-9]{32}$/.test(schema)) throw Error("Invalid test schema");
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    options: schema === "public" ? undefined : `-c search_path=${schema}`,
  });
  const db = drizzle(pool);
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock(7021)");
    if (schema !== "public") await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await migrate(db, {
      migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
      migrationsSchema: schema,
    });
    await db.insert(matches).values({ id: "demo" }).onConflictDoNothing();
  } finally {
    await client.query("select pg_advisory_unlock(7021)");
    client.release();
  }
  return db;
}
