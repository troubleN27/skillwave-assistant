/**
 * Daily guest-mode reset (docs/guest-access/SPEC-guest-skillwave.md §5).
 *
 * Deletes every conversation, message, lead and unanswered question (visitors'
 * real chats included) and old rate-limit counters, then inserts fresh guest
 * data built for `now`. Knowledge base documents, settings and users are only
 * read. Uses prepared answers — never calls Gemini.
 */
import { lt } from "drizzle-orm";
import type { Database } from "@/db/client";
import {
  conversations,
  documents,
  leads,
  messages,
  rateLimits,
  unansweredQuestions,
  type MessageSource,
} from "@/db/schema";
import { getSettings } from "@/lib/settings";
import prepared from "./data/conversations.json";
import templates from "./data/templates.json";
import { buildGuestData, type GuestData, type PreparedConversation } from "./seed";

const BATCH = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

export type GuestResetResult = {
  conversations: number;
  messages: number;
  leads: number;
  unanswered: number;
};

/** Prepared answers keep the document ids of the database they were made on; match by title here. */
function remapSources(data: GuestData, ids: Map<string, string>) {
  for (const message of data.messages) {
    if (!message.sources) continue;
    const sources = (message.sources as MessageSource[]).flatMap((s) => {
      const documentId = ids.get(s.title);
      return documentId ? [{ ...s, documentId }] : [];
    });
    message.sources = sources.length > 0 ? sources : null;
  }
}

async function insertInBatches<T>(rows: T[], insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += BATCH) await insert(rows.slice(i, i + BATCH));
}

export async function resetGuestData(db: Database, now = new Date()): Promise<GuestResetResult> {
  const settings = await getSettings(db);
  const docs = await db.select({ id: documents.id, title: documents.title }).from(documents);

  const data = buildGuestData({
    now,
    prepared: prepared as PreparedConversation[],
    templates,
    courses: settings.courses ?? [],
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "https://skillwave-assistant.vercel.app",
  });
  remapSources(data, new Map(docs.map((d) => [d.title, d.id])));

  await db.transaction(async (tx) => {
    // Children first: unanswered → messages; leads only reference conversations.
    await tx.delete(unansweredQuestions);
    await tx.delete(leads);
    await tx.delete(messages);
    await tx.delete(conversations);
    await tx.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - DAY_MS)));

    await insertInBatches(data.conversations, (rows) => tx.insert(conversations).values(rows));
    await insertInBatches(data.messages, (rows) => tx.insert(messages).values(rows));
    await insertInBatches(data.unanswered, (rows) => tx.insert(unansweredQuestions).values(rows));
    await insertInBatches(data.leads, (rows) => tx.insert(leads).values(rows));
  });

  return {
    conversations: data.conversations.length,
    messages: data.messages.length,
    leads: data.leads.length,
    unanswered: data.unanswered.length,
  };
}
