# Proceed Record

Chronological log of all changes made during each phase of **Krikbuzz Live**.
Every phase records planned actions, files created/modified, verification results, and timestamps before moving to the next phase.

---

## Entry 000 — Roadmap & Proceed Log Initialization
- **Date:** 2026-12-22
- **Phase:** Planning (Pre-Phase 0)
- **Status:** Completed — Awaiting user confirmation to proceed to Phase 0
- **Changes Made:**
  - Created [`ROADMAP.md`](./ROADMAP.md) defining Phases 0–9 covering all Mandatory (M1–M7), Good-to-have (G1–G2), Bonus, and Walkthrough requirements.
  - Created [`proceedRecord.md`](./proceedRecord.md) to track step-by-step phase progress and file changes.
- **Verification:** Files created in workspace root; no application code written yet per user instruction.
- **Next Step:** Wait for user command (`proceed` / `process`) to begin **Phase 0 — Workspace Foundation, Tooling & Contracts**.

---

## Entry 001 — Phase 0: Workspace Foundation, Tooling & Contracts
- **Date:** 2026-12-22
- **Phase:** Phase 0
- **Status:** Completed
- **Files Created / Modified:**
  - Root: [`package.json`](./package.json), [`tsconfig.base.json`](./tsconfig.base.json), [`.gitignore`](./.gitignore), [`.env.example`](./.env.example), [`docker-compose.yml`](./docker-compose.yml)
  - Shared contracts (`packages/shared`): [`package.json`](./packages/shared/package.json), [`tsconfig.json`](./packages/shared/tsconfig.json), [`src/types.ts`](./packages/shared/src/types.ts), [`src/index.ts`](./packages/shared/src/index.ts)
  - API (`apps/api`): [`package.json`](./apps/api/package.json), [`tsconfig.json`](./apps/api/tsconfig.json), [`vitest.config.ts`](./apps/api/vitest.config.ts), [`src/config/env.ts`](./apps/api/src/config/env.ts), [`src/db/migrations/001_init.sql`](./apps/api/src/db/migrations/001_init.sql), [`src/db/migrate.ts`](./apps/api/src/db/migrate.ts), [`src/db/pool.ts`](./apps/api/src/db/pool.ts), [`src/app.ts`](./apps/api/src/app.ts), [`src/server.ts`](./apps/api/src/server.ts), [`tests/health.test.ts`](./apps/api/tests/health.test.ts)
  - Web (`apps/web`): [`package.json`](./apps/web/package.json), [`tsconfig.json`](./apps/web/tsconfig.json), [`vite.config.ts`](./apps/web/vite.config.ts), [`index.html`](./apps/web/index.html), [`src/index.css`](./apps/web/src/index.css), [`src/main.tsx`](./apps/web/src/main.tsx), [`src/App.tsx`](./apps/web/src/App.tsx)
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web` (Vite bundle built in 1.56s).
  - `npm run typecheck` — passed with 0 errors across all 3 workspaces.
  - `npm run test` — `tests/health.test.ts` passed (`2/2` tests: `GET /api/health` returns `200 { "status": "ok" }`, unknown endpoint returns `404`).
- **Next Step:** Proceeded to Entry 002 (Strict `.env` Hardening).

---

## Entry 002 — Strict `.env`-Only Secret Policy Enforcement
- **Date:** 2026-12-23
- **Phase:** Phase 0 (Hardening)
- **Status:** Completed
- **Changes Made:**
  - [`apps/api/src/config/env.ts`](./apps/api/src/config/env.ts): Removed all hardcoded fallback secrets/credentials for `JWT_SECRET`, `DATABASE_URL`, and `REDIS_URL`; enforced strict loading from root `.env` / `process.env` with explicit validation errors when missing; added optional `SEED_*` env fields for future seeding.
  - [`.env.example`](./.env.example): Replaced placeholder default secret/password values with empty fields so no dummy secrets exist in versioned files.
  - [`docker-compose.yml`](./docker-compose.yml): Replaced hardcoded Postgres credentials with required `${POSTGRES_USER}`, `${POSTGRES_PASSWORD}`, `${POSTGRES_DB}` environment interpolations.
  - [`apps/api/tests/setup.ts`](./apps/api/tests/setup.ts) & [`apps/api/vitest.config.ts`](./apps/api/vitest.config.ts): Added runtime-ephemeral `crypto.randomBytes(32)` test secret generation when running tests without `.env`.
  - [`apps/api/tests/env.test.ts`](./apps/api/tests/env.test.ts): Added unit tests confirming `loadEnv()` throws when `JWT_SECRET` or `DATABASE_URL` is absent.
- **Verification Results:**
  - `npm run build` — passed across all 3 workspaces (`@krikbuzz/shared`, `@krikbuzz/api`, `@krikbuzz/web`).
  - `npm run typecheck` — passed with 0 errors.
  - `npm run test` — `tests/env.test.ts` (2 tests) & `tests/health.test.ts` (2 tests) passed (`4/4` tests).
- **Next Step:** Awaiting user command to proceed to **Phase 1 — Auth, Roles & Security Boundaries (M1)**.

---

## Entry 003 — Phase 1: Auth, Roles & Security Boundaries (M1)
- **Date:** 2026-12-23
- **Phase:** Phase 1
- **Status:** Completed
- **Files Created / Modified:**
  - Auth & RBAC (`apps/api/src/auth`): [`crypto.ts`](./apps/api/src/auth/crypto.ts) (`scrypt` + random 16-byte salt + `timingSafeEqual`), [`jwt.ts`](./apps/api/src/auth/jwt.ts) (HS256 JWT using strictly `env.JWT_SECRET`), [`middleware.ts`](./apps/api/src/auth/middleware.ts) (`requireAuth` with authoritative DB role hydration + `requireRole`).
  - Repositories (`apps/api/src/repositories`): [`userRepo.ts`](./apps/api/src/repositories/userRepo.ts) (`UserRepository`, `PgUserRepository`, `InMemoryUserRepository`, `DuplicateEmailError`).
  - Routes (`apps/api/src/routes`): [`auth.ts`](./apps/api/src/routes/auth.ts) (`POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`), [`matches.ts`](./apps/api/src/routes/matches.ts) (`POST /api/matches/:id/simulate` guarded by `requireRole('admin')`).
  - App & Seed: [`app.ts`](./apps/api/src/app.ts), [`seed.ts`](./apps/api/src/db/seed.ts) (reads optional `SEED_ADMIN_*` / `SEED_FAN_*` strictly from `.env`), [`package.json`](./package.json), [`apps/api/package.json`](./apps/api/package.json).
  - Tests: [`apps/api/tests/auth.test.ts`](./apps/api/tests/auth.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with 0 errors.
  - `npm run test` — `3` test files, `9/9` tests passed (`env.test.ts` 2, `health.test.ts` 2, `auth.test.ts` 5: fan signup ignores client role, duplicate 409, login 200/401, Bearer `/me` + tampered/expired 401, `/simulate` 401/403/200 RBAC).
- **Next Step:** Awaiting user command to proceed to **Phase 2 — Cricket Scoring Engine, Sequenced Balls & Demo Simulator (M2)**.

---

## Entry 004 — Phase 2: Cricket Scoring Engine, Sequenced Balls & Demo Simulator (M2)
- **Date:** 2026-12-23
- **Phase:** Phase 2
- **Status:** Completed
- **Files Created / Modified:**
  - Shared contracts: [`packages/shared/src/types.ts`](./packages/shared/src/types.ts) (added `BatterStat`, `BowlerStat`, `FallOfWicket`, `OverBallPill`, `OverSummary`, `ExtrasBreakdown`, `InningsScorecard`, `MatchScorecard`).
  - Migration: [`apps/api/src/db/migrations/002_match_seq.sql`](./apps/api/src/db/migrations/002_match_seq.sql) (added atomic `last_seq` column on `matches` so `seq` increases monotonically across cycles).
  - Scoring Engine: [`apps/api/src/domain/scorecard.ts`](./apps/api/src/domain/scorecard.ts) (`formatOvers`, `formatBallPillLabel`, `computeScorecard` with legal-ball overs, wides/no-balls/byes/leg-byes, maidens, CRR/RRR, FOW, batter/bowler stats).
  - Repository & Simulator: [`apps/api/src/repositories/matchRepo.ts`](./apps/api/src/repositories/matchRepo.ts) (`PgMatchRepository` + `InMemoryMatchRepository`), [`apps/api/src/simulator/matchSimulator.ts`](./apps/api/src/simulator/matchSimulator.ts) (`MatchSimulator` driving `demo` ≤ 3s forever with infinite match loop & serialized `stepOnce`).
  - Routes & Server: [`apps/api/src/routes/matches.ts`](./apps/api/src/routes/matches.ts) (`GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=<seq>`, `POST /api/matches/:id/simulate`), [`apps/api/src/app.ts`](./apps/api/src/app.ts), [`apps/api/src/server.ts`](./apps/api/src/server.ts).
  - Tests: [`apps/api/tests/scorecard.test.ts`](./apps/api/tests/scorecard.test.ts), [`apps/api/tests/matches.test.ts`](./apps/api/tests/matches.test.ts), updated [`apps/api/tests/auth.test.ts`](./apps/api/tests/auth.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with 0 errors across all 3 workspaces.
  - `npm run test` — `5` test files, `14/14` tests passed (`scorecard.test.ts` 3, `matches.test.ts` 2, `auth.test.ts` 5, `health.test.ts` 2, `env.test.ts` 2).
- **Next Step:** Awaiting user command to proceed to **Phase 3 — Sub-Second WebSocket Hub & Gapless Reconnect Replay (M3)**.

---

## Entry 005 — Phase 3: Sub-Second WebSocket Hub & Gapless Reconnect Replay (M3)
- **Date:** 2026-12-24
- **Phase:** Phase 3
- **Status:** Completed
- **Files Created / Modified:**
  - WebSocket Hub: [`apps/api/src/ws/wsHub.ts`](./apps/api/src/ws/wsHub.ts) (`WsHub` at `/ws?matchId=<id>&since=<seq>` with `catchingUp` live-buffer state machine, deduplicated flush, `sync_complete`, single-serialization fan-out, and ping/pong heartbeat).
  - Server Wiring: [`apps/api/src/serverFactory.ts`](./apps/api/src/serverFactory.ts) (`createMatchServer` wiring HTTP, `WsHub`, and `MatchSimulator.onBall`), updated [`apps/api/src/server.ts`](./apps/api/src/server.ts).
  - Tests: [`apps/api/tests/ws.test.ts`](./apps/api/tests/ws.test.ts) (missed ball replay, mid-catchup concurrent ball buffering, and 50-client concurrent `< 1s` fan-out + reconnect replay).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `6` test files, `17/17` tests passed (`ws.test.ts` 3/3 in 293ms, `scorecard.test.ts` 3/3, `matches.test.ts` 2/2, `auth.test.ts` 5/5, `health.test.ts` 2/2, `env.test.ts` 2/2).
- **Next Step:** Awaiting user command to proceed to **Phase 4 — Over Predictions & Live Leaderboard (M4)**.

---

## Entry 006 — Phase 4: Over Predictions & Live Leaderboard (M4)
- **Date:** 2026-12-24
- **Phase:** Phase 4
- **Status:** Completed
- **Files Created / Modified:**
  - Prediction Domain: [`apps/api/src/domain/predictions.ts`](./apps/api/src/domain/predictions.ts) (`runsToBucket`, `scorePrediction` `10`/`3`/`0`, `isOverLocked`, `evaluateCompletedOver`).
  - Repository: [`apps/api/src/repositories/predictionRepo.ts`](./apps/api/src/repositories/predictionRepo.ts) (`PgPredictionRepository` + `InMemoryPredictionRepository` with duplicate prevention & ranked leaderboard aggregation).
  - Routes & Wiring: [`apps/api/src/routes/matches.ts`](./apps/api/src/routes/matches.ts) (`POST /api/matches/:id/predictions`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/leaderboard`), [`apps/api/src/app.ts`](./apps/api/src/app.ts), [`apps/api/src/serverFactory.ts`](./apps/api/src/serverFactory.ts) (auto-scoring on over completion + live WS `leaderboard` broadcast).
  - Tests: [`apps/api/tests/predictions.test.ts`](./apps/api/tests/predictions.test.ts), updated [`apps/api/tests/auth.test.ts`](./apps/api/tests/auth.test.ts), [`apps/api/tests/matches.test.ts`](./apps/api/tests/matches.test.ts), [`apps/api/tests/ws.test.ts`](./apps/api/tests/ws.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `7` test files, `19/19` tests passed (`predictions.test.ts` 2/2, `ws.test.ts` 3/3, `scorecard.test.ts` 3/3, `matches.test.ts` 2/2, `auth.test.ts` 5/5, `health.test.ts` 2/2, `env.test.ts` 2/2).
- **Next Step:** Awaiting user command to proceed to **Phase 5 — Realtime Fan Chat, Rate Limiting & AI Moderation (M5)**.

---

## Entry 007 — Phase 5: Realtime Fan Chat, Rate Limiting & AI Moderation (M5)
- **Date:** 2026-12-24
- **Phase:** Phase 5
- **Status:** Completed
- **Files Created / Modified:**
  - AI & Moderation: [`apps/api/src/ai/llmClient.ts`](./apps/api/src/ai/llmClient.ts) (`EnvLlmClient` supporting Gemini / Groq / OpenRouter strictly via `.env` keys), [`apps/api/src/ai/moderation.ts`](./apps/api/src/ai/moderation.ts) (`HybridModerationService` deterministic + AI moderation returning `422` on abuse).
  - Rate Limiting & Repository: [`apps/api/src/rateLimit/slidingWindow.ts`](./apps/api/src/rateLimit/slidingWindow.ts) (`InMemorySlidingWindowRateLimiter` 5 msgs / 10s), [`apps/api/src/repositories/chatRepo.ts`](./apps/api/src/repositories/chatRepo.ts) (`PgChatRepository` + `InMemoryChatRepository`).
  - Routes & Wiring: [`apps/api/src/routes/matches.ts`](./apps/api/src/routes/matches.ts) (`GET /api/matches/:id/chat`, `POST /api/matches/:id/chat` with `429` + `Retry-After` and `422` moderation), [`apps/api/src/app.ts`](./apps/api/src/app.ts), [`apps/api/src/serverFactory.ts`](./apps/api/src/serverFactory.ts) (live WS `{ type: 'chat' }` broadcast).
  - Tests: [`apps/api/tests/chat.test.ts`](./apps/api/tests/chat.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `8` test files, `21/21` tests passed (`chat.test.ts` 2/2, `predictions.test.ts` 2/2, `ws.test.ts` 3/3, `scorecard.test.ts` 3/3, `matches.test.ts` 2/2, `auth.test.ts` 5/5, `health.test.ts` 2/2, `env.test.ts` 2/2).
- **Next Step:** Awaiting user command to proceed to **Phase 6 — Grounded AI Commentary & "Ask the Match" (M6)**.

---

## Entry 008 — Phase 6: Grounded AI Commentary & "Ask the Match" (M6)
- **Date:** 2026-12-25
- **Phase:** Phase 6
- **Status:** Completed
- **Files Created / Modified:**
  - AI Commentary & Q&A: [`apps/api/src/ai/commentary.ts`](./apps/api/src/ai/commentary.ts) (`generateBallCommentary`, `buildFallbackBallCommentary` generated strictly from single-ball fields), [`apps/api/src/ai/askMatch.ts`](./apps/api/src/ai/askMatch.ts) (`buildMatchFacts`, `askTheMatch`, `areNumbersGroundedInFacts`, `detectOutOfScopeTopic`, deterministic fallback).
  - Routes & Async Pipeline: [`apps/api/src/routes/matches.ts`](./apps/api/src/routes/matches.ts) (`POST /api/matches/:id/ask`), [`apps/api/src/app.ts`](./apps/api/src/app.ts) (fire-and-forget async commentary generation after ball delivery), [`apps/api/src/serverFactory.ts`](./apps/api/src/serverFactory.ts) (WS `{ type: 'commentary' }` broadcast).
  - Tests: [`apps/api/tests/ai.test.ts`](./apps/api/tests/ai.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `9` test files, `24/24` tests passed (`ai.test.ts` 3/3, `chat.test.ts` 2/2, `predictions.test.ts` 2/2, `ws.test.ts` 3/3, `scorecard.test.ts` 3/3, `matches.test.ts` 2/2, `auth.test.ts` 5/5, `health.test.ts` 2/2, `env.test.ts` 2/2).
- **Next Step:** Awaiting user command to proceed to **Phase 7 — Human-Crafted Mobile-First Web Client (M7)**.

---

## Entry 009 — Phase 7: Human-Crafted Mobile-First Web Client (M7)
- **Date:** 2026-12-25
- **Phase:** Phase 7
- **Status:** Completed
- **Files Created / Modified:**
  - Shared Scorecard Engine: [`packages/shared/src/scorecard.ts`](./packages/shared/src/scorecard.ts), [`packages/shared/src/index.ts`](./packages/shared/src/index.ts), [`apps/api/src/domain/scorecard.ts`](./apps/api/src/domain/scorecard.ts).
  - Web Core & Stream Hook: [`apps/web/index.html`](./apps/web/index.html), [`apps/web/src/index.css`](./apps/web/src/index.css), [`apps/web/src/lib/api.ts`](./apps/web/src/lib/api.ts), [`apps/web/src/hooks/useMatchStream.ts`](./apps/web/src/hooks/useMatchStream.ts) (gapless WS reconnect tracking `lastSeq`, exponential backoff, offline localStorage snapshot).
  - UI Components: [`HeaderBar.tsx`](./apps/web/src/components/HeaderBar.tsx), [`ScoreboardHero.tsx`](./apps/web/src/components/ScoreboardHero.tsx), [`LiveFeedTab.tsx`](./apps/web/src/components/LiveFeedTab.tsx), [`PredictionsTab.tsx`](./apps/web/src/components/PredictionsTab.tsx), [`ChatTab.tsx`](./apps/web/src/components/ChatTab.tsx), [`AskMatchTab.tsx`](./apps/web/src/components/AskMatchTab.tsx), [`AuthModal.tsx`](./apps/web/src/components/AuthModal.tsx), [`AdminSimulateBar.tsx`](./apps/web/src/components/AdminSimulateBar.tsx), [`App.tsx`](./apps/web/src/App.tsx).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web` (`vite build` transformed 42 modules in 1.21s).
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `9` test files, `24/24` tests passed.
- **Next Step:** Awaiting user command to proceed to **Phase 8 — Scale-Out, Innings Summary & Bonus Features (G1, G2, Bonus)**.

---

## Entry 010 — Phase 8: Scale-Out, Innings Summary & Bonus Features (G1, G2, Bonus)
- **Date:** 2026-12-26
- **Phase:** Phase 8
- **Status:** Completed
- **Files Created / Modified:**
  - **G1 Multi-Instance WS Scaling:** [`apps/api/src/ws/pubsub.ts`](./apps/api/src/ws/pubsub.ts) (`EventPubSub`, `RedisEventPubSub` via `ioredis`, `LocalEventPubSub`), [`apps/api/src/ws/wsHub.ts`](./apps/api/src/ws/wsHub.ts), [`apps/api/src/server.ts`](./apps/api/src/server.ts).
  - **G2 Innings Summary:** [`apps/api/src/repositories/summaryRepo.ts`](./apps/api/src/repositories/summaryRepo.ts) (`PgSummaryRepository` + `InMemorySummaryRepository`), [`apps/api/src/ai/inningsSummary.ts`](./apps/api/src/ai/inningsSummary.ts), [`apps/api/src/routes/matches.ts`](./apps/api/src/routes/matches.ts) (`GET /api/matches/:id/summaries`), [`apps/api/src/app.ts`](./apps/api/src/app.ts), [`apps/api/src/serverFactory.ts`](./apps/api/src/serverFactory.ts).
  - **Bonus (PWA + Wicket Notifications + Voice Ask AI):** [`apps/web/public/manifest.webmanifest`](./apps/web/public/manifest.webmanifest), [`apps/web/public/sw.js`](./apps/web/public/sw.js), [`apps/web/public/icon.svg`](./apps/web/public/icon.svg), [`apps/web/index.html`](./apps/web/index.html), [`apps/web/src/main.tsx`](./apps/web/src/main.tsx), [`apps/web/src/vite-env.d.ts`](./apps/web/src/vite-env.d.ts), [`apps/web/src/lib/api.ts`](./apps/web/src/lib/api.ts), [`apps/web/src/hooks/useMatchStream.ts`](./apps/web/src/hooks/useMatchStream.ts), [`apps/web/src/components/AskMatchTab.tsx`](./apps/web/src/components/AskMatchTab.tsx), [`apps/web/src/App.tsx`](./apps/web/src/App.tsx).
  - **Tests:** [`apps/api/tests/scale.test.ts`](./apps/api/tests/scale.test.ts).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web`.
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `10` test files, `26/26` tests passed (`scale.test.ts` 2/2, `ai.test.ts` 3/3, `chat.test.ts` 2/2, `predictions.test.ts` 2/2, `ws.test.ts` 3/3, `scorecard.test.ts` 3/3, `matches.test.ts` 2/2, `auth.test.ts` 5/5, `health.test.ts` 2/2, `env.test.ts` 2/2).
- **Next Step:** Awaiting user command to proceed to **Phase 9 — Contract Verification, Load Testing & Walkthrough Docs**.

---

## Entry 011 — Phase 9: Contract Verification, Load Testing & Walkthrough Docs
- **Date:** 2026-12-27
- **Phase:** Phase 9
- **Status:** Completed
- **Files Created / Modified:**
  - Contract Verification Suite: [`apps/api/tests/contract.test.ts`](./apps/api/tests/contract.test.ts) (full end-to-end verification of `/api/health`, `/api/auth/signup`, `/api/auth/login`, `/api/matches`, `/api/matches/:id/balls?since=`, `/ws?matchId=&since=`, `/predictions`, `/leaderboard`, `/chat`, `/ask`, and admin-only `/simulate`).
  - Documentation: [`README.md`](./README.md) (overview, `.env`-only configuration, local/Docker runbook, API & WS contract, test commands) and [`ARCHITECTURE.md`](./ARCHITECTURE.md) (gapless reconnect replay state machine, anti-hallucination AI guardrails, and 100,000-fan bottleneck analysis).
- **Verification Results:**
  - `npm run build` — passed across `@krikbuzz/shared`, `@krikbuzz/api`, and `@krikbuzz/web` (`vite build` transformed 42 modules in `1.07s`).
  - `npm run typecheck` — passed with `0` errors across all 3 workspaces.
  - `npm run test` — `11` test files, `27/27` tests passed (`contract.test.ts`, `scale.test.ts`, `ai.test.ts`, `chat.test.ts`, `predictions.test.ts`, `ws.test.ts`, `matches.test.ts`, `scorecard.test.ts`, `auth.test.ts`, `health.test.ts`, `env.test.ts`).
- **Next Step:** All phases (Phases 0–9) complete! Ready to configure `.env` and run locally or deploy.

---

## Entry 012 — Live Docker Boot, Runtime Hardening & Verification
- **Date:** 2026-12-27
- **Phase:** Live Runtime Boot
- **Status:** Completed (Servers Running)
- **Fixes & Hardening Applied Before/During Boot:**
  - [`apps/api/src/config/env.ts`](./apps/api/src/config/env.ts): Treated blank optional `.env` fields (e.g. `SEED_FAN_EMAIL=`, `GROQ_API_KEY=`) as `undefined` via `emptyToUndefined`.
  - [`docker-compose.yml`](./docker-compose.yml) & [`.env`](./.env): Mapped Docker Postgres to host port `5433` (`POSTGRES_PORT=5433`) to avoid collision with the local host service listening on `5432`, and URL-encoded special characters in `DATABASE_URL`.
  - [`apps/api/src/db/pool.ts`](./apps/api/src/db/pool.ts), [`apps/api/src/ws/pubsub.ts`](./apps/api/src/ws/pubsub.ts), & [`apps/api/src/ws/wsHub.ts`](./apps/api/src/ws/wsHub.ts): Attached Postgres pool & Redis `error` listeners, handled `initPubSub` promise errors cleanly, and skipped `connect()` when `ioredis` is already connecting/connected.
- **Verification Results:**
  - `docker compose up -d` — `krikbuzz-postgres` (port `5433`) & `krikbuzz-redis` (port `6379`) started and healthy.
  - `npm run db:migrate` — applied `001_init.sql`, `002_match_seq.sql`.
  - `npm run db:seed` — seeded admin account configured via `SEED_ADMIN_EMAIL` in `.env`.
  - `npm run typecheck` & `npm run test` — `0` errors; `11` test files, `27/27` tests passed.
  - Live servers running (`npm run dev:api` on `http://localhost:4000`, `npm run dev:web` on `http://localhost:5173`): `/api/health` returned `{"status":"ok"}`, Redis Pub/Sub connected, demo simulator streaming deliveries every `<= 2500ms`, and web client returned HTTP `200`.

---

## Entry 013 — Submission Cleanup, Branding (`dreamdevKrickbuzz`) & Single-Origin Deploy Prep
- **Date:** 2026-12-27
- **Phase:** Submission Cleanup
- **Status:** Completed
- **Changes Made:**
  - Cleaned [`.env.example`](./.env.example) back to empty placeholders and removed personal seed email from [`proceedRecord.md`](./proceedRecord.md); verified zero secrets/keys exist in any tracked file.
  - Updated branding/app name to `dreamdevKrickbuzz` in [`package.json`](./package.json), [`apps/web/index.html`](./apps/web/index.html), [`apps/web/public/manifest.webmanifest`](./apps/web/public/manifest.webmanifest), [`apps/web/public/icon.svg`](./apps/web/public/icon.svg), [`HeaderBar.tsx`](./apps/web/src/components/HeaderBar.tsx), [`AuthModal.tsx`](./apps/web/src/components/AuthModal.tsx), [`App.tsx`](./apps/web/src/App.tsx), [`askMatch.ts`](./apps/api/src/ai/askMatch.ts), [`inningsSummary.ts`](./apps/api/src/ai/inningsSummary.ts), [`server.ts`](./apps/api/src/server.ts), [`README.md`](./README.md), and [`ARCHITECTURE.md`](./ARCHITECTURE.md).
  - Added production single-origin SPA serving (`apps/web/dist`) in [`apps/api/src/app.ts`](./apps/api/src/app.ts), boot-time `runMigrations()`/`runSeed()` in [`apps/api/src/server.ts`](./apps/api/src/server.ts), migration asset copy in [`apps/api/package.json`](./apps/api/package.json), root `npm start`, and [`Dockerfile`](./Dockerfile).
- **Verification Results:**
  - `npm run build` — passed (`shared`, `api` + copied migrations, `web` Vite bundle).
  - `npm run typecheck` — passed with `0` errors.
  - `npm run test` — `11` test files, `27/27` tests passed.
