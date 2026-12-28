import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Shuffle,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
} from 'lucide-react';

function seededShuffle(items, seed) {
  const arr = [...items];
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatCategory(category) {
  const map = {
    posts: 'Post',
    reels: 'Reel',
    stories: 'Story archive',
    archived: 'Archived',
    profile: 'Profile',
    media: 'Media',
  };
  return map[category] || 'Media';
}

function formatFeedDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function fileLabel(path) {
  const leaf = (path || '').split('/').pop() || '';
  return leaf.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Media';
}

function MediaUrl({ blob, children }) {
  const [entry, setEntry] = useState(null);

  useEffect(() => {
    if (!blob) return undefined;
    const objectUrl = URL.createObjectURL(blob);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setEntry({ blob, url: objectUrl });
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  return children(blob && entry?.blob === blob ? entry.url : null);
}

function StoryViewer({ stories, startIndex, onClose }) {
  const [index, setIndex] = useState(startIndex);
  const current = stories[index];

  const goPrev = useCallback(() => {
    setIndex((i) => (i > 0 ? i - 1 : i));
  }, []);

  const goNext = useCallback(() => {
    setIndex((i) => {
      if (i + 1 < stories.length) return i + 1;
      onClose();
      return i;
    });
  }, [stories.length, onClose]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goPrev, goNext]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Story viewer"
    >
      <div className="relative flex h-full max-h-[820px] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-ig-bg">
        {/* Progress bars */}
        <div className="absolute inset-x-3 top-3 z-20 flex gap-1">
          {stories.map((item, i) => (
            <div key={item.id} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
              <div
                className={`h-full bg-white transition-all ${
                  i <= index ? 'w-full' : 'w-0'
                }`}
              />
            </div>
          ))}
        </div>

        {/* Top bar */}
        <div className="absolute inset-x-3 top-6 z-20 flex items-center justify-between gap-2 text-white">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold drop-shadow">
              {formatCategory(current.category)}
              {current.timestamp ? ` · ${formatFeedDate(current.timestamp)}` : ''}
            </p>
            <p className="truncate text-[11px] text-white/75 drop-shadow">
              {fileLabel(current.name)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
            aria-label="Close story viewer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Media */}
        <div className="flex flex-1 items-center justify-center bg-black">
          <MediaUrl blob={current.blob}>
            {(url) => {
              if (!url) return null;
              if (current.kind === 'video') {
                return (
                  <video
                    key={current.id}
                    src={url}
                    controls
                    autoPlay
                    playsInline
                    className="max-h-full max-w-full object-contain"
                  />
                );
              }
              return (
                <img
                  key={current.id}
                  src={url}
                  alt={fileLabel(current.name)}
                  className="max-h-full max-w-full object-contain"
                />
              );
            }}
          </MediaUrl>
        </div>

        {/* Nav controls */}
        <div className="flex items-center justify-between bg-black/80 px-3 py-2 text-xs text-white/80">
          <button
            type="button"
            onClick={goPrev}
            disabled={index === 0}
            className="flex min-h-10 items-center gap-1 rounded-full px-3 hover:bg-white/10 disabled:opacity-35"
            aria-label="Previous story"
          >
            <ChevronLeft size={16} /> Prev
          </button>
          <span>{index + 1} / {stories.length}</span>
          <button
            type="button"
            onClick={goNext}
            className="flex min-h-10 items-center gap-1 rounded-full px-3 hover:bg-white/10"
            aria-label="Next story"
          >
            Next <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Instagram-style Home / Reels feed built exclusively from non-chat images
 * and videos in the user's export (never chat attachments).
 * Randomly places ~10% in the Stories ring strip and the rest as Posts/Reels.
 */
export default function InstaFeed({ feedMedia, feedTotalCount, mode = 'home', onUpload }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 0xffffffff));
  const [activeStoryIndex, setActiveStoryIndex] = useState(null);

  const { stories, posts } = useMemo(() => {
    if (!feedMedia || feedMedia.length === 0) return { stories: [], posts: [] };
    const shuffled = seededShuffle(feedMedia, seed);
    const storyCount = shuffled.length >= 10
      ? Math.max(1, Math.round(shuffled.length * 0.1))
      : 1;
    const pickedStories = shuffled.slice(0, storyCount);
    const remaining = shuffled.slice(storyCount);
    return {
      stories: pickedStories,
      posts: remaining.length > 0 ? remaining : shuffled,
    };
  }, [feedMedia, seed]);

  const visiblePosts = useMemo(() => {
    if (mode === 'reels') {
      return feedMedia.filter((item) => item.kind === 'video');
    }
    return posts;
  }, [mode, feedMedia, posts]);

  const handleShuffle = useCallback(() => {
    setSeed((prev) => (prev + 2654435761) >>> 0);
  }, []);

  if (!feedMedia || feedMedia.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-ig-border text-ig-text-tertiary">
          {mode === 'reels' ? <Film size={28} /> : <ImageIcon size={28} />}
        </div>
        <h2 className="text-lg font-semibold text-ig-text-primary">
          {mode === 'reels' ? 'No non-chat videos found' : 'No non-chat media loaded'}
        </h2>
        <p className="mt-1.5 max-w-sm text-sm text-ig-text-secondary">
          Upload a full Instagram export .zip (or a compiled .json bundle with feed media) to populate Home stories, posts, and reels from everything outside your chats.
        </p>
        <button
          type="button"
          onClick={onUpload}
          className="mt-5 flex min-h-11 items-center gap-2 rounded-xl bg-accent-solid px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          id="btn-feed-upload"
        >
          <Upload size={16} />
          Upload export .zip
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain bg-ig-bg">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5 px-3 py-4 pb-20 sm:px-4 md:pb-8">
        {/* Header bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ig-text-primary">
              {mode === 'reels' ? 'Reels' : 'Home'}
            </h1>
            <p className="text-xs text-ig-text-tertiary">
              {mode === 'reels'
                ? `${visiblePosts.length} non-chat videos`
                : `${feedMedia.length} non-chat items${feedTotalCount > feedMedia.length ? ` (sampled from ${feedTotalCount})` : ''} · ${stories.length} stories · ${posts.length} feed`}
            </p>
          </div>
          {mode !== 'reels' && (
            <button
              type="button"
              onClick={handleShuffle}
              className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-ig-border bg-ig-surface px-3.5 py-2 text-xs font-medium text-ig-text-primary hover:bg-ig-surface-hover"
              id="btn-shuffle-feed"
            >
              <Shuffle size={14} />
              Shuffle
            </button>
          )}
        </div>

        {/* Stories strip (~10% random selection) */}
        {mode === 'home' && stories.length > 0 && (
          <section aria-label="Stories" className="flex gap-3 overflow-x-auto pb-1 scrollbar-none">
            {stories.map((item, i) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveStoryIndex(i)}
                className="flex w-20 shrink-0 flex-col items-center gap-1.5 text-center"
              >
                <div className="h-[72px] w-[72px] rounded-full ig-gradient p-[2.5px]">
                  <div className="h-full w-full overflow-hidden rounded-full border-2 border-ig-bg bg-ig-surface">
                    <MediaUrl blob={item.blob}>
                      {(url) => {
                        if (!url) return null;
                        if (item.kind === 'video') {
                          return <video src={url} muted playsInline className="h-full w-full object-cover" />;
                        }
                        return <img src={url} alt={fileLabel(item.name)} loading="lazy" className="h-full w-full object-cover" />;
                      }}
                    </MediaUrl>
                  </div>
                </div>
                <span className="w-full truncate text-[11px] text-ig-text-secondary">
                  {formatCategory(item.category)}
                </span>
              </button>
            ))}
          </section>
        )}

        {/* Posts / Reels feed */}
        {visiblePosts.length === 0 ? (
          <div className="rounded-2xl border border-ig-border bg-ig-surface p-8 text-center text-sm text-ig-text-tertiary">
            No non-chat videos were found in this export.
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {visiblePosts.map((item) => (
              <article
                key={item.id}
                className="overflow-hidden rounded-2xl border border-ig-border bg-ig-surface"
              >
                <header className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ig-surface-elevated text-ig-text-secondary">
                      {item.kind === 'video' ? <Film size={15} /> : <ImageIcon size={15} />}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ig-text-primary">
                        {formatCategory(item.category)}
                      </p>
                      <p className="truncate text-[11px] text-ig-text-tertiary">
                        {fileLabel(item.name)}
                      </p>
                    </div>
                  </div>
                  {item.timestamp > 0 && (
                    <span className="shrink-0 text-[11px] text-ig-text-tertiary">
                      {formatFeedDate(item.timestamp)}
                    </span>
                  )}
                </header>

                <div className="bg-black">
                  <MediaUrl blob={item.blob}>
                    {(url) => {
                      if (!url) {
                        return <div className="flex aspect-square items-center justify-center text-ig-text-tertiary">Loading…</div>;
                      }
                      if (item.kind === 'video') {
                        return (
                          <video
                            src={url}
                            controls
                            preload="metadata"
                            playsInline
                            className="block max-h-[640px] w-full bg-black object-contain"
                          />
                        );
                      }
                      return (
                        <img
                          src={url}
                          alt={fileLabel(item.name)}
                          loading="lazy"
                          className="block max-h-[640px] w-full object-contain"
                        />
                      );
                    }}
                  </MediaUrl>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {activeStoryIndex !== null && (
        <StoryViewer
          stories={stories}
          startIndex={activeStoryIndex}
          onClose={() => setActiveStoryIndex(null)}
        />
      )}
    </div>
  );
}
