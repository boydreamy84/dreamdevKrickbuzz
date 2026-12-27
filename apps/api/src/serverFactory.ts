import http from 'node:http';
import { createAppWithContext, type AppContext, type AppDependencies } from './app.js';
import { WsHub, type WsHubOptions } from './ws/wsHub.js';

export interface MatchServerBundle extends AppContext {
  server: http.Server;
  wsHub: WsHub;
}

export function createMatchServer(
  deps: AppDependencies = {},
  wsOptions: WsHubOptions = {},
): MatchServerBundle {
  let wsHub: WsHub | null = null;

  const ctx = createAppWithContext({
    ...deps,
    onLeaderboardUpdated: (matchId, leaderboard) => {
      deps.onLeaderboardUpdated?.(matchId, leaderboard);
      wsHub?.broadcast(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard,
      });
    },
    onChatMessage: (matchId, message) => {
      deps.onChatMessage?.(matchId, message);
      wsHub?.broadcast(matchId, {
        type: 'chat',
        matchId,
        message,
      });
    },
    onBallCommentary: (matchId, seq, commentary) => {
      deps.onBallCommentary?.(matchId, seq, commentary);
      wsHub?.broadcast(matchId, {
        type: 'commentary',
        matchId,
        seq,
        commentary,
      });
    },
    onInningsSummary: (matchId, summary) => {
      deps.onInningsSummary?.(matchId, summary);
      wsHub?.broadcast(matchId, {
        type: 'innings_summary',
        matchId,
        summary,
      });
    },
  });

  const server = http.createServer(ctx.app);
  wsHub = new WsHub(ctx.matchRepo, wsOptions);

  wsHub.attach(server);

  ctx.simulator.onBall((event) => {
    wsHub?.broadcastBall(event.match.id, event.ball);
  });

  return {
    ...ctx,
    server,
    wsHub,
  };
}
