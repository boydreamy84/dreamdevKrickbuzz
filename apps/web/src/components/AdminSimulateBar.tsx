import { useState } from 'react';
import { api, ApiError } from '../lib/api';

interface AdminSimulateBarProps {
  matchId: string;
  token: string;
}

export function AdminSimulateBar({ matchId, token }: AdminSimulateBarProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function trigger(payload: Parameters<typeof api.simulate>[2]) {
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.simulate(matchId, token, payload);
      setStatus(`Simulated seq #${res.ball.seq}`);
    } catch (err) {
      setStatus(err instanceof ApiError ? err.message : 'Simulation failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
          Admin Control
        </span>
        {status && <span className="font-mono-score text-xs text-slate-300">{status}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger({})}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-100 hover:border-slate-500 disabled:opacity-50"
        >
          +1 Ball
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger({ runsBatter: 4, extraType: null, isWicket: false })}
          className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
        >
          +4
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void trigger({ runsBatter: 6, extraType: null, isWicket: false })}
          className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
        >
          +6
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void trigger({
              runsBatter: 0,
              extraType: null,
              isWicket: true,
              wicketKind: 'caught',
            })
          }
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
        >
          +Wicket
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void trigger({ runsBatter: 0, runsExtras: 1, extraType: 'wide', isWicket: false })
          }
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
        >
          +Wide
        </button>
      </div>
    </div>
  );
}
