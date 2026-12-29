import { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Send,
  Sparkles,
  Settings,
  Trash2,
  Square,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_KILO_MODEL,
  buildChatContext,
  askKiloAi,
  readKiloSettings,
  writeKiloSettings,
} from '../utils/kiloAi.js';

const STARTER_PROMPTS = [
  'Summarize this chat',
  'Key plans & dates',
  'Funny or memorable moments',
  'Who texts more?',
];

/**
 * Mobile-first Ask AI sheet/drawer for chatting with Kilo AI Gateway's free
 * routing model (`kilo-auto/free`) grounded in the active chat's real messages.
 */
export default function AskAiSheet({
  meta,
  messages,
  history,
  onHistoryChange,
  onClose,
}) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState(readKiloSettings);
  const [copiedId, setCopiedId] = useState(null);
  const [lastScope, setLastScope] = useState(null);
  const abortRef = useRef(null);
  const listEndRef = useRef(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history.length, loading]);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      writeKiloSettings(next);
      return next;
    });
  }, []);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }, []);

  const handleSend = useCallback(async (rawText) => {
    const prompt = (rawText ?? input).trim();
    if (!prompt || loading) return;

    setError(null);
    setInput('');
    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    const nextHistory = [...history, userMsg];
    onHistoryChange(nextHistory);

    const { contextText, includedCount, totalCount } = buildChatContext(meta, messages, prompt);
    setLastScope({ includedCount, totalCount });

    const systemMessage = {
      role: 'system',
      content: [
        'You are a helpful, concise assistant analyzing a personal chat history.',
        'Answer strictly using the chat excerpts provided below. If something is not in the excerpts, say so honestly.',
        'Keep formatting clean and easy to read on a mobile screen.',
        '',
        contextText,
      ].join('\n'),
    };

    const recentTurns = nextHistory
      .slice(-8)
      .map((item) => ({
        role: item.role,
        content: item.text,
      }));

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const reply = await askKiloAi({
        messages: [systemMessage, ...recentTurns],
        apiKey: settings.apiKey,
        model: settings.model,
        signal: controller.signal,
      });
      onHistoryChange([
        ...nextHistory,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: reply.text,
          model: reply.model,
        },
      ]);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Failed to get an AI response.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  }, [input, loading, history, onHistoryChange, meta, messages, settings.apiKey, settings.model]);

  const handleCopy = useCallback((id, text) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }).catch(() => {});
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-xs md:flex-row md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Ask AI about ${meta.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-ig-border bg-ig-bg text-ig-text-primary shadow-2xl md:h-full md:max-w-md md:rounded-none md:border-l md:border-t-0">
        {/* Mobile grab indicator */}
        <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-ig-border-light" />
        </div>

        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full ig-gradient text-white">
              <Sparkles size={16} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-ig-text-primary">Ask AI</h2>
              <p className="truncate text-[11px] text-ig-text-tertiary">
                {meta.title} · {settings.model || DEFAULT_KILO_MODEL}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                settingsOpen ? 'bg-accent/15 text-accent' : 'text-ig-text-secondary hover:bg-ig-surface-hover'
              }`}
              aria-label="AI settings"
              title="AI model & optional API key"
            >
              <Settings size={17} />
            </button>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  handleStop();
                  onHistoryChange([]);
                  setError(null);
                  setLastScope(null);
                }}
                className="flex h-9 w-9 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
                aria-label="Clear AI conversation"
                title="Clear conversation"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
              aria-label="Close Ask AI"
            >
              <X size={19} />
            </button>
          </div>
        </header>

        {/* Collapsible Kilo settings */}
        {settingsOpen && (
          <div className="shrink-0 border-b border-ig-border bg-ig-surface px-4 py-3 text-xs">
            <div className="flex flex-col gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-ig-text-secondary">Kilo model</span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={settings.model}
                    onChange={(e) => updateSettings({ model: e.target.value })}
                    placeholder={DEFAULT_KILO_MODEL}
                    className="min-h-9 flex-1 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => updateSettings({ model: DEFAULT_KILO_MODEL })}
                    className="min-h-9 rounded-lg border border-ig-border px-2.5 text-[11px] font-medium text-ig-text-secondary hover:text-ig-text-primary"
                  >
                    Default
                  </button>
                </div>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-semibold text-ig-text-secondary">
                  Optional Kilo API key (stored locally only)
                </span>
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) => updateSettings({ apiKey: e.target.value })}
                  placeholder="Leave blank for anonymous free access if supported"
                  className="min-h-9 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
                />
              </label>
              <p className="text-[11px] text-ig-text-tertiary">
                Messages are sent directly from your browser to Kilo AI Gateway when you ask a question.
              </p>
            </div>
          </div>
        )}

        {/* Messages area */}
        <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          {lastScope && (
            <p className="mb-3 text-center text-[11px] text-ig-text-tertiary">
              Reading {lastScope.includedCount.toLocaleString()} relevant messages of {lastScope.totalCount.toLocaleString()}
            </p>
          )}

          {history.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/15 text-accent">
                <Sparkles size={22} />
              </div>
              <div>
                <p className="text-sm font-semibold text-ig-text-primary">
                  Ask anything about {meta.title}
                </p>
                <p className="mt-1 max-w-xs text-xs text-ig-text-secondary">
                  Powered by Kilo AI ({settings.model || DEFAULT_KILO_MODEL}). Automatically searches {meta.messageCount.toLocaleString()} messages in this chat.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {STARTER_PROMPTS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleSend(chip)}
                    className="min-h-9 rounded-full border border-ig-border bg-ig-surface px-3.5 py-1.5 text-xs font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {history.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      item.role === 'user'
                        ? 'bg-accent-solid text-white'
                        : 'border border-ig-border bg-ig-surface text-ig-text-primary'
                    }`}
                  >
                    {item.text}
                  </div>
                  {item.role === 'assistant' && (
                    <div className="mt-1 flex items-center gap-2 px-1 text-[10px] text-ig-text-tertiary">
                      {item.model && <span>{item.model}</span>}
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, item.text)}
                        className="flex items-center gap-1 hover:text-ig-text-primary"
                        aria-label="Copy response"
                      >
                        {copiedId === item.id ? <Check size={11} /> : <Copy size={11} />}
                        <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {loading && (
            <div className="mt-3 flex items-center gap-2 text-xs text-ig-text-secondary">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />
              <span>Reading messages & thinking…</span>
            </div>
          )}

          {error && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-xs text-danger">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Input bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex shrink-0 items-center gap-2 border-t border-ig-border bg-ig-bg px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about this chat…"
            className="min-h-11 flex-1 rounded-full border border-ig-border bg-ig-surface px-4 text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none"
            aria-label="Ask AI a question about this chat"
          />
          {loading ? (
            <button
              type="button"
              onClick={handleStop}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ig-surface-elevated text-ig-text-primary hover:bg-ig-surface-hover"
              aria-label="Stop generating"
            >
              <Square size={16} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-solid text-white transition-opacity disabled:opacity-40"
              aria-label="Send message to AI"
            >
              <Send size={17} />
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
