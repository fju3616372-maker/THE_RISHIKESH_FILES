import { useState, useCallback, useEffect, useRef } from 'react';
import { Download, X, FileJson, Pause, Play, Trash2 } from 'lucide-react';
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  serializeChatChunk,
  serializeFeedItemChunk,
} from '../utils/bundleFormat.js';
import {
  getExportDraft,
  saveExportDraftMeta,
  saveExportChunk,
  getExportChunk,
  clearExportDraft,
} from '../utils/exportDraft.js';

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${Math.round(bytes || 0)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
}

function yieldToUi() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Mobile-first compiled JSON exporter with:
 * - Streaming per-chat chunk serialization (handles 500MB+ exports safely)
 * - Live progress bar across IndexedDB decryption & base64 media encoding
 * - Resumable local draft persistence (Pause & continue after reload)
 * - Optional direct-to-disk streaming via File System Access API when supported
 */
export default function ExportJsonModal({ chats, feedMedia = [], onLoadChatById, onClose }) {
  const [selectedIds, setSelectedIds] = useState(() => new Set(chats.map((c) => c.id)));
  const [includePhotos, setIncludePhotos] = useState(true);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeStickers, setIncludeStickers] = useState(true);
  const [includeReactions, setIncludeReactions] = useState(true);
  const [includeShares, setIncludeShares] = useState(true);
  const [includeFeed, setIncludeFeed] = useState(feedMedia.length > 0);
  const [embedMedia, setEmbedMedia] = useState(true);
  const [label, setLabel] = useState('');

  const [draft, setDraft] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null); // { step, current, total, bytes, detail }
  const [error, setError] = useState(null);
  const stopRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getExportDraft().then((saved) => {
      if (!cancelled && saved) setDraft(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleChat = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAllChats = useCallback(() => {
    setSelectedIds((prev) => (
      prev.size === chats.length ? new Set() : new Set(chats.map((c) => c.id))
    ));
  }, [chats]);

  const handleDiscardDraft = useCallback(async () => {
    await clearExportDraft();
    setDraft(null);
    setProgress(null);
    setError(null);
  }, []);

  const runExport = useCallback(async (resumeDraft = null) => {
    setError(null);
    stopRef.current = false;

    const exportOptions = resumeDraft ? resumeDraft.options : {
      includePhotos,
      includeVideos,
      includeAudio,
      includeStickers,
      includeReactions,
      includeShares,
      includeFeed,
      embedMedia,
      label: label.trim(),
    };
    const chatIds = resumeDraft ? resumeDraft.chatIds : [...selectedIds];
    const startChatIdx = resumeDraft ? (resumeDraft.completedChats || 0) : 0;
    const includeFeedNow = Boolean(exportOptions.includeFeed && feedMedia.length > 0);
    const startFeedIdx = resumeDraft ? (resumeDraft.completedFeed || 0) : 0;

    if (chatIds.length === 0 && !includeFeedNow) {
      setError('Select at least one chat or include feed media.');
      return;
    }

    const totalUnits = chatIds.length + (includeFeedNow ? feedMedia.length : 0);
    let totalBytes = resumeDraft?.totalBytes || 0;
    let completedChats = startChatIdx;
    let completedFeed = startFeedIdx;

    setRunning(true);
    setProgress({
      step: 'Preparing export…',
      current: startChatIdx + startFeedIdx,
      total: Math.max(1, totalUnits),
      bytes: totalBytes,
      detail: '',
    });

    try {
      const metaBase = {
        options: exportOptions,
        chatIds,
        totalChats: chatIds.length,
        totalFeed: includeFeedNow ? feedMedia.length : 0,
        completedChats,
        completedFeed,
        totalBytes,
      };
      await saveExportDraftMeta(metaBase);

      const chatTitleById = new Map(chats.map((c) => [c.id, c.title]));

      for (let i = startChatIdx; i < chatIds.length; i++) {
        if (stopRef.current) break;
        const id = chatIds[i];
        const title = chatTitleById.get(id) || `Chat ${i + 1}`;

        setProgress({
          step: `Loading chat ${i + 1} / ${chatIds.length}`,
          current: i + completedFeed,
          total: Math.max(1, totalUnits),
          bytes: totalBytes,
          detail: title,
        });
        await yieldToUi();

        const loadedChat = await onLoadChatById(id, {
          embedMedia: exportOptions.embedMedia,
          shouldStop: () => stopRef.current,
          onMediaRead: (done, total) => {
            setProgress({
              step: `Reading media (${done} / ${total})`,
              current: i + completedFeed,
              total: Math.max(1, totalUnits),
              bytes: totalBytes,
              detail: `${title} · chat ${i + 1} / ${chatIds.length}`,
            });
          },
        });
        if (stopRef.current) break;
        if (!loadedChat) {
          completedChats = i + 1;
          await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
          continue;
        }

        const chunkText = await serializeChatChunk(loadedChat, exportOptions, {
          shouldStop: () => stopRef.current,
          onMediaProgress: (done, total) => {
            setProgress({
              step: `Encoding media (${done} / ${total})`,
              current: i + completedFeed,
              total: Math.max(1, totalUnits),
              bytes: totalBytes,
              detail: `${title} · chat ${i + 1} / ${chatIds.length}`,
            });
          },
        });
        if (stopRef.current || chunkText === null) break;

        await saveExportChunk('chat', i, chunkText);
        totalBytes += chunkText.length;
        completedChats = i + 1;
        await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });

        setProgress({
          step: `Saved chat ${completedChats} / ${chatIds.length}`,
          current: completedChats + completedFeed,
          total: Math.max(1, totalUnits),
          bytes: totalBytes,
          detail: title,
        });
        await yieldToUi();
      }

      if (stopRef.current) {
        const saved = await getExportDraft();
        setDraft(saved);
        setRunning(false);
        return;
      }

      if (includeFeedNow) {
        for (let i = startFeedIdx; i < feedMedia.length; i++) {
          if (stopRef.current) break;
          const item = feedMedia[i];
          setProgress({
            step: `Encoding feed media ${i + 1} / ${feedMedia.length}`,
            current: completedChats + i,
            total: Math.max(1, totalUnits),
            bytes: totalBytes,
            detail: item.name.split('/').pop() || '',
          });
          await yieldToUi();

          const chunk = await serializeFeedItemChunk(item, exportOptions);
          if (chunk) {
            await saveExportChunk('feed', i, chunk);
            totalBytes += chunk.length;
          }
          completedFeed = i + 1;
          if (i % 3 === 0 || completedFeed === feedMedia.length) {
            await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
          }
        }
      }

      if (stopRef.current) {
        await saveExportDraftMeta({ ...metaBase, completedChats, completedFeed, totalBytes });
        const saved = await getExportDraft();
        setDraft(saved);
        setRunning(false);
        return;
      }

      setProgress({
        step: 'Assembling single JSON file…',
        current: Math.max(1, totalUnits),
        total: Math.max(1, totalUnits),
        bytes: totalBytes,
        detail: `${formatBytes(totalBytes)} ready`,
      });
      await yieldToUi();

      const filename = `THE_RISHIKESH_FILES_${Date.now()}.json`;
      const header = `{"format":${JSON.stringify(BUNDLE_FORMAT)},"version":${BUNDLE_VERSION},"exportedAt":${JSON.stringify(new Date().toISOString())}${exportOptions.label ? `,"label":${JSON.stringify(exportOptions.label)}` : ''},"chats":[`;

      // Prefer streaming straight to disk on desktop Chromium for huge exports
      if (typeof window.showSaveFilePicker === 'function' && totalBytes > 32 * 1024 * 1024) {
        try {
          const handle = await window.showSaveFilePicker({
            suggestedName: filename,
            types: [{ description: 'JSON bundle', accept: { 'application/json': ['.json'] } }],
          });
          const writable = await handle.createWritable();
          await writable.write(header);
          let wroteChat = false;
          for (let i = 0; i < chatIds.length; i++) {
            const chunk = await getExportChunk('chat', i);
            if (!chunk) continue;
            if (wroteChat) await writable.write(',');
            await writable.write(chunk);
            wroteChat = true;
          }
          await writable.write('],"feedMedia":[');
          if (includeFeedNow) {
            let wroteFeed = false;
            for (let i = 0; i < feedMedia.length; i++) {
              const chunk = await getExportChunk('feed', i);
              if (!chunk) continue;
              if (wroteFeed) await writable.write(',');
              await writable.write(chunk);
              wroteFeed = true;
            }
          }
          await writable.write(']}');
          await writable.close();
          await clearExportDraft();
          setDraft(null);
          setRunning(false);
          onClose();
          return;
        } catch (err) {
          // User canceled save picker or unsupported -> fall back to Blob download
          if (err?.name === 'AbortError') {
            setRunning(false);
            return;
          }
        }
      }

      const parts = [header];
      let firstChat = true;
      for (let i = 0; i < chatIds.length; i++) {
        const chunk = await getExportChunk('chat', i);
        if (!chunk) continue;
        if (!firstChat) parts.push(',');
        parts.push(chunk);
        firstChat = false;
      }
      parts.push('],"feedMedia":[');
      if (includeFeedNow) {
        let firstFeed = true;
        for (let i = 0; i < feedMedia.length; i++) {
          const chunk = await getExportChunk('feed', i);
          if (!chunk) continue;
          if (!firstFeed) parts.push(',');
          parts.push(chunk);
          firstFeed = false;
        }
      }
      parts.push(']}');

      triggerBlobDownload(new Blob(parts, { type: 'application/json' }), filename);
      await clearExportDraft();
      setDraft(null);
      setRunning(false);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to build compiled JSON.');
      setRunning(false);
    }
  }, [
    includePhotos,
    includeVideos,
    includeAudio,
    includeStickers,
    includeReactions,
    includeShares,
    includeFeed,
    embedMedia,
    label,
    selectedIds,
    feedMedia,
    chats,
    onLoadChatById,
    onClose,
  ]);

  const handlePause = useCallback(() => {
    stopRef.current = true;
  }, []);

  const options = [
    ['includePhotos', 'Photos & GIFs', includePhotos, setIncludePhotos],
    ['includeVideos', 'Videos', includeVideos, setIncludeVideos],
    ['includeAudio', 'Voice / audio notes', includeAudio, setIncludeAudio],
    ['includeStickers', 'Stickers', includeStickers, setIncludeStickers],
    ['includeReactions', 'Reactions', includeReactions, setIncludeReactions],
    ['includeShares', 'Shared links & reels', includeShares, setIncludeShares],
    ...(feedMedia.length > 0
      ? [['includeFeed', `Non-chat feed media (${feedMedia.length})`, includeFeed, setIncludeFeed]]
      : []),
    ['embedMedia', 'Embed actual image/video/audio files inside JSON (single file)', embedMedia, setEmbedMedia],
  ];

  const pct = progress ? Math.min(100, Math.round((progress.current / Math.max(1, progress.total)) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm animate-fade-in sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-json-heading"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl border border-ig-border bg-ig-surface pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-2xl sm:pb-0">
        <div className="flex shrink-0 items-center justify-between border-b border-ig-border px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <FileJson size={20} className="text-accent" />
            <h2 id="export-json-heading" className="text-base font-bold text-ig-text-primary">
              Export compiled JSON
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (running) stopRef.current = true;
              onClose();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-tertiary hover:bg-ig-surface-hover hover:text-ig-text-primary"
            aria-label="Close export modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="gpu-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {draft && !running && (
            <div className="flex flex-col gap-2.5 rounded-2xl border border-accent/40 bg-accent/10 p-3.5">
              <p className="text-xs font-medium text-ig-text-primary">
                Saved export paused at {draft.completedChats || 0} / {draft.totalChats || 0} chats
                {draft.totalFeed > 0 ? ` · ${draft.completedFeed || 0} / ${draft.totalFeed} feed` : ''}
                {' · '}{formatBytes(draft.totalBytes || 0)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => runExport(draft)}
                  className="flex min-h-10 items-center gap-1.5 rounded-xl bg-accent-solid px-4 py-2 text-xs font-semibold text-white"
                  id="btn-resume-export"
                >
                  <Play size={14} /> Resume export
                </button>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="flex min-h-10 items-center gap-1.5 rounded-xl border border-ig-border px-3 py-2 text-xs text-ig-text-secondary hover:text-danger"
                >
                  <Trash2 size={14} /> Discard
                </button>
              </div>
            </div>
          )}

          {!running && (
            <>
              <p className="text-xs text-ig-text-secondary">
                Exports each chat incrementally into a single JSON file without freezing the tab. Large 500 MB+ exports save progress locally so you can pause and continue anytime.
              </p>

              <div>
                <label htmlFor="export-label" className="mb-1 block text-xs font-medium text-ig-text-secondary">
                  Optional label
                </label>
                <input
                  id="export-label"
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. My Instagram backup"
                  className="w-full rounded-xl border border-ig-border bg-ig-bg px-3 py-2.5 text-base text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none sm:text-sm"
                />
              </div>

              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-xs font-semibold text-ig-text-primary">Include content</legend>
                {options.map(([key, text, checked, setter]) => (
                  <label key={key} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-ig-text-primary">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setter(e.target.checked)}
                      className="h-4 w-4 rounded border-ig-border accent-accent"
                    />
                    <span>{text}</span>
                  </label>
                ))}
              </fieldset>

              {embedMedia && includeVideos && (
                <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn">
                  Tip: embedding videos in a single JSON file adds ~33% size. Uncheck Videos or Embed files for a much faster, smaller export.
                </p>
              )}

              {chats.length > 0 && (
                <fieldset className="space-y-2">
                  <div className="flex items-center justify-between">
                    <legend className="text-xs font-semibold text-ig-text-primary">
                      Chats ({selectedIds.size} / {chats.length})
                    </legend>
                    <button
                      type="button"
                      onClick={toggleAllChats}
                      className="min-h-9 px-2 text-xs font-medium text-accent hover:underline"
                    >
                      {selectedIds.size === chats.length ? 'Clear all' : 'Select all'}
                    </button>
                  </div>
                  <ul className="max-h-44 divide-y divide-ig-border/40 overflow-y-auto rounded-xl border border-ig-border bg-ig-bg">
                    {chats.map((chat) => (
                      <li key={chat.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm text-ig-text-primary">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(chat.id)}
                            onChange={() => toggleChat(chat.id)}
                            className="h-4 w-4 shrink-0 rounded border-ig-border accent-accent"
                          />
                          <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                          <span className="shrink-0 text-[11px] text-ig-text-tertiary">
                            {(chat.messageCount ?? chat.messages?.length ?? 0).toLocaleString()}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              )}
            </>
          )}

          {progress && (
            <div className="space-y-2 rounded-2xl border border-ig-border bg-ig-bg p-3.5" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ig-text-primary">{progress.step}</span>
                <span className="shrink-0 text-accent">{pct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-ig-surface-elevated">
                <div
                  className="gpu-layer h-full rounded-full ig-gradient transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-ig-text-tertiary">
                <span className="truncate">{progress.detail}</span>
                <span className="shrink-0">{formatBytes(progress.bytes)}</span>
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-ig-border px-4 py-3.5 sm:px-5">
          {running ? (
            <button
              type="button"
              onClick={handlePause}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-ig-border-light bg-ig-surface-elevated px-5 py-2.5 text-sm font-semibold text-ig-text-primary hover:bg-ig-surface-hover sm:w-auto"
              id="btn-pause-export"
            >
              <Pause size={16} />
              Pause & save progress
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-xl px-4 py-2 text-sm font-medium text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => runExport(null)}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent-solid px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:flex-none"
                id="btn-download-compiled-json"
              >
                <Download size={16} />
                Download JSON
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
