# dreamdevKrickbuzz (Krikbuzz Live) — Real-Time Cricket Match Centre with AI

A mobile-first, real-time cricket match centre engineered for sub-second live updates, gapless reconnect catch-up, over-by-over predictions, moderated fan chat, and strictly DB-grounded AI commentary and Q&A.

---

## Feature Checklist

- **M1 — Auth & Server-Enforced RBAC:** Email/password signup (`scrypt` salted hashes) & login issuing HS256 Bearer JWTs (`apps/api/src/auth/`). Server-authoritative `fan` and `admin` roles; `POST /api/matches/:id/simulate` is strictly admin-only.
- **M2 — Live Feed, Scorecard Engine & Demo Simulator:** Pure deterministic cricket scoring engine (`packages/shared/src/scorecard.ts`) calculating legal-ball overs, wides/no-balls/byes/leg-byes, CRR/RRR, batter/bowler figures, and fall of wickets. Built-in `MatchSimulator` drives `demo` (`IND vs AUS`) every `<= 3s` forever.
- **M3 — Sub-Second WebSocket Fan-Out & Gapless Catch-Up:** `/ws?matchId=<id>&since=<seq>` replays missed deliveries in strict `seq ASC` order, buffers concurrent live deliveries during replay, and promotes to live fan-out (`< 1s` across 50+ concurrent clients).
- **M4 — Over Predictions & Live Leaderboard:** Predict next-over bucket (`0-5`, `6-10`, `11+`), locked on the first delivery of the over, 1 prediction per fan per over, auto-scored (`10` exact, `3` adjacent, `0` opposite) on over completion with live WebSocket leaderboard broadcasts.
- **M5 — Fan Chat, Rate Limit & AI Moderation:** Realtime room chat with sliding-window rate limit (`5` messages / `10s` → HTTP `429` + `Retry-After`) and hybrid deterministic + AI moderation blocking abuse (`HTTP 422`).
- **M6 — Grounded AI Commentary & "Ask the Match":** Non-blocking async 1-line commentary from single-ball data only; `"Ask the Match"` builds verified `MatchFacts` from DB deliveries, verifies numeric outputs, and explicitly refuses unanswerable questions.
- **M7 — Broadcast Mobile-First Web Client:** Responsive dark stadium UI (`apps/web`), `tabular-nums` live scoreboard, ball-by-ball commentary + full scorecard, keyboard/screen-reader accessibility (`aria-live`), loading/empty/error states.
- **G1 — Multi-Instance WS Scaling:** `EventPubSub` (`RedisEventPubSub` via `ioredis` + `LocalEventPubSub`) replicating match events across 2+ API/WS instances.
- **G2 — AI Innings Summary:** Grounded 3-highlight summary persisted and broadcast automatically when an innings ends.
- **Bonus:** Offline Scorecard PWA (`manifest.webmanifest` + Service Worker + `localStorage` snapshot), opt-in Wicket Push/Browser Notifications, and Voice `"Ask the Match"` (Web Speech API).

---

## Tech Stack

- **Monorepo:** npm workspaces (`packages/shared`, `apps/api`, `apps/web`)
- **Backend:** Node.js 22, TypeScript, Express, `ws`, `pg`, `ioredis`, `zod`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4
- **Database & Pub/Sub:** PostgreSQL 16 + Redis 7 (`docker-compose.yml`)
- **Testing:** Vitest + Supertest + `ws`

---

## Strict `.env` Configuration (No Hardcoded Secrets)

All secrets, DB credentials, and AI API keys are loaded strictly from `.env` in the workspace root (`apps/api/src/config/env.ts` fails fast on startup if required variables are missing).

1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Populate `.env`:
   - `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`
   - `JWT_SECRET` (at least 16 random characters)
   - Optional: `REDIS_URL`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_FAN_EMAIL`, `SEED_FAN_PASSWORD`
   - AI: `AI_PROVIDER=gemini|groq|openrouter|mock`, `AI_MODEL=...`, and the matching `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY`.

---

## Running Locally

```powershell
# 1. Install dependencies
npm install

# 2. Start PostgreSQL & Redis (requires values in .env)
docker compose up -d

# 3. Run SQL migrations and optional seed accounts from .env
npm run db:migrate
npm run db:seed

# 4. Start API (http://localhost:4000) & Web (http://localhost:5173)
npm run dev:api
npm run dev:web
```

---

## API & WebSocket Contract

| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (`fan` role) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Bearer | Returns `{ user }` |
| `GET /api/matches` | Public | Lists available matches (always includes `demo`) |
| `GET /api/matches/:id` | Public | Returns `{ match, scorecard }` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls }` with `seq > since` ordered ASC |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed balls then streams `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/predictions/me` | Bearer | Returns current user's predictions for the match |
| `GET /api/matches/:id/leaderboard` | Public | Returns live ranked `{ leaderboard }` |
| `GET /api/matches/:id/chat` | Public | Returns recent chat `{ messages }` |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` (5 msgs / 10s → `429`; moderation block → `422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer }` strictly grounded in DB stats |
| `GET /api/matches/:id/summaries` | Public | Returns completed innings 3-highlight AI summaries |
| `POST /api/matches/:id/simulate` | Admin | Triggers 1+ simulated deliveries |

---

## Build, Typecheck & Tests

```powershell
npm run build
npm run typecheck
npm run test
```
