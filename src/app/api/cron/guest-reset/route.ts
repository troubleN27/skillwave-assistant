import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { resetGuestData } from "@/lib/guest/reset";

// Deleting and inserting a few hundred rows takes a few seconds on Neon.
export const maxDuration = 60;

function isAuthorized(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Daily guest data reset, called by Vercel Cron with `Authorization: Bearer ${CRON_SECRET}`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!isAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await resetGuestData(db);
  console.log("Guest data reset:", result);
  return NextResponse.json({ ok: true, ...result });
}
