import path from "node:path";
import { closeDb, getDb } from "@/db/client";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";
import { seedCatalog } from "@/modules/catalog/fixtures";
import { seedFeedSources } from "@/modules/ingestion/fixtures";

/**
 * Recreates the isolated test database from migrations and loads the
 * deterministic catalog fixtures and the pilot fixture feed. Refuses to touch anything but a `*_test` database.
 */
export async function resetTestDatabase() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!url.pathname.endsWith("_test")) {
    throw new Error(`Refusing to reset non-test database "${url.pathname.slice(1)}".`);
  }

  const db = getDb();
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`create schema public`);
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "src/db/migrations") });
  await seedCatalog();
  const pilot = await seedFeedSources();
  if (pilot.status !== "succeeded") {
    throw new Error(`Importing the pilot fixture feed failed: ${JSON.stringify(pilot)}`);
  }
  await closeDb();
}
