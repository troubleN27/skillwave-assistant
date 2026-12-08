/**
 * Prepares question–answer pairs for guest mode (run once, when the knowledge
 * base changes). Every thread goes through the real /api/chat pipeline of a
 * running dev server: rewrite → hybrid search → Gemini → lead form tool.
 * The result is committed as src/lib/guest/data/conversations.json, so the
 * daily reset never calls Gemini.
 *
 * Usage (with `npm run dev` running):
 *   npm run guest:prepare [-- --base http://localhost:3000] [--pause 12]
 *
 * Progress is saved after each thread; re-running continues where it stopped.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

type Lang = "ru" | "en";
type Thread = { lang: Lang; questions: string[] };
type LeadForm = { reason: string; courseId?: string } | null;

const OUTPUT = "src/lib/guest/data/conversations.json";
const MAX_ATTEMPTS = 3;

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? (process.argv[index + 1] ?? fallback) : fallback;
}

const BASE = arg("base", "http://localhost:3000");
const PAUSE_MS = Number(arg("pause", "12")) * 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function loadThreads(): Thread[] {
  const evals = JSON.parse(readFileSync("evals/questions.json", "utf8")) as Record<
    string,
    { question: string; lang: Lang }[]
  >;
  const fromEvals = Object.values(evals)
    .flat()
    .map((q) => ({ lang: q.lang, questions: [q.question] }));
  const own = JSON.parse(readFileSync("src/lib/guest/data/questions.json", "utf8")) as {
    threads: Thread[];
  };
  return [...own.threads, ...fromEvals];
}

/** Sends one visitor message and reads the lead form and message id from the UI stream. */
async function ask(conversationId: string, visitorId: string, thread: Thread, text: string) {
  const response = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({
      id: conversationId,
      visitorId,
      text,
      locale: thread.lang,
      pageUrl: `${BASE}/${thread.lang}`,
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);

  let leadForm: LeadForm = null;
  let messageId: string | null = null;
  for (const line of (await response.text()).split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    const part = JSON.parse(line.slice(6)) as { type: string; data?: Record<string, unknown> };
    if (part.type === "data-lead-form") leadForm = part.data as LeadForm;
    if (part.type === "data-meta") messageId = (part.data?.messageId as string | null) ?? null;
  }
  return { leadForm, messageId };
}

async function main() {
  const { eq } = await import("drizzle-orm");
  const { createDb } = await import("../src/db/client");
  const { messages } = await import("../src/db/schema");
  const db = createDb();

  const threads = loadThreads();
  const done: { lang: Lang; turns: unknown[] }[] = existsSync(OUTPUT)
    ? JSON.parse(readFileSync(OUTPUT, "utf8"))
    : [];
  const doneKeys = new Set(done.map((c) => JSON.stringify((c.turns as { question: string }[]).map((t) => t.question))));
  console.log(`Threads: ${threads.length}, already prepared: ${done.length}`);

  for (const [index, thread] of threads.entries()) {
    if (doneKeys.has(JSON.stringify(thread.questions))) continue;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      // A fresh conversation per attempt, so a failed answer never stays in the history.
      const conversationId = randomUUID();
      const visitorId = `prep-${randomBytes(8).toString("hex")}`;
      const turns = [];
      let failed = false;

      for (const question of thread.questions) {
        const { leadForm, messageId } = await ask(conversationId, visitorId, thread, question);
        await sleep(PAUSE_MS);
        if (!messageId) {
          failed = true;
          break;
        }
        const [saved] = await db
          .select({ content: messages.content, sources: messages.sources, answered: messages.answered })
          .from(messages)
          .where(eq(messages.id, messageId));
        // answered = null marks the "overloaded" / "interrupted" canned replies.
        if (!saved || saved.answered === null) {
          failed = true;
          break;
        }
        turns.push({
          question,
          answer: saved.content,
          sources: saved.sources ?? [],
          answered: saved.answered,
          leadForm,
        });
      }

      if (!failed) {
        done.push({ lang: thread.lang, turns });
        writeFileSync(OUTPUT, `${JSON.stringify(done, null, 2)}\n`);
        console.log(`[${index + 1}/${threads.length}] ok: ${thread.questions[0]}`);
        break;
      }
      console.warn(`[${index + 1}/${threads.length}] attempt ${attempt} failed: ${thread.questions[0]}`);
      await sleep(60_000);
    }
  }

  console.log(`Done: ${done.length} of ${threads.length} threads in ${OUTPUT}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("guest:prepare failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
