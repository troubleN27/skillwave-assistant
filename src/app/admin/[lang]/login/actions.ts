"use server";

import { headers } from "next/headers";
import { db } from "@/db";
import { failure, type ActionResult } from "@/lib/admin/action-result";
import { auth } from "@/lib/auth";
import { getGuestCredentials, GUEST_LOGIN_LIMIT, GUEST_LOGIN_WINDOW_MS } from "@/lib/guest";
import { getClientIp, incrementCounter } from "@/lib/rate-limit";

/**
 * Signs the visitor in with the shared guest account. The credentials live in
 * server env variables only; the session cookie is set by `nextCookies()`.
 */
export async function signInAsGuestAction(): Promise<ActionResult> {
  const credentials = getGuestCredentials();
  if (!credentials) return failure("guestUnavailable");

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  const attempts = await incrementCounter(db, `guest-login:${ip}`, GUEST_LOGIN_WINDOW_MS);
  if (attempts > GUEST_LOGIN_LIMIT) return failure("guestLoginLimit");

  try {
    await auth.api.signInEmail({ body: credentials, headers: requestHeaders });
  } catch (error) {
    console.error("Guest sign-in failed:", error);
    return failure("guestUnavailable");
  }
  return { ok: true };
}
