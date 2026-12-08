import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------- Mocks: Next.js runtime, auth, database and side effects ---------- */

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));

const getSession = vi.fn();
const signInEmail = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession, signInEmail } } }));

// Any real database access from a rejected action fails the test.
vi.mock("@/db", () => ({
  db: new Proxy(
    {},
    {
      get(_target, prop) {
        throw new Error(`database touched: ${String(prop)}`);
      },
    },
  ),
}));

vi.mock("@/lib/admin/action-result", () => ({
  failure: async (key: string) => ({ ok: false, error: key }),
  invalid: async () => ({ ok: false, error: "invalid" }),
}));

const incrementCounter = vi.fn();
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  incrementCounter,
}));

const retrieve = vi.fn();
vi.mock("@/lib/rag/retrieve", () => ({ retrieve }));
vi.mock("@/lib/settings", () => ({ getMinSimilarity: async () => 0.68 }));
vi.mock("@/lib/ai/embeddings", () => ({ describeEmbeddingError: () => "embedding error" }));
vi.mock("@/lib/rag/ingest", () => ({ indexDocument: vi.fn() }));
vi.mock("@/lib/rag/documents", () => ({
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  updateDocument: vi.fn(),
  listDocumentChunks: vi.fn(async () => []),
}));
const updateLead = vi.fn<(...args: unknown[]) => Promise<boolean>>(async () => true);
vi.mock("@/lib/admin/leads", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/leads")>()),
  updateLead,
}));
vi.mock("@/lib/admin/unanswered", () => ({ setUnansweredStatus: vi.fn() }));
vi.mock("@/lib/chat/widget-config", () => ({ SETTINGS_CACHE_TAG: "settings" }));

const knowledge = await import("@/app/admin/[lang]/(panel)/knowledge/actions");
const unanswered = await import("@/app/admin/[lang]/(panel)/unanswered/actions");
const settingsActions = await import("@/app/admin/[lang]/(panel)/settings/actions");
const leads = await import("@/app/admin/[lang]/(panel)/leads/actions");
const searchTest = await import("@/app/admin/[lang]/(panel)/search-test/actions");
const login = await import("@/app/admin/[lang]/login/actions");
const { guestSearchKey, GUEST_SEARCH_LIMIT, GUEST_LOGIN_LIMIT } = await import("@/lib/guest");
const { GUEST_ALLOWED_PATHS } = await import("@/lib/auth-config");
const { maskContact, maskName, leadForViewer } = await import("@/lib/admin/leads");

const DOC_ID = "6f1c2a3e-1b2c-4d5e-8f90-123456789abc";
const sessionFor = (role: "admin" | "guest") => ({
  user: { id: "u1", name: "User", email: "u@example.com", role },
  session: { id: "s1" },
});

/** Every action a guest must not run (SPEC §3), with valid-looking arguments. */
const restrictedActions: [string, () => Promise<unknown>][] = [
  ["createTextDocument", () => knowledge.createTextDocumentAction({ title: "Doc", content: "x".repeat(30), language: "ru" })],
  ["createFaqDocument", () => knowledge.createFaqDocumentAction({ question: "Question?", answer: "Answer.", language: "ru" })],
  ["createFileDocument", () => knowledge.createFileDocumentAction({})],
  ["updateTextDocument", () => knowledge.updateTextDocumentAction(DOC_ID, {})],
  ["reindexDocument", () => knowledge.reindexDocumentAction(DOC_ID)],
  ["deleteDocument", () => knowledge.deleteDocumentAction(DOC_ID)],
  ["answerWithFaq", () => unanswered.answerWithFaqAction([DOC_ID], { question: "Question?", answer: "Answer.", language: "ru" })],
  ["setUnansweredStatus", () => unanswered.setUnansweredStatusAction([DOC_ID], "ignored")],
  ["saveSettings", () => settingsActions.saveSettingsAction({})],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("guest restrictions", () => {
  it.each(restrictedActions)("%s rejects the guest before touching the database", async (_name, run) => {
    getSession.mockResolvedValue(sessionFor("guest"));
    await expect(run()).rejects.toMatchObject({ code: "GUEST_FORBIDDEN" });
  });

  it("lets an administrator through (reaches validation)", async () => {
    getSession.mockResolvedValue(sessionFor("admin"));
    await expect(settingsActions.saveSettingsAction({})).resolves.toEqual({ ok: false, error: "invalid" });
  });

  it("redirects to the login page without a session", async () => {
    getSession.mockResolvedValue(null);
    await expect(knowledge.deleteDocumentAction(DOC_ID)).rejects.toThrow("REDIRECT /admin/login");
  });

  it("allows guests to read chunks and update guest-mode leads only", async () => {
    getSession.mockResolvedValue(sessionFor("guest"));
    await expect(knowledge.getDocumentChunksAction(DOC_ID)).resolves.toEqual([]);
    await expect(leads.updateLeadAction({ id: DOC_ID, status: "closed" })).resolves.toEqual({ ok: true });
    expect(updateLead.mock.calls[0][3]).toEqual({ seedOnly: true });
  });

  it("rejects a guest changing a real lead", async () => {
    getSession.mockResolvedValue(sessionFor("guest"));
    updateLead.mockResolvedValueOnce(false);
    await expect(leads.updateLeadAction({ id: DOC_ID, status: "closed" })).rejects.toMatchObject({
      code: "GUEST_FORBIDDEN",
    });
  });

  it("lets an administrator change any lead", async () => {
    getSession.mockResolvedValue(sessionFor("admin"));
    await expect(leads.updateLeadAction({ id: DOC_ID, status: "closed" })).resolves.toEqual({ ok: true });
    expect(updateLead.mock.calls[0][3]).toEqual({ seedOnly: false });
  });

  it("allows guests only the session endpoints of Better Auth", () => {
    expect([...GUEST_ALLOWED_PATHS].sort()).toEqual(["/get-session", "/sign-in/email", "/sign-out"]);
    for (const path of ["/change-password", "/list-sessions", "/list-accounts", "/revoke-sessions", "/update-user"]) {
      expect(GUEST_ALLOWED_PATHS.has(path)).toBe(false);
    }
  });
});

describe("real leads shown to a guest", () => {
  const real = {
    name: "Мария Иванова",
    contact: "+7 912 345-67-34",
    comment: "Позвоните вечером",
    managerNote: "Перезвонить",
    isGuestSeed: false,
  };

  it("masks names, phones and emails", () => {
    expect(maskName("Мария Иванова")).toBe("М*** И***");
    expect(maskContact("+7 912 345-67-34")).toBe("+7 9** ***-**-34");
    expect(maskContact("anna@mail.ru")).toBe("a***@mail.ru");
    expect(maskContact("@tg")).toBe("***");
  });

  it("hides personal data of real leads from guests only", () => {
    expect(leadForViewer(real, true)).toMatchObject({
      name: "М*** И***",
      contact: "+7 9** ***-**-34",
      comment: null,
      managerNote: null,
      masked: true,
    });
    expect(leadForViewer(real, false)).toMatchObject({ ...real, masked: false });
    expect(leadForViewer({ ...real, isGuestSeed: true }, true)).toMatchObject({ name: real.name, masked: false });
  });
});

describe("guest search test limit", () => {
  const empty = { chunks: [], maxSimilarity: 0, confident: false };

  it("counts guest searches per day and stops after the limit", async () => {
    getSession.mockResolvedValue(sessionFor("guest"));
    retrieve.mockResolvedValue(empty);

    incrementCounter.mockResolvedValueOnce(GUEST_SEARCH_LIMIT);
    await expect(searchTest.runSearchTestAction({ question: "Сколько стоит курс?" })).resolves.toMatchObject({ ok: true });
    expect(incrementCounter.mock.calls[0][1]).toBe(guestSearchKey());

    incrementCounter.mockResolvedValueOnce(GUEST_SEARCH_LIMIT + 1);
    await expect(searchTest.runSearchTestAction({ question: "Сколько стоит курс?" })).resolves.toEqual({
      ok: false,
      error: "guestSearchLimit",
    });
    expect(retrieve).toHaveBeenCalledOnce();
  });

  it("does not limit administrators", async () => {
    getSession.mockResolvedValue(sessionFor("admin"));
    retrieve.mockResolvedValue(empty);
    await expect(searchTest.runSearchTestAction({ question: "Сколько стоит курс?" })).resolves.toMatchObject({ ok: true });
    expect(incrementCounter).not.toHaveBeenCalled();
  });

  it("uses one key per UTC day", () => {
    expect(guestSearchKey(new Date("2026-12-07T23:59:00Z"))).toBe("guest-search:2026-12-07");
    expect(guestSearchKey(new Date("2026-12-08T00:01:00Z"))).toBe("guest-search:2026-12-08");
  });
});

describe("guest sign-in", () => {
  it("is unavailable without credentials in env", async () => {
    vi.stubEnv("GUEST_EMAIL", "");
    vi.stubEnv("GUEST_PASSWORD", "");
    await expect(login.signInAsGuestAction()).resolves.toEqual({ ok: false, error: "guestUnavailable" });
    expect(signInEmail).not.toHaveBeenCalled();
  });

  it("signs in on the server and limits attempts per IP", async () => {
    vi.stubEnv("GUEST_EMAIL", "guest@skillwave.local");
    vi.stubEnv("GUEST_PASSWORD", "server-side-secret");

    incrementCounter.mockResolvedValueOnce(1);
    await expect(login.signInAsGuestAction()).resolves.toEqual({ ok: true });
    expect(incrementCounter.mock.calls[0][1]).toBe("guest-login:203.0.113.7");
    expect(signInEmail).toHaveBeenCalledWith(
      expect.objectContaining({ body: { email: "guest@skillwave.local", password: "server-side-secret" } }),
    );

    incrementCounter.mockResolvedValueOnce(GUEST_LOGIN_LIMIT + 1);
    await expect(login.signInAsGuestAction()).resolves.toEqual({ ok: false, error: "guestLoginLimit" });
    expect(signInEmail).toHaveBeenCalledOnce();
  });
});
