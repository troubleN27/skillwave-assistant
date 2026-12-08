/**
 * Rebuilds guest-mode data for today (same as the daily cron job).
 * Deletes all conversations, messages, leads and unanswered questions.
 *
 * Usage:
 *   npm run guest:reset
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const { createDb } = await import("../src/db/client");
  const { resetGuestData } = await import("../src/lib/guest/reset");
  const result = await resetGuestData(createDb());
  console.log("Guest data reset:", result);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("guest:reset failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
