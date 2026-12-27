import type { Ball } from '@krikbuzz/shared';
import type { LlmClient } from './llmClient.js';

export function buildFallbackBallCommentary(ball: Ball): string {
  const overLabel = `${ball.overNum}.${ball.ballInOver}`;
  const matchup = `${ball.bowler} to ${ball.batter}`;

  if (ball.isWicket) {
    const kindLabel = ball.wicketKind ? ball.wicketKind.replace('_', ' ') : 'out';
    return `${overLabel}: ${matchup} — WICKET (${kindLabel})! Big breakthrough for the bowling side.`;
  }
  if (ball.extraType === 'wide') {
    const total = ball.runsBatter + ball.runsExtras;
    return `${overLabel}: ${matchup} — Wide ball, ${total} extra run${total === 1 ? '' : 's'} added.`;
  }
  if (ball.extraType === 'no_ball') {
    const total = ball.runsBatter + ball.runsExtras;
    return `${overLabel}: ${matchup} — No-ball! ${total} run${total === 1 ? '' : 's'} from the delivery.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'leg_bye') {
    const label = ball.extraType === 'bye' ? 'Bye' : 'Leg-bye';
    return `${overLabel}: ${matchup} — ${ball.runsExtras} ${label}${ball.runsExtras === 1 ? '' : 's'} taken.`;
  }
  if (ball.runsBatter === 6) {
    return `${overLabel}: ${matchup} — SIX! Launched cleanly over the boundary rope.`;
  }
  if (ball.runsBatter === 4) {
    return `${overLabel}: ${matchup} — FOUR! Timed crisply into the gap for a boundary.`;
  }
  if (ball.runsBatter === 0) {
    return `${overLabel}: ${matchup} — Dot ball, tight line keeps the batter quiet.`;
  }
  return `${overLabel}: ${matchup} — ${ball.runsBatter} run${ball.runsBatter === 1 ? '' : 's'} added to the total.`;
}

function sanitizeSingleLine(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Generates one crisp line of commentary using ONLY the single delivery's data.
 * Never throws; falls back cleanly to deterministic ball commentary.
 */
export async function generateBallCommentary(
  ball: Ball,
  llmClient: LlmClient,
): Promise<string> {
  if (!llmClient.isConfigured()) {
    return buildFallbackBallCommentary(ball);
  }

  const ballPayload = {
    over: `${ball.overNum}.${ball.ballInOver}`,
    innings: ball.innings,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    isWicket: ball.isWicket,
    wicketKind: ball.wicketKind,
  };

  const generated = await llmClient.generateText({
    systemPrompt:
      'You are a live cricket TV commentator. Write EXACTLY ONE lively broadcast sentence (max 22 words) describing ONLY the single ball provided in JSON. Do NOT invent total scores, strike rates, career stats, venue, or anything not in the JSON.',
    userPrompt: `Ball data: ${JSON.stringify(ballPayload)}`,
    maxTokens: 70,
    temperature: 0.4,
    timeoutMs: 3000,
  });

  if (!generated) {
    return buildFallbackBallCommentary(ball);
  }

  const cleaned = sanitizeSingleLine(generated);
  if (!cleaned || cleaned.length > 220) {
    return buildFallbackBallCommentary(ball);
  }
  return cleaned;
}
