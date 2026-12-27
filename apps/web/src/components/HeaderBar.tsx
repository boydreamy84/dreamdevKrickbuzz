import type { UserPublic } from '@krikbuzz/shared';
import type { ConnectionState } from '../hooks/useMatchStream';

interface HeaderBarProps {
  matchTitle: string;
  connectionState: ConnectionState;
  user: UserPublic | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  wicketAlertsEnabled?: boolean;
  onToggleWicketAlerts?: () => void;
}

const CONNECTION_BADGE: Record<
  ConnectionState,
  { label: string; dotClass: string; badgeClass: string }
> = {
  live: {
    label: 'LIVE',
    dotClass: 'bg-emerald-400 animate-pulse',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  syncing: {
    label: 'SYNCING MISSED BALLS',
    dotClass: 'bg-amber-400 animate-ping',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  connecting: {
    label: 'CONNECTING',
    dotClass: 'bg-sky-400 animate-pulse',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  reconnecting: {
    label: 'RECONNECTING',
    dotClass: 'bg-amber-400 animate-pulse',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  offline: {
    label: 'OFFLINE CACHE',
    dotClass: 'bg-rose-400',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
};

export function HeaderBar({
  matchTitle,
  connectionState,
  user,
  onOpenAuth,
  onLogout,
  wicketAlertsEnabled,
  onToggleWicketAlerts,
}: HeaderBarProps) {
  const badge = CONNECTION_BADGE[connectionState];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#070c11]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-500/40">
            <span className="font-mono-score text-sm font-bold text-emerald-400">
              DK
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold tracking-tight text-white">
                dreamdevKrickbuzz
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wider ${badge.badgeClass}`}
                role="status"
                aria-live="polite"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
                {badge.label}
              </span>
            </div>
            <p className="truncate text-xs text-slate-400">{matchTitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onToggleWicketAlerts && (
            <button
              type="button"
              onClick={onToggleWicketAlerts}
              aria-pressed={wicketAlertsEnabled}
              title={
                wicketAlertsEnabled
                  ? 'Disable wicket alerts'
                  : 'Enable wicket alerts'
              }
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                wicketAlertsEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-600'
              }`}
            >
              <span>{wicketAlertsEnabled ? '🔔 Wicket Alerts On' : '🔕 Wicket Alerts'}</span>
            </button>
          )}

          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex flex-col items-end">
                <span className="text-xs font-semibold text-slate-100">
                  {user.name}
                </span>
                <span className="text-[10px] uppercase tracking-wider text-emerald-400">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-[#070c11]"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
