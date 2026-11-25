import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { getDb, type Database } from "@/db/client";
import * as schema from "./schema";

export const MIN_PASSWORD_LENGTH = 12;

function createAuth(db: Database) {
  return betterAuth({
    appName: "Saveora",
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    emailAndPassword: {
      enabled: true,
      // Editors are provisioned with `npm run editor:provision`; nobody can sign themselves up.
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, input: false },
      },
    },
    session: {
      // Console sessions are privileged, so keep them short-lived.
      expiresIn: 60 * 60 * 12,
      updateAge: 60 * 60,
    },
    advanced: {
      useSecureCookies: true,
      defaultCookieAttributes: { httpOnly: true, sameSite: "strict", secure: true },
    },
    telemetry: { enabled: false },
    // nextCookies must stay last so cookies set by other plugins reach the response.
    plugins: [twoFactor({ issuer: "Saveora" }), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as typeof globalThis & { __saveoraAuth?: { db: Database; auth: Auth } };

/**
 * The process-wide Better Auth instance, created on first use so builds don't
 * need secrets, and recreated if the shared database client was closed.
 */
export function getAuth(): Auth {
  const db = getDb();
  if (globalForAuth.__saveoraAuth?.db !== db) globalForAuth.__saveoraAuth = { db, auth: createAuth(db) };
  return globalForAuth.__saveoraAuth.auth;
}
