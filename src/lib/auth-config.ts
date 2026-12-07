import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import type { Database } from "@/db/client";
import * as schema from "@/db/schema";

/**
 * Account endpoints the shared guest account must not reach: changing its
 * credentials or revoking sessions would lock out every other guest.
 */
export const GUEST_BLOCKED_PATHS = new Set([
  "/change-password",
  "/change-email",
  "/update-user",
  "/delete-user",
  "/set-password",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
]);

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
        if (!GUEST_BLOCKED_PATHS.has(ctx.path)) return;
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
