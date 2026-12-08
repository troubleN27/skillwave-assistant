import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";

/**
 * The only Better Auth endpoints a guest session may call. Everything else
 * (changing credentials, listing or revoking sessions, listing accounts)
 * would expose or lock out the other guests sharing the account.
 */
export const GUEST_ALLOWED_PATHS = new Set(["/get-session", "/sign-out", "/sign-in/email"]);

/**
 * Better Auth configuration shared by the app (`@/lib/auth`) and CLI scripts.
 */
export function createAuth(db: Database) {
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    user: {
      additionalFields: {
        // Set only by CLI scripts (`create-admin`, `guest:create`), never from requests.
        role: { type: "string", input: false, defaultValue: "admin" },
      },
    },
    emailAndPassword: {
      enabled: true,
      // Administrators are created manually with `npm run create-admin`.
      disableSignUp: true,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (GUEST_ALLOWED_PATHS.has(ctx.path)) return;
        const current = await getSessionFromCtx(ctx);
        if (current?.user.role === "guest") {
          throw new APIError("FORBIDDEN", { message: "GUEST_FORBIDDEN" });
        }
      }),
    },
    // Must stay the last plugin.
    plugins: [nextCookies()],
  });
}
