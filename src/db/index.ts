import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

declare global {
  // eslint-disable-next-line no-var
  var __twiggyPgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __twiggyDbOverride: AppDatabase | undefined;
}

export function setDatabaseOverride(db: AppDatabase | undefined) {
  globalThis.__twiggyDbOverride = db;
}

export function getDb(): AppDatabase {
  if (globalThis.__twiggyDbOverride) {
    return globalThis.__twiggyDbOverride;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not configured. Copy .env.example to .env and set your Neon Postgres connection string."
    );
  }

  if (!globalThis.__twiggyPgPool) {
    globalThis.__twiggyPgPool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
  }

  return drizzlePg(globalThis.__twiggyPgPool, { schema });
}
