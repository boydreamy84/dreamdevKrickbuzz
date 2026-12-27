import type { Ball, Match, MatchScorecard } from '@krikbuzz/shared';
import { areNumbersGroundedInFacts, buildMatchFacts } from './askMatch.js';
import type { LlmClient } from './llmClient.js';

export interface GeneratedInningsSummary {
  summary: string;
  highlights: [string, string, string];
}

export function buildDeterministicInningsSummary(
  match: Match,
  balls: Ball[],
  scorecard: MatchScorecard,
  inningsNum: number,
): GeneratedInningsSummary {
  const inn = inningsNum === 2 && scorecard.innings2 ? scorecard.innings2 : scorecard.innings1;
  const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bestBowler = [...inn.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs,
  )[0];
  const bestOver = [...inn.recentOvers].sort((a, b) => b.runs - a.runs)[0];

  const summary = `${inn.battingTeam} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs (CRR ${inn.runRate}) against ${inn.bowlingTeam}.`;

  const h1 = topBatter
    ? `Top batter: ${topBatter.name} scored ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours}x4, ${topBatter.sixes}x6).`
    : `Team total: ${inn.battingTeam} finished on ${inn.runs}/${inn.wickets}.`;

  const h2 = bestBowler
    ? `Leading bowler: ${bestBowler.name} took ${bestBowler.wickets} for ${bestBowler.runs} in ${bestBowler.overs} overs (ECO ${bestBowler.economy}).`
    : `Extras conceded: ${inn.extras.total} across the innings.`;

  const h3 =
    inningsNum === 1
      ? `${inn.bowlingTeam} need ${inn.runs + 1} runs to win.`
      : scorecard.resultText
        ? scorecard.resultText
        : bestOver
          ? `Peak over: Over ${bestOver.overNum + 1} produced ${bestOver.runs} runs.`
          : `${balls.length} total match deliveries recorded.`;

  return {
    summary,
    highlights: [h1, h2, h3],
  };
}

/**
 * Generates a grounded innings summary with 3 key highlights using only DB-verified facts.
 */
export async function generateInningsSummary(
  match: Match,
  balls: Ball[],
  scorecard: MatchScorecard,
  inningsNum: number,
  llmClient: LlmClient,
): Promise<GeneratedInningsSummary> {
  const fallback = buildDeterministicInningsSummary(match, balls, scorecard, inningsNum);
  if (!llmClient.isConfigured()) {
    return fallback;
  }

  const facts = buildMatchFacts(match, balls, scorecard);
  const raw = await llmClient.generateText({
    systemPrompt: [
      'You are dreamdevKrickbuzz AI Match Summarizer.',
      'Return ONLY JSON matching {"summary":"1 sentence","highlights":["bullet 1","bullet 2","bullet 3"]}.',
      'Use ONLY verified numbers and names from the JSON match facts. Never invent stats.',
    ].join('\n'),
    userPrompt: `Summarize Innings ${inningsNum} from these verified facts:\n${JSON.stringify(facts)}`,
    maxTokens: 240,
    temperature: 0.2,
    timeoutMs: 4500,
  });

  if (!raw) {
    return fallback;
  }

  try {
    const matchJson = /\{[\s\S]*\}/.exec(raw);
    if (!matchJson) return fallback;
    const parsed = JSON.parse(matchJson[0]) as {
      summary?: string;
      highlights?: string[];
    };
    if (
      typeof parsed.summary !== 'string' ||
      !Array.isArray(parsed.highlights) ||
      parsed.highlights.length !== 3
    ) {
      return fallback;
    }

    const combinedText = `${parsed.summary} ${parsed.highlights.join(' ')}`;
    if (!areNumbersGroundedInFacts(combinedText, facts)) {
      return fallback;
    }

    return {
      summary: parsed.summary.trim(),
      highlights: [
        String(parsed.highlights[0]).trim(),
        String(parsed.highlights[1]).trim(),
        String(parsed.highlights[2]).trim(),
      ],
    };
  } catch {
    return fallback;
  }
}
