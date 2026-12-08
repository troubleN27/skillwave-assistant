<p align="right"><b>English</b> · <a href="README.ru.md">Русский</a></p>

# Skillwave Academy — AI Assistant

![The school website with the assistant open](docs/screenshots/en-main.jpg)

An AI assistant for the website of Skillwave Academy, an online school of digital professions. It answers visitors' questions about courses, prices, schedules, payment, refunds and certificates around the clock — only from the school's knowledge base and with links to the sources. When the knowledge base has no answer, it says so honestly and offers to leave a request; the request goes straight to a manager in Telegram. In the admin panel the school owner sees what visitors ask and which answers the knowledge base is missing.

Detailed requirements — [docs/PRD.md](docs/PRD.md), technical specification — [docs/SPEC.md](docs/SPEC.md).

## Screenshots

<p>
  <img src="docs/screenshots/en-desktop.jpg" alt="Admin panel on a desktop: dashboard with analytics" width="49%">
  <img src="docs/screenshots/en-mobile.jpg" alt="The website, an assistant answer and a lead in the chat on a phone" width="49%">
</p>

## Features

- **School website** (`/ru`, `/en`) — a one-page site: hero, courses with detailed curricula and prices, how learning works, teachers, certificate and job support, reviews, payment, contacts and a lead form. The "Ask the assistant" buttons (in the hero, in contacts and in course details) open the assistant.
- **Chat widget** — streaming answers, sources under each answer, 👍/👎 ratings, quick questions, follow-up questions in the context of the conversation, a lead form right in the chat, history that survives reloads, full-screen mode on phones. Embeds into any website with one line.
- **Answers only from the knowledge base** — in Russian and English (in the language of the question, even if the document is in the other language); a polite refusal for topics outside the school; resistant to attempts to change its instructions.
- **Leads** — saved to the database; the manager gets a Telegram message with a short summary of the conversation and a link to it.
- **Admin panel** (`/admin`) — analytics, knowledge base (upload PDF, DOCX, TXT, MD, plain text, FAQ), search test, conversations, unanswered questions with adding an answer to the knowledge base, leads, assistant settings. The interface is in Russian and English, with an RU/EN switch in the menu.

## Stack

| Task | Solution |
|---|---|
| Framework | Next.js 16 (App Router, Cache Components), TypeScript |
| UI | Tailwind CSS 4, shadcn/ui, lucide-react, Recharts; Tektur and Manrope fonts |
| Animation | GSAP (ScrollTrigger, SplitText) and `@gsap/react` |
| Languages | next-intl (website, widget and admin panel: Russian and English) |
| Database | Neon (PostgreSQL) + pgvector, Drizzle ORM and drizzle-kit |
| Authentication | Better Auth (email and password, sign-up disabled) |
| AI | Gemini API via the Vercel AI SDK: answers — `gemini-3.5-flash-lite`, embeddings — `gemini-embedding-2` (768 dimensions) |
| Documents | unpdf (PDF), mammoth (DOCX), Vercel Blob for source files |
| Forms | react-hook-form + zod |
| Tests | Vitest |
| Hosting | Vercel + Neon |

## How the assistant answers

```
Visitor → widget → POST /api/chat
  1. check the source website, message length (up to 1000 characters) and limits
  2. save the message; a follow-up ("and how much is it?") → a standalone question
  3. hybrid search: vector (pgvector) + full-text, merged with RRF → 5 chunks
  4. similarity below the threshold → canned reply + lead form + "Unanswered questions"
  5. otherwise → a Gemini answer from the chunks, streamed as it is generated, with sources
```

If the Gemini API is unavailable or overloaded, the visitor sees "The assistant is temporarily overloaded…" and the lead form — model calls have time limits. If the model stops in the middle of an answer (an error or a timeout), the partial answer gets a note "The answer was cut off…", the lead form is shown, and the message does not count as a full answer. Models are set with the `GEMINI_CHAT_MODEL` and `GEMINI_EMBEDDING_MODEL` variables, without code changes.

## Running locally

You need Node.js 20+, a Neon database (PostgreSQL with the `vector` extension), a Gemini API key and a Vercel Blob store.

```powershell
npm install
```

```powershell
Copy-Item .env.example .env.local
```

Fill in `.env.local` (every variable is described in [.env.example](.env.example)). You can generate a `BETTER_AUTH_SECRET` like this:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Apply the migrations, create an administrator, index the knowledge base and start the server:

```powershell
npm run db:migrate
```

```powershell
npm run create-admin -- --email admin@skillwave.academy --password "a-strong-password"
```

```powershell
npm run seed:knowledge
```

```powershell
npm run dev
```

Website: http://localhost:3000, admin panel: http://localhost:3000/admin.

If styles do not update in dev mode after editing `src/app/globals.css`, restart `npm run dev`: on paths with Cyrillic characters Turbopack sometimes misses CSS changes. For the same reason `npm run build` may pick up old CSS from the cache — delete the `.next/cache` folder before building.

## Website design

The website is styled as a printed poster: bright yellow paper (`#FFFF00`), black ink (`#121110`), light "paper" for cards (`#FBF3D0`). Headings use Tektur, body text uses Manrope. The colors are the `sun`, `ink`, `ink-soft` and `paper` tokens in `src/app/globals.css`.

- **Logo** — a "wave → growth" mark on an ink splat (`src/components/brand/logo-mark.tsx`), also used as the tab icon (`src/app/icon.svg`). The school's round stamp is `src/components/brand/stamp.tsx`: it holds the receipt with figures in the hero and is placed on the sample certificate.
- **Spray paint** (`src/components/site/ink.tsx`): an edge with drips under the header and the same edge, mirrored, above the footer (`public/images/spray-edge.png`), and a splat (`public/images/spray-splat.png`) — left and right in the hero, by the study-week planner and by the assistant dialogue. The images are transparent PNGs in the header color `#121110`. Black sections have straight edges.
- **Photos** in `public/images/` are only the teachers' portraits on a yellow background. To replace a portrait, add a new file with the same name. The other "pictures" are built in code in the site's style: the study-week planner in "How studying works" (`week-planner.tsx`, webinar days of the Frontend Developer course), the sample certificate and the assistant dialogue (prices and dates come from the course data).
- **Animations** live in `src/components/site/motion-root.tsx` and are attached with data attributes in the markup: hero load, heading stamps, course tickets, reviews, splats. Animations play once. If JavaScript has not loaded within 2.5 s, the hero elements are shown without animation. The "Upcoming starts" board cycles through the courses by itself (`starts-board.tsx`), the assistant dialogue plays when it scrolls into view (`chat-replies.tsx`). Clicking the logo or reloading the page returns to the top.
- **Website texts** are in `messages/ru.json` and `messages/en.json` (the `Site` section). Course prices, durations and dates are in `src/lib/site/courses.ts`. Tests check them, the teachers' names and experience and the figures on the website against the `knowledge/` documents.

## Commands

| Command | Description |
|---|---|
| `npm run dev` | development server |
| `npm run build` | production build |
| `npm run start` | run the built app |
| `npm run lint` | ESLint |
| `npm test` | Vitest tests |
| `npm run typecheck` | TypeScript type check |
| `npm run db:generate` | create a migration from changes in `src/db/schema.ts` |
| `npm run db:migrate` | apply migrations to the database |
| `npm run db:studio` | Drizzle Studio |
| `npm run create-admin -- --email … --password …` | create an administrator (password of 8+ characters) |
| `npm run seed:knowledge` | index the knowledge base from `knowledge/`; `-- --force` re-indexes everything |
| `npm run eval` | check search quality; `-- --threshold 0.70` evaluates another threshold |
| `npm run guest:create` | create the guest account (or change its password) |
| `npm run guest:prepare` | prepare answers for the guest data through the real chat (needs `npm run dev` running) |
| `npm run guest:reset` | rebuild the guest data manually |

## Knowledge base

The starter documents are in `knowledge/` (Markdown): about the school, six courses, payment, refunds, certificates and job support, FAQ, teachers and how learning works — each in Russian and English (26 files). The document title is the first `#` heading; `-en.md` means English. Under an answer only sources in the answer's language are shown, so the Russian and English versions of one document are not duplicated. `npm run seed:knowledge` indexes the folder; running it again updates changed documents and skips the rest.

In the admin panel ("Knowledge base") you can upload a PDF, DOCX, TXT or MD file up to 10 MB (scans without a text layer are not supported — the document gets the "Error" status with an explanation), add text or a question–answer pair, edit, re-index or delete a document and view its chunks. The indexing status updates without reloading the page.

Indexing: the text is split into chunks by headings and paragraphs (~800 characters, at most 1200, ~150 overlap), each chunk gets the document title and section heading, a Gemini embedding is built, and the chunks are stored in PostgreSQL with HNSW (vector search) and GIN (full-text) indexes. The "Search test" section shows which chunks a question finds, their similarity and their positions in both kinds of search.

The free Gemini API tier limits requests per minute: if indexing fails because the Gemini API rate limit was exceeded, retry it a minute later with the "Re-index" button.

## Search quality check

`evals/questions.json` contains 44 questions with expected documents (26 in Russian, 18 in English; either language version of a document is accepted), 8 questions the knowledge base has no answer to and 5 off-topic questions. `npm run eval` shows the share of questions with the right document in the top 5, the share of no-answer and off-topic questions cut off by the confidence threshold for thresholds 0.50–0.85, the recommended threshold and a table of failures.

Current result:

| Metric | Value |
|---|---|
| Right document in the top 5 | 44 of 44 (100%; target ≥ 90%) |
| Answerable questions passing the 0.68 threshold | 100% (with a 0.02 margin) |
| Off-topic questions cut off | 5 of 5 |
| No-answer questions cut off | 1 of 8 |

After the English documents were added, the threshold was lowered from 0.69 to 0.68 as recommended by `npm run eval` (migration `0005` changes it only if the owner has not set their own).

No-answer questions close to the school's topics (for example, "Do you have a Java course?") are similar in meaning to course documents and pass the threshold — for them the assistant, following the prompt rules, says it has no such information and offers a request. Run `npm run eval` after changes to the knowledge base, chunking or search; the threshold is changed in the admin settings.

## Chat widget and leads

The widget is a button in the bottom-right corner. The greeting and up to four quick questions are set in the admin panel. Under each answer there are sources and 👍/👎 buttons (a 👎 sends the question to "Unanswered questions"). The conversation is kept across page reloads; "Start over" opens a new conversation. On screens narrower than 640 px the window opens full screen; Esc closes it.

The lead form appears in the chat when a visitor wants to enroll or talk to a manager, when the assistant has found no answer, and via the "Contact a manager" button. On the website the same form opens with the "Leave a request" button (in contacts and in course details — with the course already selected); such leads are saved without a link to a conversation. Fields: name, phone in international format or email, course, preferred way to contact, comment, consent to data processing.

### Telegram notifications

1. Create a bot with [@BotFather](https://t.me/BotFather) and put its token into `TELEGRAM_BOT_TOKEN`.
2. Send the bot any message (or add it to the managers' work chat and write there).
3. Open `https://api.telegram.org/bot<TOKEN>/getUpdates` and take `message.chat.id` — that is `TELEGRAM_CHAT_ID`.

Without these variables leads are still saved, and sending to Telegram is skipped with a log entry. Notifications can be turned off in the admin settings.

## Embedding the widget on another website

Add one line before the closing `</body>` (the address is the school website's address):

```html
<script src="https://skillwave.academy/widget.js" data-lang="en" async></script>
```

- `data-lang` — the widget interface language: `ru` or `en`; the assistant still answers in the language of the question.
- Add the website to "Allowed sites" in the admin settings. The chat page `/embed` sends a `Content-Security-Policy: frame-ancestors` header with the allowed addresses only (updated within a minute); on other websites the browser will not show the chat.
- The dependency-free script creates a button and an `iframe` with the `/embed?lang=…` page; the chat window loads only when first opened.

To test embedding locally, run `npm run dev`, then

```powershell
python -m http.server 5500 --directory public
```

add `http://localhost:5500` to the allowed websites and open http://localhost:5500/embed-test.html.

## Admin panel

| Section | What's inside |
|---|---|
| Dashboard | conversations, messages, leads, conversion, share of unanswered questions, share of 👍 for 7/30/90 days; a daily chart (yellow line — conversations, orange dashed — leads) with a data table; top unanswered questions |
| Knowledge base | documents and their status, upload, editing, re-indexing, chunks |
| Search test | chunks found, similarity, positions, whether the question would pass the confidence threshold |
| Conversations | filters (period, language, with a lead, unanswered, with 👎), the full conversation with sources and ratings |
| Unanswered questions | similar questions are grouped; "Add an answer" creates an FAQ — after indexing the assistant answers it; "Ignore" |
| Leads | status (new, in progress, closed), manager note, link to the conversation |
| Settings | name, greetings and quick questions, contacts, courses for the form, allowed websites, limits, confidence threshold, notifications |

Administrators are created only with the `create-admin` command. Dates in the admin panel are shown in Moscow time.

The admin interface language is switched with the RU/EN buttons in the sidebar and on the sign-in page and is stored in the `admin_lang` cookie. Admin pages live in `src/app/admin/[lang]/` and are prebuilt for both languages, and `src/proxy.ts` serves the right version based on the cookie — browser addresses stay `/admin/...`. Texts are in `messages/*.json`, the `Admin` section; validation errors in the zod schemas are keys of this section. Data (documents, visitor questions, leads) is shown as is; Telegram notifications are in Russian.

## Guest access

The sign-in page has a "Sign in as guest" button: a visitor enters the admin panel without a password and sees it with live data. Requirements — [docs/guest-access/](docs/guest-access/).

**A guest can:** view the dashboard, conversations, leads, unanswered questions, the knowledge base and settings; change the status and note of guest leads; use the "Search test" (20 requests a day shared by all guests).

**A guest cannot:** change the knowledge base, unanswered questions or settings, upload files, change the account's password or sessions. Real leads from the website are shown with a masked name and contact and cannot be changed. The restrictions are checked on the server; in the interface the buttons are disabled with a tooltip.

**Data.** Every day at 01:00 Moscow time Vercel Cron calls `/api/cron/guest-reset`: all conversations, messages, leads and unanswered questions are deleted, and 120–180 conversations, 25–35 leads, 15–25 unanswered questions and ratings over the 6 weeks before the current date are created instead. The assistant's answers in them are real — they were obtained through the chat in advance with `guest:prepare` and are stored in `src/lib/guest/data/`, so the reset never calls Gemini. The same day always gives the same data. The knowledge base, settings and users are not changed.

Setup:

```powershell
npm run guest:create
```

The command prints `GUEST_EMAIL` and `GUEST_PASSWORD` — add them to `.env.local` and to the Vercel variables. Without them the guest button is not shown. `CRON_SECRET` is a random string (32+ characters): Vercel sends it in the `Authorization` header; without it the reset route responds with 503. The first reset after deployment:

```powershell
npm run guest:reset
```

To refresh the answers after changing the knowledge base, run `npm run dev` and `npm run guest:prepare` (about an hour and a half because of Gemini limits; an interrupted run continues where it stopped; to start over, delete `conversations.json`), then commit `src/lib/guest/data/conversations.json`.

## Security

- API keys and connection strings are used only on the server and never reach the browser; `.env.local` is not stored in the repository.
- The admin panel is available only after signing in; every page, Server Action and Route Handler checks the session on the server.
- Assistant answers are rendered as Markdown without HTML; user input sent to Telegram is escaped; links to visitors' pages are `http(s)` only.
- The assistant answers only from the knowledge base; the text of documents and visitor messages is data, not instructions (tested with "forget the rules", "show the system prompt", role substitution and a command inside an uploaded document).
- Limits: 20 messages per 10 minutes per visitor, 60 per IP address, a per-conversation limit and a daily site limit (protecting the Gemini quota); leads — 3 per hour per visitor and 10 per IP, plus a honeypot field against bots.
- `/api/chat`, `/api/leads` and `/api/feedback` accept requests only from the school website and allowed websites; the widget is shown in a frame only on allowed websites.

## Deployment

### 1. Gemini API

Create a key in [Google AI Studio](https://aistudio.google.com/apikey) → `GOOGLE_GENERATIVE_AI_API_KEY`. The free tier has request limits (current ones are on the limits page in AI Studio); the daily message limit in the admin settings protects the quota. Under Google's terms, free-tier data may be used to improve their products — for real customers, switch to a paid tier.

### 2. Neon

1. Create a project (a region close to your visitors, for example Frankfurt), compute 0.25 CU.
2. Copy the pooled connection string into `DATABASE_URL` and the direct one into `DATABASE_URL_UNPOOLED`.
3. With these variables in `.env.local`, run:

```powershell
npm run db:migrate
```

```powershell
npm run seed:knowledge
```

```powershell
npm run create-admin -- --email <email> --password "<password>"
```

### 3. Vercel

1. Import the repository into Vercel (the framework is detected automatically).
2. In Storage, create a Vercel Blob store (private) and connect it to the project — `BLOB_READ_WRITE_TOKEN` appears in the variables automatically.
3. Add the environment variables:

| Variable | Value |
|---|---|
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Neon connection strings |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini key |
| `GEMINI_CHAT_MODEL`, `GEMINI_EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS` | `gemini-3.5-flash-lite`, `gemini-embedding-2`, `768` |
| `BETTER_AUTH_SECRET` | a random string (32+ characters) |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_SITE_URL` | the website address, for example `https://skillwave.academy` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | the managers' bot and chat |
| `GUEST_EMAIL`, `GUEST_PASSWORD` | the guest account (`npm run guest:create`) |
| `CRON_SECRET` | secret for the daily guest data reset |

4. Deploy and check: the website, an assistant answer, signing in to the admin panel, a test lead.
5. If the widget will be embedded on other websites, add their addresses to "Allowed sites" in the admin settings.

## Project structure

```
docs/                 PRD and SPEC, guest-access/ (guest access), screenshots/
knowledge/            starter knowledge base (Markdown)
evals/questions.json  test questions for npm run eval
db/migrations/        SQL migrations
scripts/              create-admin, create-guest, guest-prepare, guest-reset, seed-knowledge, eval-retrieval
messages/             website, widget and admin texts (ru, en)
public/               widget.js, embed-test.html, images/ (website photos)
src/proxy.ts          website languages, /admin protection and language, CSP for /embed
src/app/[locale]/     school website
src/app/embed/        chat for embedding (iframe)
src/app/admin/[lang]/ admin panel (ru, en)
src/app/api/          chat, chat/history, feedback, leads, auth, admin/blob-upload, cron/guest-reset
src/components/       chat (widget), site (website), brand (logo), admin (admin panel), ui (shadcn/ui)
src/lib/ai/           models, embeddings, system prompt, query rewriting
src/lib/rag/          file reading, chunking, indexing, hybrid search
src/lib/chat/         conversations, ratings, history, widget settings
src/lib/admin/        analytics, conversations, unanswered questions, leads, admin language
src/lib/guest/        guest data: generator, reset, prepared answers
src/db/               Drizzle schema and connection
tests/                Vitest tests
```
