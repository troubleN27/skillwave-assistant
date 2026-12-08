import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import prepared from "@/lib/guest/data/conversations.json";
import templates from "@/lib/guest/data/templates.json";
import { buildGuestData, GUEST_DAYS, type PreparedConversation } from "@/lib/guest/seed";

const { resetGuestData } = vi.hoisted(() => ({
  resetGuestData: vi.fn(async () => ({ conversations: 1, messages: 2, leads: 0, unanswered: 0 })),
}));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/guest/reset", () => ({ resetGuestData }));

const courses = [
  { id: "frontend", name_ru: "Frontend-разработчик", name_en: "Frontend Developer" },
  { id: "ux-ui", name_ru: "UX/UI-дизайнер", name_en: "UX/UI Designer" },
  { id: "python", name_ru: "Python-разработчик", name_en: "Python Developer" },
  { id: "data-analyst", name_ru: "Аналитик данных", name_en: "Data Analyst" },
];
const DAY_MS = 24 * 60 * 60 * 1000;

const build = (now: Date) =>
  buildGuestData({
    now,
    prepared: prepared as PreparedConversation[],
    templates,
    courses,
    siteUrl: "https://school.example.com",
  });

// Ten different days: weekdays, weekends, month and year boundaries, different hours.
const DATES = [
  "2026-01-01T00:30:00Z",
  "2026-02-14T09:00:00Z",
  "2026-03-31T21:59:00Z",
  "2026-05-09T12:00:00Z",
  "2026-06-15T06:45:00Z",
  "2026-08-22T18:10:00Z",
  "2026-09-01T03:00:00Z",
  "2026-10-31T15:30:00Z",
  "2026-12-08T10:00:00Z",
  "2026-12-31T23:59:00Z",
].map((d) => new Date(d));

describe("guest data generator", () => {
  it("has enough prepared conversations, some without an answer", () => {
    expect(prepared.length).toBeGreaterThanOrEqual(80);
    expect(prepared.some((c) => c.turns.some((t) => !t.answered))).toBe(true);
    expect(prepared.some((c) => c.turns.some((t) => t.leadForm?.reason === "requested"))).toBe(true);
  });

  it("is deterministic for a day and differs between days", () => {
    const now = DATES[3];
    expect(build(now)).toEqual(build(new Date(now.getTime() + 60_000)));
    expect(build(DATES[4]).conversations[0].id).not.toBe(build(now).conversations[0].id);
  });

  it.each(DATES)("matches the guest-mode profile for %s", (now) => {
    const data = build(now);
    const from = now.getTime() - GUEST_DAYS * DAY_MS;
    const times = [
      ...data.conversations.flatMap((c) => [c.createdAt!, c.lastMessageAt!]),
      ...data.messages.map((m) => m.createdAt!),
      ...data.leads.flatMap((l) => [l.createdAt!, l.updatedAt!]),
      ...data.unanswered.map((u) => u.createdAt!),
    ].map((d) => d.getTime());
    expect(Math.min(...times)).toBeGreaterThanOrEqual(from);
    expect(Math.max(...times)).toBeLessThanOrEqual(now.getTime());

    const total = data.conversations.length;
    expect(total).toBeGreaterThanOrEqual(120);
    expect(total).toBeLessThanOrEqual(180);
    for (const c of data.conversations) {
      const count = data.messages.filter((m) => m.conversationId === c.id).length;
      expect(count).toBe(c.messageCount);
      expect(count).toBeGreaterThanOrEqual(2);
      expect(count).toBeLessThanOrEqual(8);
    }

    const withLead = data.conversations.filter((c) => c.hasLead).length / total;
    expect(withLead).toBeGreaterThanOrEqual(0.07);
    expect(withLead).toBeLessThanOrEqual(0.13);
    expect(data.leads.length).toBeGreaterThanOrEqual(25);
    expect(data.leads.length).toBeLessThanOrEqual(35);
    const siteLeads = data.leads.filter((l) => l.conversationId === null);
    expect(siteLeads.length).toBeGreaterThan(0);
    const ids = new Set(data.conversations.map((c) => c.id));
    for (const lead of data.leads.filter((l) => l.conversationId !== null)) {
      expect(ids.has(lead.conversationId!)).toBe(true);
    }
    expect(new Set(data.leads.map((l) => l.status))).toEqual(new Set(["new", "in_progress", "closed"]));

    expect(data.unanswered.length).toBeGreaterThanOrEqual(15);
    expect(data.unanswered.length).toBeLessThanOrEqual(25);

    const answers = data.messages.filter((m) => m.role === "assistant" && m.answered);
    const rated = answers.filter((m) => m.feedback).length / answers.length;
    expect(rated).toBeGreaterThanOrEqual(0.2);
    expect(rated).toBeLessThanOrEqual(0.3);

    const ru = data.conversations.filter((c) => c.locale === "ru").length / total;
    expect(ru).toBeGreaterThanOrEqual(0.6);
    expect(ru).toBeLessThanOrEqual(0.8);

    const rows = [...data.conversations, ...data.leads, ...data.unanswered];
    expect(rows.every((r) => r.isGuestSeed === true)).toBe(true);
  });

  it("shows activity today", () => {
    const now = new Date("2026-12-08T15:00:00Z");
    const today = build(now).conversations.filter((c) => now.getTime() - c.createdAt!.getTime() < 15 * 3600_000);
    expect(today.length).toBeGreaterThan(0);
  });
});

describe("guest reset", () => {
  /** Every project file reachable from `entry` through static imports. */
  function importGraph(entry: string): { files: string[]; packages: string[] } {
    const root = path.resolve("src");
    const files = new Set<string>();
    const packages = new Set<string>();
    const resolve = (from: string, spec: string) => {
      const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : path.resolve(path.dirname(from), spec);
      return [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(
        (p) => existsSync(p) && /\.(ts|tsx|json)$/.test(p),
      );
    };
    const visit = (file: string) => {
      if (files.has(file)) return;
      files.add(file);
      if (file.endsWith(".json")) return;
      const source = readFileSync(file, "utf8");
      for (const [, spec] of source.matchAll(/(?:import|export)[^"']*?from\s+["']([^"']+)["']/g)) {
        if (spec.startsWith(".") || spec.startsWith("@/")) {
          const target = resolve(file, spec);
          if (target) visit(target);
        } else {
          packages.add(spec);
        }
      }
    };
    visit(path.resolve(entry));
    return { files: [...files].map((f) => path.relative(root, f).replaceAll("\\", "/")), packages: [...packages] };
  }

  it("never loads the AI modules", () => {
    const { files, packages } = importGraph("src/lib/guest/reset.ts");
    expect(files).toContain("lib/guest/seed.ts");
    expect(files.filter((f) => f.startsWith("lib/ai/"))).toEqual([]);
    expect(packages.filter((p) => p === "ai" || p.startsWith("@ai-sdk/"))).toEqual([]);
  });
});

describe("guest reset cron route", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetGuestData.mockClear();
  });

  const call = async (authorization?: string) => {
    const { GET } = await import("@/app/api/cron/guest-reset/route");
    const headers = authorization ? { authorization } : undefined;
    return GET(new Request("http://localhost/api/cron/guest-reset", { headers }));
  };

  it("rejects requests without the right token", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect((await call("s3cret-value")).status).toBe(401);
    expect(resetGuestData).not.toHaveBeenCalled();
  });

  it("is disabled without CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("Bearer ")).status).toBe(503);
    expect(resetGuestData).not.toHaveBeenCalled();
  });

  it("resets the data with the right token", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    const response = await call("Bearer s3cret-value");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, conversations: 1 });
    expect(resetGuestData).toHaveBeenCalledOnce();
  });
});
