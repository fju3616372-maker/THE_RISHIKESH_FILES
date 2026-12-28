import { useState, useCallback } from 'react';
import { Download, X, FileJson } from 'lucide-react';
import { buildCompiledBundle } from '../utils/bundleFormat.js';

/**
 * Lets the user compile selected chats (and optional non-chat feed media) into
 * one self-contained THE_RISHIKESH_FILES JSON file that can be re-imported or
 * placed in the root `FILES/` folder as `0.json`..`9.json`.
 */
export default function ExportJsonModal({ chats, feedMedia = [], onLoadAllChats, onClose }) {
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
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);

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

  const handleExport = useCallback(async () => {
    setError(null);
    setProgress('Preparing export…');
    try {
      const ids = [...selectedIds];
      const fullChats = onLoadAllChats ? await onLoadAllChats(ids) : chats.filter((c) => selectedIds.has(c.id));
      if (fullChats.length === 0 && (!includeFeed || feedMedia.length === 0)) {
        setError('Select at least one chat or include feed media.');
        setProgress(null);
        return;
      }

      const bundle = await buildCompiledBundle(
        fullChats,
        feedMedia,
        {
          includePhotos,
          includeVideos,
          includeAudio,
          includeStickers,
          includeReactions,
          includeShares,
          includeFeed,
          embedMedia,
          label: label.trim(),
        },
        (msg) => setProgress(msg),
      );

      setProgress('Saving file…');
      const jsonStr = JSON.stringify(bundle);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `THE_RISHIKESH_FILES_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to build compiled JSON.');
      setProgress(null);
    }
  }, [
    selectedIds,
    onLoadAllChats,
    chats,
    feedMedia,
    includePhotos,
    includeVideos,
    includeAudio,
    includeStickers,
    includeReactions,
    includeShares,
    includeFeed,
    embedMedia,
    label,
    onClose,
  ]);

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-json-heading"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-ig-border bg-ig-surface shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-ig-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileJson size={20} className="text-accent" />
            <h2 id="export-json-heading" className="text-base font-bold text-ig-text-primary">
              Export compiled JSON
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(progress)}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-tertiary hover:bg-ig-surface-hover hover:text-ig-text-primary disabled:opacity-40"
            aria-label="Close export modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-xs text-ig-text-secondary">
            Combine your selected chats (from any JSON/HTML folders) and optional non-chat feed media into one JSON file this app can re-import directly — or drop it into the root <code>FILES/</code> folder as <code>0.json</code>–<code>9.json</code>.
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
              className="w-full rounded-xl border border-ig-border bg-ig-bg px-3 py-2 text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:border-accent focus:outline-none"
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-ig-text-primary">Include content</legend>
            {options.map(([key, text, checked, setter]) => (
              <label key={key} className="flex min-h-8 cursor-pointer items-center gap-3 text-sm text-ig-text-primary">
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

          {chats.length > 0 && (
            <fieldset className="space-y-2">
              <div className="flex items-center justify-between">
                <legend className="text-xs font-semibold text-ig-text-primary">
                  Chats ({selectedIds.size} / {chats.length})
                </legend>
                <button
                  type="button"
                  onClick={toggleAllChats}
                  className="min-h-8 px-2 text-xs font-medium text-accent hover:underline"
                >
                  {selectedIds.size === chats.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <ul className="max-h-40 divide-y divide-ig-border/40 overflow-y-auto rounded-xl border border-ig-border bg-ig-bg">
                {chats.map((chat) => (
                  <li key={chat.id}>
                    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm text-ig-text-primary">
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

          {error && (
            <p className="rounded-xl border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger" role="alert">
              {error}
            </p>
          )}

          {progress && (
            <p className="text-xs text-ig-text-secondary" aria-live="polite">{progress}</p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-ig-border px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(progress)}
            className="min-h-10 rounded-xl px-4 py-2 text-sm font-medium text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={Boolean(progress)}
            className="flex min-h-10 items-center gap-2 rounded-xl bg-accent-solid px-5 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            id="btn-download-compiled-json"
          >
            <Download size={16} />
            Download JSON
          </button>
        </div>
      </div>
    </div>
  );
}
