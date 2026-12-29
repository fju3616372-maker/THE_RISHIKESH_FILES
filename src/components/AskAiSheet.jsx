import { useState, useRef, useEffect, useCallback } from 'react';
import {
  X,
  ArrowLeft,
  Send,
  Settings,
  Trash2,
  Square,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  FileText,
  ShieldAlert,
} from 'lucide-react';
import MathiAiRing from './MathiAiRing.jsx';
import {
  AUTO_MODEL_MODE,
  DEFAULT_MODEL_LABEL,
  buildChatContext,
  composeMathiSystemPrompt,
  askMathiAi,
  loadPromptMd,
  fetchLlm7Models,
  readMathiSettings,
  writeMathiSettings,
} from '../utils/mathiAi.js';

const CHAT_STARTER_PROMPTS = [
  'Summarize this chat',
  'Key plans & dates',
  'Funny or memorable moments',
  'Who texts more?',
];

const STANDALONE_STARTER_PROMPTS = [
  'Who are you, Mathi AI?',
  'Give me a witty roast of group chats',
  'Help me brainstorm trip ideas for Rishikesh',
  'Write a quick reply to an awkward text',
];

const QUICK_MODELS = [
  { id: AUTO_MODEL_MODE, label: 'Auto (Kilo first)' },
  { id: 'kilo-auto/free', label: 'kilo-auto/free' },
  { id: 'gpt-oss-120b', label: 'gpt-oss-120b' },
  { id: 'codestral', label: 'codestral' },
  { id: 'qwen', label: 'qwen' },
  { id: 'deepseek', label: 'deepseek' },
  { id: 'openai', label: 'openai (G4F)' },
  { id: 'qwen-coder', label: 'qwen-coder' },
];

/**
 * Mathi AI (parody of Meta AI) interface.
 * Renders as a sheet/drawer inside a chat (`variant="sheet"`) OR as a full
 * pinned DM thread (`variant="pane"`) right inside the Messages inbox.
 */
export default function AskAiSheet({
  meta = null,
  messages = null,
  history,
  onHistoryChange,
  onClose,
  variant = 'sheet',
}) {
  const isChatScoped = Boolean(meta && Array.isArray(messages));
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [attemptLabel, setAttemptLabel] = useState('');
  const [error, setError] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState(readMathiSettings);
  const [copiedId, setCopiedId] = useState(null);
  const [lastScope, setLastScope] = useState(null);
  const [promptInfo, setPromptInfo] = useState({ text: '', loaded: false, checked: false });
  const [liveModels, setLiveModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState(null);
  const abortRef = useRef(null);
  const listEndRef = useRef(null);

  const refreshPromptMd = useCallback(async () => {
    const res = await loadPromptMd();
    setPromptInfo({ text: res.text, loaded: res.loaded, checked: true });
    return res.text;
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPromptMd().then((res) => {
      if (!cancelled) {
        setPromptInfo({ text: res.text, loaded: res.loaded, checked: true });
      }
    }).catch(() => {
      if (!cancelled) {
        setPromptInfo({ text: '', loaded: false, checked: true });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history.length, loading]);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      writeMathiSettings(next);
      return next;
    });
  }, []);

  const handleLoadLiveModels = useCallback(async () => {
    setLoadingModels(true);
    setModelsError(null);
    try {
      const ids = await fetchLlm7Models();
      setLiveModels(ids.slice(0, 16));
      if (ids.length === 0) setModelsError('No active models returned by LLM7.io.');
    } catch (err) {
      setModelsError(err?.message || 'Could not query LLM7.io models.');
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setAttemptLabel('');
  }, []);

  const handleSend = useCallback(async (rawText) => {
    const prompt = (rawText ?? input).trim();
    if (!prompt || loading) return;

    setError(null);
    setInput('');
    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: prompt };
    const nextHistory = [...history, userMsg];
    onHistoryChange(nextHistory);

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setAttemptLabel('Loading PROMPT.md…');

    try {
      // Always re-read PROMPT.md live so edits take effect immediately
      const latestPromptRes = await loadPromptMd(controller.signal);
      setPromptInfo({ text: latestPromptRes.text, loaded: latestPromptRes.loaded, checked: true });

      let chatContext = '';
      if (isChatScoped) {
        const ctx = buildChatContext(meta, messages, prompt);
        chatContext = ctx.contextText;
        setLastScope({ includedCount: ctx.includedCount, totalCount: ctx.totalCount });
      } else {
        setLastScope(null);
      }

      const systemMessage = {
        role: 'system',
        content: composeMathiSystemPrompt({
          promptMdText: latestPromptRes.text,
          chatContext,
        }),
      };

      const recentTurns = nextHistory
        .slice(-10)
        .map((item) => ({
          role: item.role,
          content: item.text,
        }));

      const reply = await askMathiAi({
        messages: [systemMessage, ...recentTurns],
        preferredModel: settings.preferredModel,
        apiKey: settings.apiKey,
        signal: controller.signal,
        onAttempt: ({ provider, model, index, total }) => {
          setAttemptLabel(`Trying ${model} · ${provider} (${index}/${total})…`);
        },
      });

      onHistoryChange([
        ...nextHistory,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: reply.text,
          model: reply.model,
          provider: reply.provider,
          fallbackUsed: reply.fallbackUsed,
        },
      ]);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Failed to get a response from Mathi AI.');
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
      setAttemptLabel('');
    }
  }, [input, loading, history, onHistoryChange, isChatScoped, meta, messages, settings.preferredModel, settings.apiKey]);

  const handleCopy = useCallback((id, text) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }).catch(() => {});
  }, []);

  const activeModelBadge = settings.preferredModel && settings.preferredModel !== AUTO_MODEL_MODE
    ? settings.preferredModel
    : DEFAULT_MODEL_LABEL;

  const starterPrompts = isChatScoped ? CHAT_STARTER_PROMPTS : STANDALONE_STARTER_PROMPTS;
  const isPane = variant === 'pane';

  const body = (
    <div
      className={
        isPane
          ? 'flex h-full min-h-0 w-full flex-1 flex-col bg-ig-bg text-ig-text-primary'
          : 'flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-ig-border bg-ig-bg text-ig-text-primary shadow-2xl md:h-full md:max-w-md md:rounded-none md:border-l md:border-t-0'
      }
    >
      {!isPane && (
        <div className="flex justify-center pt-2 md:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-ig-border-light" />
        </div>
      )}

      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {isPane && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ig-text-primary hover:bg-ig-surface-hover md:hidden"
              aria-label="Back to messages"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ig-surface">
            <MathiAiRing size={26} />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-bold text-ig-text-primary">MATHI AI</h2>
              <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-accent">
                Free
              </span>
            </div>
            <p className="truncate text-[11px] text-ig-text-tertiary">
              {isChatScoped ? `${meta.title} · ${activeModelBadge}` : activeModelBadge}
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
            aria-label="Mathi AI settings"
            title="Models, PROMPT.md & optional key"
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
              aria-label="Clear Mathi AI conversation"
              title="Clear conversation"
            >
              <Trash2 size={16} />
            </button>
          )}
          {!isPane && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
              aria-label="Close Mathi AI"
            >
              <X size={19} />
            </button>
          )}
        </div>
      </header>

      {/* Collapsible router / PROMPT.md settings */}
      {settingsOpen && (
        <div className="gpu-scroll max-h-72 shrink-0 overflow-y-auto border-b border-ig-border bg-ig-surface px-4 py-3 text-xs">
          <div className="flex flex-col gap-3">
            {/* PROMPT.md live status */}
            <div className="flex items-start justify-between gap-2 rounded-xl border border-ig-border bg-ig-bg p-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold text-ig-text-primary">
                  <FileText size={13} className="shrink-0 text-accent" />
                  <span>PROMPT.md</span>
                </p>
                <p className="mt-0.5 text-[11px] text-ig-text-tertiary">
                  {promptInfo.checked && promptInfo.loaded
                    ? `Active (${promptInfo.text.length.toLocaleString()} chars forwarded automatically).`
                    : 'Using built-in Mathi AI prompt. Add PROMPT.md in root to customize.'}
                </p>
              </div>
              <button
                type="button"
                onClick={refreshPromptMd}
                className="flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-ig-border px-2 text-[11px] font-medium text-ig-text-secondary hover:text-ig-text-primary"
                aria-label="Reload PROMPT.md"
              >
                <RefreshCw size={11} />
                Reload
              </button>
            </div>

            {/* Preferred model + fallback chain */}
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-ig-text-secondary">
                Preferred model (auto-falls back across all free routers)
              </span>
              <input
                type="text"
                value={settings.preferredModel}
                onChange={(e) => updateSettings({ preferredModel: e.target.value })}
                placeholder={AUTO_MODEL_MODE}
                className="min-h-9 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
                aria-label="Preferred AI model"
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateSettings({ preferredModel: m.id })}
                    className={`min-h-7 rounded-full border px-2.5 text-[10px] font-medium transition-colors ${
                      settings.preferredModel === m.id
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-ig-border bg-ig-bg text-ig-text-secondary hover:text-ig-text-primary'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live LLM7 model discovery */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-ig-text-tertiary">
                  Chain: Kilo AI → LLM7.io → G4F Auto → Pollinations
                </span>
                <button
                  type="button"
                  onClick={handleLoadLiveModels}
                  disabled={loadingModels}
                  className="shrink-0 text-[11px] font-semibold text-accent hover:underline disabled:opacity-50"
                >
                  {loadingModels ? 'Checking…' : 'Live LLM7 models'}
                </button>
              </div>
              {modelsError && <p className="text-[11px] text-danger">{modelsError}</p>}
              {liveModels.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {liveModels.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updateSettings({ preferredModel: id })}
                      className="rounded-md border border-ig-border bg-ig-bg px-2 py-0.5 text-[10px] text-ig-text-secondary hover:border-accent hover:text-ig-text-primary"
                    >
                      {id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Optional Kilo key */}
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-ig-text-secondary">
                Optional Kilo API key (local only; LLM7 & G4F are keyless)
              </span>
              <input
                type="password"
                value={settings.apiKey}
                onChange={(e) => updateSettings({ apiKey: e.target.value })}
                placeholder="Only needed if Kilo gateway requires auth"
                className="min-h-9 rounded-lg border border-ig-border bg-ig-bg px-2.5 text-xs text-ig-text-primary focus:border-accent focus:outline-none"
              />
            </label>

            {/* Privacy note */}
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-ig-text-tertiary">
              <ShieldAlert size={13} className="mt-0.5 shrink-0 text-warn" />
              <span>
                Free public routers may log traffic and silently trim long contexts. Avoid sending passwords or sensitive secrets.
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Messages area */}
      <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {isChatScoped && lastScope && (
          <p className="mb-3 text-center text-[11px] text-ig-text-tertiary">
            Reading {lastScope.includedCount.toLocaleString()} relevant messages of {lastScope.totalCount.toLocaleString()}
          </p>
        )}

        {history.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-ig-surface shadow-sm">
              <MathiAiRing size={44} />
            </div>
            <div>
              <p className="text-base font-bold text-ig-text-primary">
                {isChatScoped ? `Ask Mathi AI about ${meta.title}` : 'Ask Mathi AI anything'}
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-ig-text-secondary">
                {isChatScoped
                  ? `Parody of Meta AI that reads ${meta.messageCount.toLocaleString()} messages in this chat and uses your root PROMPT.md.`
                  : 'Parody of Meta AI wired to free keyless routers (LLM7.io, G4F, Pollinations, Kilo) and your root PROMPT.md.'}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {starterPrompts.map((chip) => (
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
          <div className="mx-auto flex max-w-2xl flex-col gap-3">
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
                  <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[10px] text-ig-text-tertiary">
                    {(item.model || item.provider) && (
                      <span>
                        {[item.model, item.provider].filter(Boolean).join(' · ')}
                        {item.fallbackUsed ? ' (fallback)' : ''}
                      </span>
                    )}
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
          <div className="mx-auto mt-3 flex max-w-2xl items-center gap-2 text-xs text-ig-text-secondary">
            <MathiAiRing size={16} className="animate-spin" />
            <span className="truncate">{attemptLabel || 'Thinking…'}</span>
          </div>
        )}

        {error && (
          <div className="mx-auto mt-3 flex max-w-2xl items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-xs text-danger">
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
          placeholder={isChatScoped ? 'Ask Mathi AI about this chat…' : 'Message Mathi AI…'}
          className="min-h-11 flex-1 rounded-full border border-ig-border bg-ig-surface px-4 text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none"
          aria-label="Message Mathi AI"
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
            aria-label="Send message to Mathi AI"
          >
            <Send size={17} />
          </button>
        )}
      </form>
    </div>
  );

  if (isPane) return body;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end bg-black/55 backdrop-blur-xs md:flex-row md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={isChatScoped ? `Mathi AI for ${meta.title}` : 'Mathi AI'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {body}
    </div>
  );
}
