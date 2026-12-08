import { and, desc, eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { leads } from "@/db/schema";

export type LeadStatus = "new" | "in_progress" | "closed";

export async function listLeads(db: Database, status?: LeadStatus) {
  return db
    .select()
    .from(leads)
    .where(status ? eq(leads.status, status) : undefined)
    .orderBy(desc(leads.createdAt))
    .limit(500);
}

/**
 * Updates a lead. With `seedOnly` only generated guest-mode leads match, so a
 * guest can never change a real visitor's lead.
 */
export async function updateLead(
  db: Database,
  id: string,
  data: { status?: LeadStatus; managerNote?: string | null },
  options: { seedOnly?: boolean } = {},
) {
  const [row] = await db
    .update(leads)
    .set(data)
    .where(and(eq(leads.id, id), options.seedOnly ? eq(leads.isGuestSeed, true) : undefined))
    .returning({ id: leads.id });
  return Boolean(row);
}

/** "Мария Иванова" → "М*** И***". */
export function maskName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => `${Array.from(part)[0] ?? ""}***`)
    .join(" ");
}

/** "anna@mail.ru" → "a***@mail.ru"; "+7 912 345-67-34" → "+7 9** ***-**-34". */
export function maskContact(contact: string): string {
  const value = contact.trim();
  const at = value.lastIndexOf("@");
  if (at > 0) return `${Array.from(value)[0]}***${value.slice(at)}`;

  const digits = value.replace(/\D/g, "").length;
  if (digits < 4) return "***";
  // Keep the first two and the last two digits, hide the rest.
  let seen = 0;
  return value.replace(/\d/g, (digit) => {
    seen += 1;
    return seen <= 2 || seen > digits - 2 ? digit : "*";
  });
}

type LeadLike = {
  name: string;
  contact: string;
  comment: string | null;
  managerNote: string | null;
  isGuestSeed: boolean;
};

/**
 * Hides a real visitor's personal data from a guest. Generated guest-mode
 * leads are returned as is.
 */
export function leadForViewer<T extends LeadLike>(lead: T, guest: boolean): T & { masked: boolean } {
  if (!guest || lead.isGuestSeed) return { ...lead, masked: false };
  return {
    ...lead,
    name: maskName(lead.name),
    contact: maskContact(lead.contact),
    comment: null,
    managerNote: null,
    masked: true,
  };
}
