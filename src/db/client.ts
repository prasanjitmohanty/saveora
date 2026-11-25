import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

export type Database = NodePgDatabase;

/** The database or an open transaction, for functions that must join a caller's transaction. */
export type DbExecutor = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

type DbState = { pool: Pool; db: Database };

// Kept on globalThis so Next.js hot reloads reuse one pool per process.
const globalForDb = globalThis as typeof globalThis & { __saveoraDb?: DbState };

/** Shared Drizzle database for the process, configured from DATABASE_URL on first use. */
export function getDb(): Database {
  if (!globalForDb.__saveoraDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set. Copy .env.example to .env or export it.");
    }
    const pool = new Pool({ connectionString, max: 10 });
    globalForDb.__saveoraDb = { pool, db: drizzle({ client: pool }) };
  }
  return globalForDb.__saveoraDb.db;
}

/** Closes the shared pool; use in scripts and tests so the process can exit. */
export async function closeDb(): Promise<void> {
  const state = globalForDb.__saveoraDb;
  globalForDb.__saveoraDb = undefined;
  await state?.pool.end();
}
