import type {
  Ball,
  BatterStat,
  BowlerStat,
  InningsScorecard,
  Match,
  MatchScorecard,
} from '@krikbuzz/shared';
import { computeScorecard } from '../domain/scorecard.js';
import type { LlmClient } from './llmClient.js';

export interface MatchFacts {
  match: {
    id: string;
    title: string;
    teamA: string;
    teamB: string;
    status: string;
    currentInnings: number;
    oversLimit: number;
    totalBallsRecorded: number;
    resultText: string | null;
  };
  innings: Array<{
    innings: number;
    battingTeam: string;
    bowlingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    targetRuns: number | null;
    requiredRunRate: number | null;
    extras: InningsScorecard['extras'];
    batters: BatterStat[];
    bowlers: BowlerStat[];
    fallOfWickets: InningsScorecard['fallOfWickets'];
    recentOvers: Array<{ overNum: number; runs: number; wickets: number }>;
  }>;
  highlights: {
    topScorer: (BatterStat & { innings: number; team: string }) | null;
    bestBowler: (BowlerStat & { innings: number; team: string }) | null;
    mostSixes: (BatterStat & { innings: number; team: string }) | null;
    mostFours: (BatterStat & { innings: number; team: string }) | null;
  };
  recentDeliveries: Array<{
    seq: number;
    innings: number;
    over: string;
    batter: string;
    bowler: string;
    runsTotal: number;
    extraType: Ball['extraType'];
    isWicket: boolean;
    wicketKind: Ball['wicketKind'];
  }>;
}

export function buildMatchFacts(
  match: Match,
  balls: Ball[],
  scorecard: MatchScorecard = computeScorecard(match, balls),
): MatchFacts {
  const inningsList: InningsScorecard[] = [scorecard.innings1];
  if (scorecard.innings2) {
    inningsList.push(scorecard.innings2);
  }

  const allBatters: Array<BatterStat & { innings: number; team: string }> = [];
  const allBowlers: Array<BowlerStat & { innings: number; team: string }> = [];

  for (const inn of inningsList) {
    for (const b of inn.batters) {
      allBatters.push({ ...b, innings: inn.innings, team: inn.battingTeam });
    }
    for (const bw of inn.bowlers) {
      allBowlers.push({ ...bw, innings: inn.innings, team: inn.bowlingTeam });
    }
  }

  const topScorer =
    [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
  const bestBowler =
    [...allBowlers].sort(
      (a, b) => b.wickets - a.wickets || a.runs - b.runs || a.economy - b.economy,
    )[0] ?? null;
  const mostSixes =
    [...allBatters]
      .filter((b) => b.sixes > 0)
      .sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0] ?? null;
  const mostFours =
    [...allBatters]
      .filter((b) => b.fours > 0)
      .sort((a, b) => b.fours - a.fours || b.runs - a.runs)[0] ?? null;

  const sortedBalls = [...balls].sort((a, b) => a.seq - b.seq);

  return {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      currentInnings: match.currentInnings,
      oversLimit: match.oversLimit,
      totalBallsRecorded: sortedBalls.length,
      resultText: scorecard.resultText,
    },
    innings: inningsList.map((inn) => ({
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      targetRuns: inn.targetRuns,
      requiredRunRate: inn.requiredRunRate,
      extras: inn.extras,
      batters: inn.batters,
      bowlers: inn.bowlers,
      fallOfWickets: inn.fallOfWickets,
      recentOvers: inn.recentOvers.map((o) => ({
        overNum: o.overNum,
        runs: o.runs,
        wickets: o.wickets,
      })),
    })),
    highlights: {
      topScorer,
      bestBowler,
      mostSixes,
      mostFours,
    },
    recentDeliveries: sortedBalls.slice(-6).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      over: `${b.overNum}.${b.ballInOver}`,
      batter: b.batter,
      bowler: b.bowler,
      runsTotal: b.runsBatter + b.runsExtras,
      extraType: b.extraType,
      isWicket: b.isWicket,
      wicketKind: b.wicketKind,
    })),
  };
}

const OUT_OF_SCOPE_PATTERNS: Array<{ pattern: RegExp; topic: string }> = [
  { pattern: /\b(weather|rain|forecast|temperature|humidity)\b/i, topic: 'weather conditions' },
  { pattern: /\b(toss|who won the toss)\b/i, topic: 'toss details' },
  { pattern: /\b(pitch report|stadium|venue|crowd|attendance|umpire|referee)\b/i, topic: 'venue, pitch, or officials' },
  { pattern: /\b(who will win|predict|odds|betting|chances|probability|next ball)\b/i, topic: 'future outcome predictions or odds' },
  { pattern: /\b(age|salary|net worth|ipl|career|world cup|ranking|wife|coach)\b/i, topic: 'off-match biography or career history' },
];

export function detectOutOfScopeTopic(question: string): string | null {
  for (const entry of OUT_OF_SCOPE_PATTERNS) {
    if (entry.pattern.test(question)) {
      return entry.topic;
    }
  }
  return null;
}

/**
 * Verifies that any numeric stat in an LLM answer is grounded in `facts`.
 */
export function areNumbersGroundedInFacts(answer: string, facts: MatchFacts): boolean {
  const factsSerialized = JSON.stringify(facts);
  const allowedBaseNumbers = new Set(['0', '1', '2', '3', '4', '6']);

  // Extract standalone integer/decimal tokens from the facts JSON.
  const factNums = new Set(factsSerialized.match(/\b\d+(?:\.\d+)?\b/g) ?? []);
  const answerNums = answer.match(/\b\d+(?:\.\d+)?\b/g) ?? [];

  for (const num of answerNums) {
    if (allowedBaseNumbers.has(num)) continue;
    if (factNums.has(num)) continue;
    // Allow integer part of a decimal stat (e.g. "25" when "25.0" or "25.5" is present)
    const intPart = num.split('.')[0];
    if (factNums.has(intPart) || factNums.has(`${num}.0`)) continue;
    return false;
  }
  return true;
}

function findPlayerMatch<T extends { name: string }>(
  players: T[],
  questionLower: string,
): T | undefined {
  return players.find((p) => {
    const full = p.name.toLowerCase();
    const parts = full.replace(/\./g, '').split(/\s+/).filter((t) => t.length >= 3);
    return questionLower.includes(full) || parts.some((part) => questionLower.includes(part));
  });
}

export function answerFromFactsDeterministically(
  question: string,
  facts: MatchFacts,
): string {
  const q = question.toLowerCase().trim();
  const outOfScope = detectOutOfScopeTopic(q);
  if (outOfScope) {
    return `I cannot answer questions about ${outOfScope}. I only have access to the recorded ball-by-ball match data (${facts.match.title}).`;
  }

  if (facts.match.totalBallsRecorded === 0) {
    return `No deliveries have been bowled yet in ${facts.match.title}, so no match stats are recorded yet.`;
  }

  const activeInnings = facts.innings[facts.innings.length - 1];

  // Top scorer / leading run-scorer
  if (
    /\b(top\s*scorer|highest\s*(run|scorer)|most\s*runs|leading\s*(batter|batsman|scorer))\b/i.test(
      q,
    )
  ) {
    const top = facts.highlights.topScorer;
    if (!top) {
      return 'No batter statistics are recorded yet.';
    }
    const status = top.isOut ? `out (${top.wicketKind ?? 'dismissed'})` : 'not out';
    return `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}, ${status}).`;
  }

  // Best bowler / most wickets
  if (/\b(best\s*bowler|top\s*bowler|most\s*wickets|leading\s*wicket)\b/i.test(q)) {
    const best = facts.highlights.bestBowler;
    if (!best) {
      return 'No bowler statistics are recorded yet.';
    }
    return `${best.name} (${best.team}) is the leading bowler with ${best.wickets} wicket${
      best.wickets === 1 ? '' : 's'
    } for ${best.runs} runs in ${best.overs} overs (economy ${best.economy}).`;
  }

  // Sixes / fours
  if (/\b(most\s*sixes|sixes)\b/i.test(q)) {
    const sixLeader = facts.highlights.mostSixes;
    return sixLeader
      ? `${sixLeader.name} (${sixLeader.team}) has hit the most sixes with ${sixLeader.sixes}.`
      : 'No sixes have been hit in the recorded deliveries so far.';
  }

  if (/\b(most\s*fours|fours|boundaries)\b/i.test(q)) {
    const fourLeader = facts.highlights.mostFours;
    return fourLeader
      ? `${fourLeader.name} (${fourLeader.team}) leads with ${fourLeader.fours} four${
          fourLeader.fours === 1 ? '' : 's'
        }.`
      : 'No fours have been hit in the recorded deliveries so far.';
  }

  // Target / required run rate
  if (/\b(target|need|required|rrr|chase)\b/i.test(q)) {
    const inn2 = facts.innings.find((i) => i.innings === 2);
    if (!inn2 || inn2.targetRuns === null) {
      return `Innings 1 is underway (${activeInnings.battingTeam} ${activeInnings.runs}/${activeInnings.wickets} in ${activeInnings.overs} overs); no chase target has been set yet.`;
    }
    const remaining = Math.max(0, inn2.targetRuns - inn2.runs);
    return `${inn2.battingTeam} are chasing ${inn2.targetRuns} and currently have ${inn2.runs}/${inn2.wickets} in ${inn2.overs} overs (${remaining} runs needed${
      inn2.requiredRunRate !== null ? `, RRR ${inn2.requiredRunRate}` : ''
    }).`;
  }

  // Extras
  if (/\bextras?\b/i.test(q)) {
    return `${activeInnings.battingTeam} innings extras: ${activeInnings.extras.total} total (wides: ${activeInnings.extras.wide}, no-balls: ${activeInnings.extras.noBall}, byes: ${activeInnings.extras.bye}, leg-byes: ${activeInnings.extras.legBye}).`;
  }

  // Fall of wickets
  if (/\b(wickets?|fall\s*of\s*wickets?|fow|dismissed|out)\b/i.test(q)) {
    if (activeInnings.fallOfWickets.length === 0) {
      return `No wickets have fallen yet in ${activeInnings.battingTeam}'s innings (${activeInnings.runs}/0 in ${activeInnings.overs} overs).`;
    }
    const list = activeInnings.fallOfWickets
      .map((f) => `${f.wicketNum}-${f.runs} (${f.batter}, ${f.overs} ov)`)
      .join(', ');
    return `${activeInnings.battingTeam} have lost ${activeInnings.wickets} wicket${
      activeInnings.wickets === 1 ? '' : 's'
    }: ${list}.`;
  }

  // Specific player lookup
  const allBatters = facts.innings.flatMap((i) => i.batters);
  const matchedBatter = findPlayerMatch(allBatters, q);
  if (matchedBatter) {
    return `${matchedBatter.name} scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}, ${
      matchedBatter.isOut ? `out: ${matchedBatter.wicketKind ?? 'dismissed'}` : 'not out'
    }).`;
  }

  const allBowlers = facts.innings.flatMap((i) => i.bowlers);
  const matchedBowler = findPlayerMatch(allBowlers, q);
  if (matchedBowler) {
    return `${matchedBowler.name} has bowled ${matchedBowler.overs} overs, conceding ${matchedBowler.runs} runs for ${matchedBowler.wickets} wicket${
      matchedBowler.wickets === 1 ? '' : 's'
    } (economy ${matchedBowler.economy}).`;
  }

  // Score / run rate / status / summary
  if (/\b(score|scorecard|status|run\s*rate|crr|overs?|who\s+is\s+winning|result|summary)\b/i.test(q)) {
    const scoreLine = `${activeInnings.battingTeam}: ${activeInnings.runs}/${activeInnings.wickets} in ${activeInnings.overs} overs (CRR ${activeInnings.runRate}).`;
    return facts.match.resultText ? `${scoreLine} Result: ${facts.match.resultText}.` : scoreLine;
  }

  // Strict refusal for anything that cannot be confidently answered from stored stats
  return `I cannot answer that from the stored match data for ${facts.match.title}. Try asking about the score, overs, run rate, top scorer, best bowler, wickets, extras, or a player's stats.`;
}

export async function askTheMatch(
  question: string,
  match: Match,
  balls: Ball[],
  llmClient: LlmClient,
): Promise<string> {
  const scorecard = computeScorecard(match, balls);
  const facts = buildMatchFacts(match, balls, scorecard);

  const outOfScope = detectOutOfScopeTopic(question);
  if (outOfScope) {
    return `I cannot answer questions about ${outOfScope}. I only answer using the recorded ball-by-ball data for ${match.title}.`;
  }

  if (facts.match.totalBallsRecorded === 0) {
    return `No deliveries have been bowled yet in ${match.title}, so there are no stored match statistics to answer that question.`;
  }

  if (llmClient.isConfigured()) {
    const llmAnswer = await llmClient.generateText({
      systemPrompt: [
        'You are dreamdevKrickbuzz AI Match Analyst.',
        'Answer the user question using ONLY the verified JSON match facts provided below.',
        'STRICT RULES:',
        '1. NEVER invent, estimate, or extrapolate any number, player name, or stat not present in the JSON.',
        '2. If the JSON facts do not contain enough information to answer the question, explicitly refuse by stating what is missing from the recorded match data.',
        '3. Keep the answer concise (1-3 sentences).',
      ].join('\n'),
      userPrompt: `Verified Match Facts:\n${JSON.stringify(facts)}\n\nQuestion: ${question}`,
      maxTokens: 180,
      temperature: 0,
      timeoutMs: 4500,
    });

    if (llmAnswer && areNumbersGroundedInFacts(llmAnswer, facts)) {
      return llmAnswer;
    }
  }

  return answerFromFactsDeterministically(question, facts);
}
