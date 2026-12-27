import type { Ball, UserPublic } from '@krikbuzz/shared';
import { useCallback, useEffect, useState } from 'react';
import { AdminSimulateBar } from './components/AdminSimulateBar';
import { AskMatchTab } from './components/AskMatchTab';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { HeaderBar } from './components/HeaderBar';
import { LiveFeedTab } from './components/LiveFeedTab';
import { PredictionsTab } from './components/PredictionsTab';
import { ScoreboardHero } from './components/ScoreboardHero';
import { useMatchStream } from './hooks/useMatchStream';
import { api } from './lib/api';

type MobileTab = 'feed' | 'predict' | 'chat' | 'ask';
type DesktopSideTab = 'predict' | 'chat' | 'ask';

const AUTH_TOKEN_KEY = 'krikbuzz_auth_token';
const AUTH_USER_KEY = 'krikbuzz_auth_user';
const WICKET_ALERTS_KEY = 'krikbuzz_wicket_alerts';

export default function App() {
  const matchId = 'demo';
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem(AUTH_TOKEN_KEY),
  );
  const [user, setUser] = useState<UserPublic | null>(() => {
    try {
      const raw = localStorage.getItem(AUTH_USER_KEY);
      return raw ? (JSON.parse(raw) as UserPublic) : null;
    } catch {
      return null;
    }
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('feed');
  const [desktopSideTab, setDesktopSideTab] = useState<DesktopSideTab>('predict');
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState<boolean>(
    () => localStorage.getItem(WICKET_ALERTS_KEY) === 'true',
  );
  const [wicketToast, setWicketToast] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api
      .me(token)
      .then((res) => {
        setUser(res.user);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
      })
      .catch(() => {
        setToken(null);
        setUser(null);
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(AUTH_USER_KEY);
      });
  }, [token]);

  const handleWicket = useCallback(
    (ball: Ball) => {
      if (!wicketAlertsEnabled) return;
      const msg = `WICKET! ${ball.batter} (${ball.wicketKind ?? 'out'}) by ${ball.bowler} at ${ball.overNum}.${ball.ballInOver} ov`;
      setWicketToast(msg);
      window.setTimeout(() => {
        setWicketToast((prev) => (prev === msg ? null : prev));
      }, 6000);

      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification('dreamdevKrickbuzz — Wicket!', {
            body: msg,
            icon: '/icon.svg',
            tag: `wicket-${ball.seq}`,
          });
        } catch {
          // Ignore Notification constructor restrictions in background contexts
        }
      }
    },
    [wicketAlertsEnabled],
  );

  async function handleToggleWicketAlerts() {
    if (wicketAlertsEnabled) {
      setWicketAlertsEnabled(false);
      localStorage.setItem(WICKET_ALERTS_KEY, 'false');
      return;
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => 'denied');
    }
    setWicketAlertsEnabled(true);
    localStorage.setItem(WICKET_ALERTS_KEY, 'true');
  }

  const {
    match,
    balls,
    scorecard,
    leaderboard,
    myPredictions,
    chatMessages,
    inningsSummaries,
    connectionState,
    loading,
    error,
    refreshPredictions,
    refreshMatch,
  } = useMatchStream(matchId, token, handleWicket);

  const latestBall = balls.length > 0 ? balls[balls.length - 1] : null;

  function handleAuthenticated(nextToken: string, nextUser: UserPublic) {
    setToken(nextToken);
    setUser(nextUser);
    localStorage.setItem(AUTH_TOKEN_KEY, nextToken);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(nextUser));
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  }

  return (
    <div className="min-h-screen bg-[#070c11] text-slate-100 pb-20 lg:pb-8">
      <HeaderBar
        matchTitle={match?.title ?? 'IND vs AUS — Live T20 Match Centre'}
        connectionState={connectionState}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        wicketAlertsEnabled={wicketAlertsEnabled}
        onToggleWicketAlerts={() => void handleToggleWicketAlerts()}
      />

      <main className="mx-auto max-w-7xl px-4 pt-4 space-y-4">
        {wicketToast && (
          <div
            role="status"
            aria-live="assertive"
            className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-200 shadow-lg"
          >
            <span>🔴 {wicketToast}</span>
            <button
              type="button"
              onClick={() => setWicketToast(null)}
              className="text-rose-300 hover:text-white"
              aria-label="Dismiss wicket alert"
            >
              ✕
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void refreshMatch()}
              className="rounded-lg border border-amber-400/40 px-2.5 py-1 font-semibold hover:bg-amber-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {user?.role === 'admin' && token && (
          <AdminSimulateBar matchId={matchId} token={token} />
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Primary Broadcast Column */}
          <div className="space-y-4 lg:col-span-7">
            <ScoreboardHero
              scorecard={scorecard}
              latestBall={latestBall}
              loading={loading}
            />

            <div className="hidden lg:block">
              <LiveFeedTab
                balls={balls}
                scorecard={scorecard}
                inningsSummaries={inningsSummaries}
                loading={loading}
              />
            </div>

            <div className="lg:hidden">
              {mobileTab === 'feed' && (
                <LiveFeedTab
                  balls={balls}
                  scorecard={scorecard}
                  inningsSummaries={inningsSummaries}
                  loading={loading}
                />
              )}
              {mobileTab === 'predict' && (
                <PredictionsTab
                  matchId={matchId}
                  user={user}
                  token={token}
                  balls={balls}
                  scorecard={scorecard}
                  leaderboard={leaderboard}
                  myPredictions={myPredictions}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onPredictionSubmitted={refreshPredictions}
                />
              )}
              {mobileTab === 'chat' && (
                <ChatTab
                  matchId={matchId}
                  user={user}
                  token={token}
                  messages={chatMessages}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}
              {mobileTab === 'ask' && <AskMatchTab matchId={matchId} />}
            </div>
          </div>

          {/* Right Interactive Engagement Column (Desktop) */}
          <aside className="hidden lg:block lg:col-span-5">
            <div className="sticky top-20 space-y-3">
              <div
                role="tablist"
                aria-label="Match engagement panels"
                className="grid grid-cols-3 rounded-2xl border border-slate-800 bg-[#0b121a] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'predict'}
                  onClick={() => setDesktopSideTab('predict')}
                  className={`rounded-xl py-2 text-xs font-bold transition ${
                    desktopSideTab === 'predict'
                      ? 'bg-slate-800 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Predict &amp; Rank
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'chat'}
                  onClick={() => setDesktopSideTab('chat')}
                  className={`rounded-xl py-2 text-xs font-bold transition ${
                    desktopSideTab === 'chat'
                      ? 'bg-slate-800 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Fan Chat
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={desktopSideTab === 'ask'}
                  onClick={() => setDesktopSideTab('ask')}
                  className={`rounded-xl py-2 text-xs font-bold transition ${
                    desktopSideTab === 'ask'
                      ? 'bg-slate-800 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Ask Match AI
                </button>
              </div>

              {desktopSideTab === 'predict' && (
                <PredictionsTab
                  matchId={matchId}
                  user={user}
                  token={token}
                  balls={balls}
                  scorecard={scorecard}
                  leaderboard={leaderboard}
                  myPredictions={myPredictions}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onPredictionSubmitted={refreshPredictions}
                />
              )}
              {desktopSideTab === 'chat' && (
                <ChatTab
                  matchId={matchId}
                  user={user}
                  token={token}
                  messages={chatMessages}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              )}
              {desktopSideTab === 'ask' && <AskMatchTab matchId={matchId} />}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile match sections"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-800 bg-[#070c11]/95 backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-4">
          {(
            [
              { id: 'feed', label: 'Live Feed' },
              { id: 'predict', label: 'Predict' },
              { id: 'chat', label: 'Fan Chat' },
              { id: 'ask', label: 'Ask AI' },
            ] as const
          ).map((tab) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`py-3 text-xs font-bold transition ${
                  active
                    ? 'text-emerald-400 border-t-2 border-emerald-400 bg-emerald-500/5'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
