/**
 * Deterministic guest-mode data (docs/guest-access/SPEC-guest-skillwave.md §4.2).
 *
 * A pure function: prepared question–answer pairs + today's date → rows for
 * conversations, messages, leads and unanswered questions over the last six
 * weeks. No database, network or model calls; the same day gives the same data.
 */
import type { conversations, Course, leads, messages, MessageSource, unansweredQuestions } from "@/db/schema";
import { toDayKey } from "@/lib/admin/period";

type Lang = "ru" | "en";

export type PreparedTurn = {
  question: string;
  answer: string;
  sources: MessageSource[];
  answered: boolean;
  leadForm: { reason: string; courseId?: string } | null;
};
export type PreparedConversation = { lang: Lang; turns: PreparedTurn[] };

export type GuestTemplates = {
  names: Record<Lang, string[]>;
  emailDomains: string[];
  comments: Record<Lang, string[]>;
  notes: Record<"in_progress" | "closed", Record<Lang, string[]>>;
  pages: string[];
};

export type GuestData = {
  conversations: (typeof conversations.$inferInsert)[];
  messages: (typeof messages.$inferInsert)[];
  leads: (typeof leads.$inferInsert)[];
  unanswered: (typeof unansweredQuestions.$inferInsert)[];
};

export const GUEST_DAYS = 42;
const DAY_MS = 24 * 60 * 60 * 1000;
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const RU_SHARE = 0.7;

/* ---------- Seeded randomness ---------- */

type Random = () => number;

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: small, fast and good enough for sample data. */
function createRandom(seed: number): Random {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rnd: Random, min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const pick = <T>(rnd: Random, items: readonly T[]): T => items[Math.floor(rnd() * items.length)];

function shuffle<T>(rnd: Random, items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function weightedIndex(rnd: Random, weights: number[]): number {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = rnd() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** RFC 4122 v4-shaped id from the seeded generator, so ids are reproducible too. */
function seededUuid(rnd: Random): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16));
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

const hexId = (rnd: Random, length: number) =>
  Array.from({ length }, () => Math.floor(rnd() * 16).toString(16)).join("");

/* ---------- Time ---------- */

/** Visitor activity by Moscow hour (0–23): quiet at night, peak in the day and evening. */
const HOUR_WEIGHTS = [
  0.2, 0.1, 0.05, 0.05, 0.05, 0.1, 0.2, 0.5, 0.9, 1.3, 1.7, 1.8, 1.8, 1.7, 1.7, 1.8, 1.8, 1.7, 1.6, 1.7, 1.8, 1.6, 1.1, 0.6,
];

/** Midnight (Moscow) of the day `daysAgo` before `now`. */
function moscowMidnight(now: Date, daysAgo: number): number {
  const today = new Date(`${toDayKey(now)}T00:00:00+03:00`).getTime();
  return today - daysAgo * DAY_MS;
}

/** A start time within the last GUEST_DAYS days: more on weekdays, slowly growing, never in the future. */
function pickStartTime(rnd: Random, now: Date, latestOffsetMs: number): Date {
  // Days 0..GUEST_DAYS-1: the earliest midnight is still within GUEST_DAYS × 24 h of now.
  const weights = Array.from({ length: GUEST_DAYS }, (_, daysAgo) => {
    const weekday = new Date(moscowMidnight(now, daysAgo) + MOSCOW_OFFSET_MS).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const trend = 0.8 + 0.4 * (1 - daysAgo / GUEST_DAYS);
    return (weekend ? 1 : 1.6) * trend;
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    const daysAgo = weightedIndex(rnd, weights);
    const hour = weightedIndex(rnd, HOUR_WEIGHTS);
    const time = moscowMidnight(now, daysAgo) + hour * 3600_000 + Math.floor(rnd() * 3600_000);
    // Leave room for the whole conversation to end before "now".
    if (time + latestOffsetMs < now.getTime()) return new Date(time);
  }
  return new Date(now.getTime() - DAY_MS - latestOffsetMs);
}

/* ---------- Leads ---------- */

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ы: "y", э: "e", ю: "yu", я: "ya", ь: "", ъ: "",
};

function emailHandle(name: string): string {
  return [...name.toLowerCase()]
    .map((ch) => (ch === " " ? "." : (TRANSLIT[ch] ?? ch)))
    .join("")
    .replace(/[^a-z.]/g, "");
}

function makeContact(rnd: Random, name: string, templates: GuestTemplates) {
  if (rnd() < 0.5) {
    const channel = rnd() < 0.6 ? "call" : "telegram";
    return { contact: `+1 555 ${randInt(rnd, 100, 999)} ${randInt(rnd, 1000, 9999)}`, channel } as const;
  }
  const email = `${emailHandle(name)}${randInt(rnd, 1, 99)}@${pick(rnd, templates.emailDomains)}`;
  return { contact: email, channel: "email" } as const;
}

/** Course id mentioned in a conversation (lead form tool or course names in the questions). */
function guessCourse(turns: PreparedTurn[], courses: Course[]): string | null {
  const fromForm = turns.find((t) => t.leadForm?.courseId)?.leadForm?.courseId;
  if (fromForm && courses.some((c) => c.id === fromForm)) return fromForm;
  const text = turns.map((t) => `${t.question} ${t.answer}`).join(" ").toLowerCase();
  const found = courses.find(
    (c) => text.includes(c.name_ru.toLowerCase()) || text.includes(c.name_en.toLowerCase()),
  );
  return found?.id ?? null;
}

/* ---------- Generator ---------- */

export function buildGuestData({
  now,
  prepared,
  templates,
  courses,
  siteUrl,
}: {
  now: Date;
  prepared: PreparedConversation[];
  templates: GuestTemplates;
  courses: Course[];
  siteUrl: string;
}): GuestData {
  const rnd = createRandom(hashString(toDayKey(now)));
  const site = siteUrl.replace(/\/$/, "");

  // Threads with exactly one unanswered turn feed "unanswered questions"; the rest are regular.
  const unansweredTurns = (c: PreparedConversation) => c.turns.filter((t) => !t.answered).length;
  const pools = {
    regular: { ru: [] as PreparedConversation[], en: [] as PreparedConversation[] },
    noContext: { ru: [] as PreparedConversation[], en: [] as PreparedConversation[] },
  };
  for (const c of prepared) {
    const n = unansweredTurns(c);
    if (n === 0) pools.regular[c.lang].push(c);
    else if (n === 1) pools.noContext[c.lang].push(c);
  }
  const fromPool = (kind: keyof typeof pools, lang: Lang) => {
    const own = pools[kind][lang];
    return pick(rnd, own.length > 0 ? own : pools[kind][lang === "ru" ? "en" : "ru"]);
  };

  const total = randInt(rnd, 120, 180);
  const hasNoContext = pools.noContext.ru.length + pools.noContext.en.length > 0;
  const noContextCount = hasNoContext ? randInt(rnd, 11, 16) : 0;
  const kinds = shuffle(rnd, [
    ...Array<keyof typeof pools>(noContextCount).fill("noContext"),
    ...Array<keyof typeof pools>(total - noContextCount).fill("regular"),
  ]);

  const data: GuestData = { conversations: [], messages: [], leads: [], unanswered: [] };
  const threadsById = new Map<string, PreparedTurn[]>();

  for (const kind of kinds) {
    const lang: Lang = rnd() < RU_SHARE ? "ru" : "en";
    const turns = [...fromPool(kind, lang).turns];
    // Single questions are sometimes followed by another one (up to 4 pairs = 8 messages).
    while (kind === "regular" && turns.length < 4 && turns.length === 1 && rnd() < 0.35) {
      turns.push(...fromPool("regular", lang).turns.slice(0, 4 - turns.length));
    }

    const gaps = turns.map(() => ({ answer: randInt(rnd, 2, 9) * 1000, next: randInt(rnd, 20, 150) * 1000 }));
    const span = gaps.reduce((sum, g) => sum + g.answer + g.next, 0);
    const start = pickStartTime(rnd, now, span);
    const conversationId = seededUuid(rnd);
    let t = start.getTime();
    let hasUnanswered = false;

    turns.forEach((turn, i) => {
      data.messages.push({
        id: seededUuid(rnd),
        conversationId,
        role: "user",
        content: turn.question,
        createdAt: new Date(t),
      });
      t += gaps[i].answer;
      const assistantId = seededUuid(rnd);
      data.messages.push({
        id: assistantId,
        conversationId,
        role: "assistant",
        content: turn.answer,
        sources: turn.sources.length > 0 ? turn.sources : null,
        answered: turn.answered,
        latencyMs: Math.min(gaps[i].answer, randInt(rnd, 900, 4200)),
        createdAt: new Date(t),
      });
      if (!turn.answered) {
        hasUnanswered = true;
        data.unanswered.push({
          id: seededUuid(rnd),
          messageId: assistantId,
          question: turn.question,
          reason: "no_context",
          status: rnd() < 0.35 ? "resolved" : "new",
          isGuestSeed: true,
          createdAt: new Date(t),
        });
      }
      if (i < turns.length - 1) t += gaps[i].next;
    });

    threadsById.set(conversationId, turns);
    data.conversations.push({
      id: conversationId,
      visitorId: `v-${hexId(rnd, 16)}`,
      locale: lang,
      pageUrl: `${site}/${lang}${pick(rnd, templates.pages)}`,
      origin: site,
      messageCount: turns.length * 2,
      hasLead: false,
      hasUnanswered,
      hasNegativeFeedback: false,
      isGuestSeed: true,
      createdAt: start,
      lastMessageAt: new Date(t),
    });
  }

  applyFeedback(rnd, data);
  addLeads(rnd, data, threadsById, { now, templates, courses });
  return data;
}

/** Ratings on 20–30% of answers, about 10% of them negative (each 👎 becomes an unanswered question). */
function applyFeedback(rnd: Random, data: GuestData) {
  const answered = data.messages.filter((m) => m.role === "assistant" && m.answered);
  const rated = shuffle(rnd, answered).slice(0, Math.round(answered.length * (0.21 + rnd() * 0.08)));
  const downCount = Math.max(1, Math.round(rated.length * (0.08 + rnd() * 0.04)));
  const byId = new Map(data.conversations.map((c) => [c.id, c]));

  rated.forEach((message, index) => {
    if (index >= downCount) {
      message.feedback = "up";
      return;
    }
    message.feedback = "down";
    const conversation = byId.get(message.conversationId)!;
    conversation.hasNegativeFeedback = true;
    conversation.hasUnanswered = true;
    const question = data.messages
      .filter((m) => m.conversationId === message.conversationId && m.role === "user" && m.createdAt! < message.createdAt!)
      .at(-1);
    data.unanswered.push({
      id: seededUuid(rnd),
      messageId: message.id,
      question: question?.content ?? message.content,
      reason: "negative_feedback",
      status: rnd() < 0.3 ? "resolved" : "new",
      isGuestSeed: true,
      createdAt: new Date(message.createdAt!.getTime() + randInt(rnd, 5, 60) * 1000),
    });
  });
}

/** ~10% of conversations end with a lead; the rest come from the site form (25–35 in total). */
function addLeads(
  rnd: Random,
  data: GuestData,
  threads: Map<string, PreparedTurn[]>,
  { now, templates, courses }: { now: Date; templates: GuestTemplates; courses: Course[] },
) {
  const chatCount = Math.round(data.conversations.length * (0.085 + rnd() * 0.03));
  const withForm = (id: string) => threads.get(id)!.some((t) => t.leadForm?.reason === "requested");
  const candidates = [
    ...shuffle(rnd, data.conversations.filter((c) => withForm(c.id!))),
    ...shuffle(rnd, data.conversations.filter((c) => !withForm(c.id!))),
  ].slice(0, chatCount);

  type Draft = { lang: Lang; createdAt: Date; conversationId: string | null; courseId: string | null };
  const drafts: Draft[] = candidates.map((c) => {
    c.hasLead = true;
    return {
      lang: c.locale as Lang,
      createdAt: new Date(c.lastMessageAt!.getTime() + randInt(rnd, 30, 240) * 1000),
      conversationId: c.id!,
      courseId: guessCourse(threads.get(c.id!)!, courses),
    };
  });

  const siteCount = Math.max(0, randInt(rnd, 25, 35) - drafts.length);
  for (let i = 0; i < siteCount; i++) {
    drafts.push({
      lang: rnd() < RU_SHARE ? "ru" : "en",
      createdAt: pickStartTime(rnd, now, 60_000),
      conversationId: null,
      courseId: courses.length > 0 && rnd() < 0.8 ? pick(rnd, courses).id : null,
    });
  }

  // Newest leads are still new, older ones are in progress or closed (≈30/40/30).
  drafts.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  drafts.forEach((draft, index) => {
    const share = index / drafts.length;
    const status = share < 0.3 ? "new" : share < 0.7 ? "in_progress" : "closed";
    const name = pick(rnd, templates.names[draft.lang]);
    const { contact, channel } = makeContact(rnd, name, templates);
    const note =
      status !== "new" && rnd() < 0.65 ? pick(rnd, templates.notes[status][draft.lang]) : null;
    data.leads.push({
      id: seededUuid(rnd),
      conversationId: draft.conversationId,
      name,
      contact,
      courseId: draft.courseId,
      preferredChannel: channel,
      comment: rnd() < 0.4 ? pick(rnd, templates.comments[draft.lang]) : null,
      status,
      managerNote: note,
      isGuestSeed: true,
      createdAt: draft.createdAt,
      updatedAt:
        status === "new"
          ? draft.createdAt
          : new Date(Math.min(now.getTime(), draft.createdAt.getTime() + randInt(rnd, 1, 72) * 3600_000)),
    });
  });
}
