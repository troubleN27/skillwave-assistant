/** Guest mode limits and credentials (docs/guest-access/SPEC-guest-skillwave.md). */

export const GUEST_LOGIN_LIMIT = 30;
export const GUEST_LOGIN_WINDOW_MS = 60 * 60 * 1000;

/** Search tests per day for the whole guest account (protects the Gemini quota). */
export const GUEST_SEARCH_LIMIT = 20;

/** Rate-limit key for guest search tests: one counter per UTC day. */
export function guestSearchKey(now = new Date()): string {
  return `guest-search:${now.toISOString().slice(0, 10)}`;
}

/** Guest account credentials from env, or null when guest mode is not configured. */
export function getGuestCredentials(): { email: string; password: string } | null {
  const email = process.env.GUEST_EMAIL?.trim();
  const password = process.env.GUEST_PASSWORD?.trim();
  return email && password ? { email, password } : null;
}
