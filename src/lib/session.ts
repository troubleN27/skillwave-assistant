import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export type AdminSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

/** Thrown when a guest calls an action reserved for administrators. */
export class GuestForbiddenError extends Error {
  readonly code = "GUEST_FORBIDDEN";
  constructor() {
    super("GUEST_FORBIDDEN");
    this.name = "GuestForbiddenError";
  }
}

export function isGuest(session: Pick<AdminSession, "user"> | null | undefined): boolean {
  return session?.user.role === "guest";
}

/**
 * Returns the current panel session (administrator or guest) or redirects to
 * the login page. Use it for pages and for actions guests may perform.
 *
 * Not wrapped in React `cache()` on purpose: with Cache Components a shared
 * promise created by the layout would make page-level Suspense boundaries
 * wait on I/O started above them, which blocks instant navigation.
 */
export async function requireSession(): Promise<AdminSession> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/admin/login");
  return session;
}

/** Like `requireSession`, but rejects guests with `GuestForbiddenError`. */
export async function requireAdmin(): Promise<AdminSession> {
  const session = await requireSession();
  if (isGuest(session)) throw new GuestForbiddenError();
  return session;
}
