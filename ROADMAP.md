# Krikbuzz Live — Phase-Wise Engineering Roadmap

> **Vision:** A mobile-first, broadcast-grade live cricket match centre engineered with human-crafted UI/UX, sub-second WebSocket fan-out, gapless reconnect catch-up, grounded AI commentary/Q&A, and production-ready architecture.

---

## Target Architecture Overview

- **Frontend (`apps/web`):** React + TypeScript + Vite + Tailwind CSS (mobile-first broadcast UI, PWA-ready, accessible ARIA live regions, tabular numerals, smooth micro-interactions).
- **Backend (`apps/api`):** Node.js + TypeScript + Express + native `ws` WebSocket hub (single-origin / proxy-friendly so `/api/*`, `/ws`, and web assets run cleanly together).
- **Persistence & Pub/Sub:** PostgreSQL (users, matches, sequenced deliveries, predictions, chat messages, AI summaries) + Redis (chat rate limiting + multi-instance WebSocket Pub/Sub scaling).
- **Ball Simulator:** Built-in deterministic + realistic T20 match simulator driving an always-live `demo` match (at least 1 delivery every 3 seconds, looping cleanly) + admin-triggered simulation endpoint.
- **AI Layer:** Pluggable LLM client (Gemini / Groq / OpenRouter) with async non-blocking ball commentary and strictly DB-grounded "Ask the Match" + chat moderation.

---

## Phase-Wise Build Plan

### Phase 0 — Workspace Foundation, Tooling & Contracts
**Goal:** Establish repository structure, environment config, database schema, and shared TypeScript contracts.
- Initialize monorepo/workspace layout (`apps/api`, `apps/web`, `packages/shared`, `docker-compose.yml`).
- Configure TypeScript, ESLint, Prettier, and test runner (`vitest`).
- Design PostgreSQL schema & migrations:
  - `users` (`id`, `email`, `password_hash`, `name`, `role`: `'fan' | 'admin'`, `created_at`)
  - `matches` (`id`, `title`, `team_a`, `team_b`, `status`, `current_innings`, `target_runs`, `overs_limit`, `created_at`)
  - `balls` (`id`, `match_id`, `seq` monotonic per match, `innings`, `over_num`, `ball_in_over`, `is_legal`, `runs_batter`, `runs_extras`, `extra_type`, `is_wicket`, `wicket_kind`, `batter`, `non_striker`, `bowler`, `commentary`, `created_at`, unique `(match_id, seq)`)
  - `predictions` (`id`, `match_id`, `user_id`, `innings`, `over_num`, `bucket`, `points_awarded`, `scored`, `created_at`, unique `(match_id, user_id, innings, over_num)`)
  - `chat_messages` (`id`, `match_id`, `user_id`, `user_name`, `text`, `created_at`)
  - `innings_summaries` (`id`, `match_id`, `innings`, `summary`, `highlights_json`, `created_at`)
- Implement `GET /api/health` → `{ "status": "ok" }`.

**Exit Criteria:** DB boots cleanly, migrations run, `GET /api/health` returns 200 `{ "status": "ok" }`.

---

### Phase 1 — Auth, Roles & Security Boundaries (M1)
**Goal:** Secure user authentication and server-enforced role authorization.
- Implement `POST /api/auth/signup` (`{ email, password, name }`) with `scrypt`/`bcrypt` password hashing and validation.
- Implement `POST /api/auth/login` (`{ email, password }`) returning `{ "token": "...", "user": { id, email, name, role } }`.
- Seed default `admin` and `fan` test accounts via idempotent seed script.
- Add Bearer JWT auth middleware (`requireAuth`) and role guard (`requireRole('admin')`).
- Enforce admin-only access (`401`/`403`) on `POST /api/matches/:id/simulate`.

**Exit Criteria:** Auth & role tests pass; fans cannot call admin simulation endpoints.

---

### Phase 2 — Cricket Scoring Engine, Sequenced Balls & Demo Simulator (M2)
**Goal:** Exact cricket math, monotonic delivery sequencing, and always-live `demo` match loop.
- Build pure, unit-tested cricket scorecard engine (`computeScorecard(balls)`):
  - Total runs, wickets, legal balls → `overs` (`floor(legal/6).legal%6`), current run rate (`CRR`), required run rate (`RRR`).
  - Batter stats (runs, balls, 4s, 6s, strike rate, out/not-out), bowler stats (overs, maidens, runs, wickets, economy), recent over pills, fall of wickets.
- Implement `GET /api/matches` and `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }` (ordered by `seq ASC`).
- Build realistic T20 ball simulator:
  - Drives always-live match `id = "demo"` (at least 1 ball every 3s, resetting/looping cleanly after match completion with fresh `seq` or match cycle).
  - Supports admin `POST /api/matches/:id/simulate` (manual/custom/burst ball generation for testing & demos).
- Persist every delivery atomically with transactional `seq` allocation (`MAX(seq) + 1` or per-match sequence counter).

**Exit Criteria:** Unit tests verify wides/no-balls/wickets/overs math; `demo` match streams balls every ≤3s; `GET /api/matches/:id/balls?since=<seq>` returns exact ordered deltas.

---

### Phase 3 — Sub-Second WebSocket Hub & Gapless Reconnect Replay (M3)
**Goal:** Fan out every delivery to all connected match viewers in `< 1s` and guarantee zero missed balls on reconnect.
- Implement WebSocket server at `/ws?matchId=<id>&since=<seq>`.
- Implement **Gapless Catch-Up State Machine** per client connection:
  1. Register socket in `catchingUp` buffer for `matchId`.
  2. Query DB for all balls with `seq > since` ordered by `seq ASC` and send them.
  3. Flush any live balls buffered during the DB query where `ball.seq > lastSentSeq`.
  4. Promote socket to `live` state for direct fan-out.
- Format every ball message as JSON with `"type": "ball"` and increasing integer `"seq"`.
- Add heartbeat ping/pong + client exponential-backoff reconnect tracking `lastSeq`.
- Write 50-client concurrent WebSocket load & reconnect replay test verifying `< 1s` fan-out and strict monotonic `seq` ordering.

**Exit Criteria:** 50 concurrent WS clients receive every ball `< 1s`; disconnected clients reconnecting with `since=<seq>` receive all missed balls in order before live ones with zero gaps/duplicates.

---

### Phase 4 — Over Predictions & Live Leaderboard (M4)
**Goal:** Engaging per-over prediction game with strict locking and automatic scoring.
- Implement `POST /api/matches/:id/predictions` (`{ innings, over, bucket }`) where `bucket ∈ { "0-5", "6-10", "11+" }`:
  - Lock check: reject (`409` / `400`) if the target over has already started (any ball recorded for `(innings, over)`) or completed.
  - Enforce 1 prediction per fan per `(match_id, innings, over)` via DB unique constraint + clear `409` error.
- Hook over-completion detector into ball ingestion:
  - When the 6th legal ball of `(innings, over)` is recorded, sum total runs scored in that over, determine actual bucket (`0-5`, `6-10`, `11+`), and score all pending predictions:
    - Exact match: `10` pts
    - Adjacent bucket (`0-5`↔`6-10` or `6-10`↔`11+`): `3` pts
    - Opposite (`0-5`↔`11+`): `0` pts
  - Broadcast `prediction_scored` / leaderboard update over WebSocket.
- Implement `GET /api/matches/:id/leaderboard` (ranked totals, accuracy stats, current user's rank).

**Exit Criteria:** Locking, duplicate prevention, and 10/3/0 scoring rules pass unit & integration tests.

---

### Phase 5 — Realtime Fan Chat, Rate Limiting & AI Moderation (M5)
**Goal:** Fast, safe live fan chat per match.
- Implement `POST /api/matches/:id/chat` (`{ text }`) + WS broadcast (`"type": "chat"`):
  - Sliding-window rate limiter: **5 messages per 10 seconds** per user (HTTP `429` with `Retry-After`).
  - Moderation pipeline (fast deterministic filter + LLM classifier): blocks abusive/hateful/harassing messages with HTTP `422` and descriptive reason.
  - Store approved messages in `chat_messages` and broadcast to room subscribers.
- Add `GET /api/matches/:id/chat` for initial chat history load on page open.

**Exit Criteria:** Rate limit triggers 429 on 6th message within 10s; abusive text returns 422 and never reaches DB or WS; valid messages broadcast in realtime.

---

### Phase 6 — Grounded AI Commentary & "Ask the Match" (M6)
**Goal:** Lively AI features with zero latency impact on live balls and zero hallucinated stats.
- **(a) Non-blocking Ball Commentary:**
  - Ball is persisted and broadcast over WS *immediately* (`< 1s` budget).
  - Async worker generates a crisp 1-line broadcast commentary solely from the structured ball + current over context, updates DB, and emits `"type": "commentary"` (`{ seq, commentary }`) over WS (with crisp template fallback if LLM is slow/unavailable).
- **(b) Grounded "Ask the Match" (`POST /api/matches/:id/ask`):**
  - Build a deterministic **Match Facts Builder** querying DB for exact verified stats (score, overs, top batters, top bowlers, recent overs, wicket log, partnerships, boundaries).
  - Pass *only* the verified JSON facts to the LLM with strict system instructions: cite only provided numbers, never extrapolate or invent players/stats, and explicitly refuse questions outside stored data (e.g., off-match trivia, future outcomes, missing player stats).
  - Add post-generation numeric sanity verification + unit tests for refusal behavior.

**Exit Criteria:** Commentary never delays ball WS delivery; "Ask the Match" answers match-stat questions accurately from DB and refuses unanswerable questions cleanly.

---

### Phase 7 — Human-Crafted Mobile-First Web Client (M7)
**Goal:** Design & build a sharp, authentic, responsive cricket broadcast experience ("humanoid" craft — purposeful typography, stadium palette, zero clutter).
- **Visual System:** Dark stadium slate + pitch emerald + crisp amber/crimson accents for boundaries/wickets; `Inter` / `Plus Jakarta Sans` + `JetBrains Mono` (`tabular-nums`) for scores and run rates.
- **Core Views & Layout:**
  - **Sticky Live Scoreboard Header:** Team badges, score (`142/3`), overs (`15.4`), CRR/RRR, current batters & bowler, recent 6-ball strip (`1 4 . W 6 2`), live connection status badge (`Live` / `Reconnecting & Catching up...`).
  - **Mobile Tab Bar / Desktop Split Grid:**
    1. **Live Feed:** Ball-by-ball cards with over dividers, wicket/4/6 highlights, and live-streaming AI commentary updates.
    2. **Predict & Rank:** Next-over bucket selector (`0-5`, `6-10`, `11+`), lock countdown/status, personal history, live match leaderboard.
    3. **Fan Chat:** Realtime chat stream with rate-limit/moderation feedback states and quick reactions.
    4. **Ask the Match:** Chat-style Q&A drawer with suggested verified prompts ("Who is the top scorer?", "Best economy bowler?") and grounded badge.
  - **Admin Drawer / Modal:** Login/signup modal + Admin Match Control panel (trigger custom ball / fast-forward simulation) visible only to `admin` role.
- **UX Polish & Accessibility:** Skeleton loaders, empty states, inline error recovery, semantic landmarks, keyboard navigation (`Tab` / arrow keys), `aria-live="polite"` for score/ball updates.

**Exit Criteria:** Responsive across 375px mobile & desktop; keyboard & screen-reader checked; all loading/empty/error states verified.

---

### Phase 8 — Scale-Out, Innings Summary & Bonus Features (G1, G2, Bonus)
**Goal:** Multi-instance WebSocket scaling, AI innings highlights, and standout bonus capabilities.
- **G1 — Redis Pub/Sub Multi-Instance WS Hub:**
  - Publish match events (`ball`, `commentary`, `chat`, `leaderboard`, `innings_summary`) to Redis Pub/Sub so 2+ API instances serve the same live match seamlessly.
  - Automated test spinning up 2 WS server instances verifying cross-instance fan-out.
- **G2 — AI Innings Summary:**
  - Triggered automatically when innings 1 or 2 ends (all out or max overs reached): generates 3 grounded highlights and broadcasts + persists summary card.
- **Bonus Features:**
  - **Wicket Push / Browser Notifications:** Opt-in Notification API alerts when a wicket falls.
  - **Offline Scorecard PWA:** Service worker + web app manifest + cached last-known scorecard in `localStorage`/IndexedDB when offline.
  - **Voice "Ask the Match":** Web Speech API (`SpeechRecognition`) mic button for hands-free match queries + optional spoken answer toggle.

**Exit Criteria:** 2-instance Redis pub/sub test passes; innings summary renders at innings end; PWA offline scorecard, wicket notifications, and voice query work live.

---

### Phase 9 — Contract Verification, Load Testing & Walkthrough Docs (Engineering)
**Goal:** Full automated verification and clear architecture/walkthrough documentation.
- Run full contract test suite against all required endpoints (`/api/health`, auth, matches, `/balls?since=`, `/ws`, predictions, leaderboard, chat, ask, admin simulate).
- Run 50-client WebSocket latency & reconnect test and record benchmark metrics.
- Write `README.md` & `ARCHITECTURE.md` covering:
  - Setup, env vars, local & Docker run instructions.
  - How a reconnecting fan gets missed balls (seq + catch-up buffer state machine).
  - How AI is prevented from inventing stats (DB fact grounding + refusal guardrails).
  - What breaks first at **100,000 concurrent fans** (DB connection/query storm on reconnect, Node event-loop/socket memory per instance, Redis pub/sub single-thread fan-out, LLM rate limits) and the exact mitigation architecture.

**Exit Criteria:** All unit, contract, and 50-client realtime tests pass after final edit; docs complete and verified.
