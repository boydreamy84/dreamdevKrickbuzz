# dreamdevKrickbuzz (Krikbuzz Live) — Architecture & Walkthrough Guide

This document explains the core architectural mechanisms behind Krikbuzz Live, focusing on the three engineering walkthrough questions:
1. **How a reconnecting fan catches up on missed balls without gaps or duplicates**
2. **How the AI is prevented from inventing or hallucinating statistics**
3. **What breaks first at 100,000 concurrent fans and how the system scales past it**

---

## 1. Gapless Reconnect Replay (`WsHub` + Atomic Sequence Numbers)

### Problem
When a mobile fan enters a tunnel or switches towers, their WebSocket disconnects at some last seen sequence number `since`. During reconnection, live balls continue arriving—meaning a naive `query DB -> send -> join room` flow loses any ball broadcast *while* the DB query was in flight, while joining the room *before* querying risks out-of-order or duplicate balls.

### Solution Implemented
1. **Atomic Monotonic Sequence (`apps/api/src/db/migrations/002_match_seq.sql`, `matchRepo.ts`):**
   - Every delivery acquires its `seq` inside a PostgreSQL transaction via `UPDATE matches SET last_seq = last_seq + 1 WHERE id = $1 RETURNING last_seq`.
   - Row-level locking eliminates `MAX(seq) + 1` race conditions, and `last_seq` never resets even when the `demo` match loops into a new cycle.
2. **4-Step Catch-Up State Machine (`apps/api/src/ws/wsHub.ts`):**
   - Client connects to `/ws?matchId=<id>&since=<seq>`.
   - **Step A (Immediate Room Registration):** The socket enters the match room immediately in `state = 'catchingUp'` with `lastSentSeq = since` *before* awaiting the database. Any live ball emitted during catch-up is appended to `session.pendingBuffer`.
   - **Step B (Ordered DB Replay):** Query `balls` where `seq > since ORDER BY seq ASC` and stream each delivery (`{ type: "ball", seq, ... }`), advancing `session.lastSentSeq`.
   - **Step C (Deduplicated Buffer Flush):** Drain `session.pendingBuffer` in arrival order, skipping any `ball` with `msg.seq <= session.lastSentSeq`.
   - **Step D (Live Promotion):** Flip `session.state = 'live'` and emit `{ type: "sync_complete", matchId, lastSeq }`.
3. **Client Resiliency (`apps/web/src/hooks/useMatchStream.ts`):**
   - Tracks `lastSeqRef`, reconnects with exponential backoff (`1s -> 2s -> 4s -> 8s`), listens to `window.online`, and surfaces `"SYNCING MISSED BALLS"` / `"RECONNECTING"` status badges in the UI.

---

## 2. Stopping the AI from Inventing Statistics

### Non-Blocking Ball Commentary (`apps/api/src/ai/commentary.ts`)
- **Zero Impact on Live Latency:** `wsHub.broadcastBall()` fires immediately upon DB persistence. Commentary runs in a detached async task (`void generateBallCommentary(...)`), updating the DB and emitting `{ type: "commentary", seq, commentary }` afterward.
- **Single-Ball Context Isolation:** The prompt receives *only* the current delivery's fields (`over`, `batter`, `nonStriker`, `bowler`, `runsBatter`, `runsExtras`, `extraType`, `isWicket`, `wicketKind`)—never unverified historical claims. If the LLM is slow, unconfigured, or returns invalid output, `buildFallbackBallCommentary()` produces a factual 1-liner.

### Grounded "Ask the Match" (`apps/api/src/ai/askMatch.ts`)
1. **Deterministic Match Facts Builder (`buildMatchFacts`):** Aggregates exact runs, wickets, overs, CRR/RRR, extras, batters, bowlers, fall of wickets, and top performers directly from stored deliveries via `computeScorecard()`.
2. **Pre-LLM Refusal Gates:**
   - Empty match (`totalBallsRecorded === 0`) immediately refuses without calling the LLM.
   - `detectOutOfScopeTopic()` rejects weather, toss, venue/umpire, future win odds, and off-match career trivia upfront.
3. **Post-LLM Numeric Verification Guardrail (`areNumbersGroundedInFacts`):**
   - Every integer/decimal extracted from the LLM response is checked against the serialized `MatchFacts` JSON (allowing only standard cricket constants `0, 1, 2, 3, 4, 6`).
   - If the LLM fabricates *any* ungrounded stat (tested explicitly in `apps/api/tests/ai.test.ts`), the LLM response is discarded and `answerFromFactsDeterministically()` returns the exact DB-computed fact or an explicit refusal.

---

## 3. What Breaks First at 100,000 Concurrent Fans (and Mitigations)

Even though single-instance Node + `ws` comfortably fans out balls in `< 20ms` for 50–1,000 clients (and `RedisEventPubSub` already scales horizontally across multiple WS instances), **100,000 simultaneous mobile fans** expose four distinct bottlenecks in order:

### 1. Reconnect Thundering Herd on PostgreSQL (Breaks First!)
- **Failure Mode:** If a stadium cell tower or CDN blips for 3 seconds and 100,000 clients reconnect simultaneously with `/ws?since=140`, `handleConnection()` executes 100,000 `SELECT ... FROM balls` queries against PostgreSQL (`max: 20` connections), immediately exhausting the pool and stalling live ball writes.
- **Mitigation:**
  - Cache the active match's recent `balls` stream (`match:<id>:balls`) in Redis (sorted set by `seq`) so 99.9% of reconnect catch-ups read from Redis in memory without touching Postgres.
  - Add random reconnect jitter (`1s..5s`) + `Retry-After` shedding on reconnect spikes.

### 2. Single-Process Socket Memory & Serialization CPU
- **Failure Mode:** 100,000 TLS + WebSocket connections consume ~2–4 GB RAM on one Node process, exceeding OS file descriptor limits (`ulimit -n`), and per-socket kernel write loops push delivery latency past the `< 1s` budget.
- **Mitigation:**
  - Terminate TLS at an L4/L7 load balancer and shard across **8–10 stateless WS gateway instances** (`~10k–12k` sockets each) connected via `RedisEventPubSub` (`apps/api/src/ws/pubsub.ts`).
  - Pre-encode the WebSocket frame buffer once per room or offload fan-out to `uWebSockets.js` / Centrifugo.

### 3. Fan Chat Broadcast Amplification & Slow-Consumer Backpressure
- **Failure Mode:** Live balls happen once every `~2.5s` (`40k` writes/sec across 100k fans = manageable across 10 pods). In contrast, even 200 chat messages/sec fanned out to 100,000 fans = **20,000,000 WebSocket frames/sec**, saturating Redis Pub/Sub and pod egress bandwidth, while slow 3G clients accumulate unbounded `ws.bufferedAmount` queues (OOM crash).
- **Mitigation:**
  - Shard fan chat into match sub-rooms (`room-1..room-N` of ~500 fans each) or coalesce chat broadcasts into 250ms batches.
  - Enforce per-socket backpressure checks (`if (ws.bufferedAmount > 64KB) drop chat frames / close slow socket`).

### 4. LLM API Rate Limits on Chat & "Ask the Match"
- **Failure Mode:** Calling an external LLM on thousands of concurrent `"Who is the top scorer?"` questions or chat bursts hits upstream RPM/TPM quotas (`429`) and drives tail latency up.
- **Mitigation:**
  - Keep Stage-1 regex/wordlist moderation synchronous (`0ms`, zero API cost).
  - Cache normalized `"Ask the Match"` answers in Redis keyed by `(matchId, lastSeq, normalizedQuestion)` so 10,000 fans asking `"top scorer?"` during the same ball hit the LLM at most once.
