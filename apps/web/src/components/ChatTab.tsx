import type { ChatMessage, UserPublic } from '@krikbuzz/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';

interface ChatTabProps {
  matchId: string;
  user: UserPublic | null;
  token: string | null;
  messages: ChatMessage[];
  onRequireAuth: () => void;
}

export function ChatTab({
  matchId,
  user,
  token,
  messages,
  onRequireAuth,
}: ChatTabProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user || !token) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setErrorBanner(null);
    try {
      await api.sendChat(matchId, token, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setErrorBanner(
            `Blocked by moderation: ${err.reason ?? 'Abusive language is not allowed.'}`,
          );
        } else if (err.status === 429) {
          const wait = err.retryAfterSeconds ? ` Try again in ${err.retryAfterSeconds}s.` : '';
          setErrorBanner(`Rate limit reached (5 msgs / 10s).${wait}`);
        } else {
          setErrorBanner(err.message);
        }
      } else {
        setErrorBanner('Failed to send chat message.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Live Fan Chat"
      className="flex h-[460px] flex-col rounded-2xl border border-slate-800 bg-[#0b121a]"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-white">Fan Stand Chat</h2>
          <p className="text-[11px] text-slate-400">
            AI-moderated • 5 msgs / 10s limit
          </p>
        </div>
        <span className="font-mono-score text-[11px] text-slate-500">
          {messages.length} msgs
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-4">
            <p className="text-xs font-semibold text-slate-300">
              Stadium chat is quiet so far
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Drop a cheer or react to the next delivery!
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user?.id === m.userId;
            return (
              <div
                key={m.id}
                className={`rounded-xl border px-3 py-2 text-xs ${
                  isMine
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-slate-800/80 bg-slate-900/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-bold ${
                      isMine ? 'text-emerald-300' : 'text-slate-200'
                    }`}
                  >
                    {m.userName}
                  </span>
                  <span className="font-mono-score text-[10px] text-slate-500">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="mt-1 text-slate-200 break-words">{m.text}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="mx-3 mb-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          {errorBanner}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="border-t border-slate-800 p-3 flex items-center gap-2"
      >
        {user ? (
          <>
            <label htmlFor="fan-chat-input" className="sr-only">
              Write a fan chat message
            </label>
            <input
              id="fan-chat-input"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder="Cheer on the match…"
              disabled={sending}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || text.trim().length === 0}
              className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {sending ? 'Sending' : 'Send'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onRequireAuth}
            className="w-full rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/15"
          >
            Sign in to join fan chat
          </button>
        )}
      </form>
    </section>
  );
}
