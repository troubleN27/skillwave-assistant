/**
 * Creates the shared guest account (or gives it a new password) and prints
 * the variables for `.env.local`. The password is random and only the server
 * uses it — the "Sign in as guest" button never sends it to the browser.
 *
 * Usage:
 *   npm run guest:create
 */
import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const GUEST_EMAIL = "guest@skillwave.local";
const GUEST_NAME = "Guest";

async function main() {
  const { eq } = await import("drizzle-orm");
  const { createDb } = await import("../src/db/client");
  const { account, user } = await import("../src/db/schema");
  const { createAuth } = await import("../src/lib/auth-config");

  const db = createDb();
  const ctx = await createAuth(db).$context;
  const password = randomBytes(24).toString("base64url");
  const hash = await ctx.password.hash(password);

  const existing = await ctx.internalAdapter.findUserByEmail(GUEST_EMAIL);
  if (existing) {
    await db.update(user).set({ role: "guest" }).where(eq(user.id, existing.user.id));
    await db.update(account).set({ password: hash }).where(eq(account.userId, existing.user.id));
  } else {
    const created = await ctx.internalAdapter.createUser(
      { email: GUEST_EMAIL, name: GUEST_NAME, emailVerified: true },
      { method: "guest" },
    );
    await db.update(user).set({ role: "guest" }).where(eq(user.id, created.id));
    await ctx.internalAdapter.linkAccount({
      userId: created.id,
      providerId: "credential",
      accountId: created.id,
      password: hash,
    });
  }

  console.log(`GUEST_EMAIL=${GUEST_EMAIL}`);
  console.log(`GUEST_PASSWORD=${password}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("Failed to create guest:", error instanceof Error ? error.message : error);
  process.exit(1);
});
