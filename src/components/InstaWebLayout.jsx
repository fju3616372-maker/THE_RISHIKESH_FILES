import { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue } from 'react';
import {
  Home,
  Send,
  Search,
  Clapperboard,
  Upload,
  Download,
  LogOut,
  ArrowLeft,
  ArrowRightLeft,
  Clock,
  ChevronDown,
  LayoutList,
  UserRound,
  Maximize2,
  Minimize2,
  Loader2,
} from 'lucide-react';
import ChatView from './ChatView.jsx';
import ChatToolbar from './ChatToolbar.jsx';
import ThemePicker from './ThemePicker.jsx';
import InstaFeed from './InstaFeed.jsx';
import { MediaContext } from '../hooks/useMediaUrl.js';
import { useFullscreen } from '../hooks/useFullscreen.js';
import { avatarGradientFor, avatarInitial, findOwnerProfileBlob, findOwnerProfileUrl } from '../utils/avatar.js';
import { findIndexAtOrAfter, formatShortDate } from '../utils/layout.js';

function InstagramGlyph({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function previewText(chat) {
  if (chat.lastPreview) return chat.lastPreview;
  if (chat.messageCount > 0) return `${chat.messageCount.toLocaleString()} messages`;
  return 'No messages';
}

function NavButton({ active, onClick, icon: Icon, label, id, badge = 0 }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex h-12 w-12 items-center justify-center rounded-xl transition-colors ${
        active
          ? 'bg-ig-surface-hover text-ig-text-primary'
          : 'text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary'
      }`}
      title={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      id={id}
    >
      <Icon size={22} />
      {badge > 0 && (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-solid px-1 text-[9px] font-bold text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  );
}

/**
 * Instagram Web-style DM & non-chat media layout.
 * Uses only real imported data (zero hardcoded users, notes, or badges).
 */
export default function InstaWebLayout({
  activeChat,
  chatsList,
  feedMedia,
  feedTotalCount,
  onSelectChat,
  onClearActiveChat,
  onSetYou,
  onSwitchToClassic,
  onUpload,
  onExportJson,
  onLogout,
  logoutLabel,
  showTimestamps,
  onToggleTimestamps,
  invertedView,
  onToggleInverted,
  searchOpen,
  onSearchOpenChange,
  busy,
  error,
}) {
  const [tab, setTab] = useState('messages'); // 'home' | 'messages' | 'reels'
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const chatRef = useRef(null);
  const { supported: fsSupported, isFullscreen, toggleFullscreen } = useFullscreen();
  const ownerBlob = useMemo(() => findOwnerProfileBlob(feedMedia), [feedMedia]);
  const ownerDirectUrl = useMemo(() => findOwnerProfileUrl(feedMedia), [feedMedia]);
  const [ownerUrlEntry, setOwnerUrlEntry] = useState(null);

  useEffect(() => {
    if (!ownerBlob) return undefined;
    const url = URL.createObjectURL(ownerBlob);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setOwnerUrlEntry({ blob: ownerBlob, url });
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [ownerBlob]);

  const ownerAvatarUrl = ownerBlob && ownerUrlEntry?.blob === ownerBlob ? ownerUrlEntry.url : ownerDirectUrl;

  const meta = activeChat?.meta ?? null;
  const messages = useMemo(
    () => (activeChat
      ? activeChat.messages.map((m) => ({
          ...m,
          isSent: m.type !== 'System' && m.sender === meta.you,
        }))
      : []),
    [activeChat, meta],
  );

  // Derive the account owner label purely from loaded chats
  const accountLabel = useMemo(() => {
    const counts = new Map();
    for (const chat of chatsList) {
      if (chat.youConfident && chat.you) {
        counts.set(chat.you, (counts.get(chat.you) || 0) + 1);
      }
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return ranked[0]?.[0] || 'Messages';
  }, [chatsList]);

  const filteredChats = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return chatsList;
    return chatsList.filter((c) => c.title.toLowerCase().includes(q));
  }, [chatsList, sidebarSearch]);

  // Message search inside the active chat
  const lowerContents = useMemo(
    () => messages.map((m) => (m.content || '').toLowerCase()),
    [messages],
  );
  const needle = searchOpen && tab === 'messages' ? deferredQuery.trim().toLowerCase() : '';
  const matches = useMemo(() => {
    if (!needle) return [];
    const found = [];
    for (let i = 0; i < lowerContents.length; i++) {
      if (lowerContents[i].includes(needle)) found.push(i);
    }
    return found;
  }, [needle, lowerContents]);
  const matchSet = useMemo(() => new Set(matches), [matches]);
  const [cursor, setCursor] = useState({ needle: '', pos: 0 });
  const matchPos = cursor.needle === needle ? cursor.pos : matches.length - 1;
  const activeMatch = matches.length > 0 ? matches[matchPos] : -1;

  useEffect(() => {
    if (activeMatch >= 0) chatRef.current?.scrollToIndex(activeMatch);
  }, [activeMatch]);

  const step = useCallback((delta) => {
    if (matches.length === 0) return;
    const pos = (matchPos + delta + matches.length) % matches.length;
    setCursor({ needle, pos });
  }, [matches.length, matchPos, needle]);

  const closeSearch = useCallback(() => {
    onSearchOpenChange(false);
    setQuery('');
  }, [onSearchOpenChange]);

  const jumpToDate = useCallback((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const index = findIndexAtOrAfter(messages, new Date(y, m - 1, d).getTime());
    chatRef.current?.scrollToIndex(index);
  }, [messages]);

  const youKnown = meta ? meta.participants.includes(meta.you) : false;
  const showingFeed = tab === 'home' || tab === 'reels';
  const reelsCount = useMemo(
    () => (Array.isArray(feedMedia) ? feedMedia.filter((item) => item.kind === 'video').length : 0),
    [feedMedia],
  );
  const feedCount = Array.isArray(feedMedia) ? feedMedia.length : 0;

  return (
    <MediaContext value={activeChat?.media}>
      <div className="flex h-full w-full flex-col overflow-hidden bg-ig-bg text-ig-text-primary md:flex-row">
        {/* Desktop left nav rail */}
        <nav
          aria-label="Instagram Navigation"
          className="hidden shrink-0 flex-col justify-between border-r border-ig-border bg-ig-bg px-2 py-5 md:flex"
        >
          <div className="flex flex-col items-center gap-5">
            <button
              type="button"
              onClick={() => setTab('home')}
              className="flex h-11 w-11 items-center justify-center rounded-xl ig-gradient text-white shadow-sm"
              title="THE_RISHIKESH_FILES Home"
              aria-label="THE_RISHIKESH_FILES Home"
            >
              <InstagramGlyph size={22} />
            </button>
            <div className="flex flex-col gap-2">
              <NavButton
                active={tab === 'home'}
                onClick={() => setTab('home')}
                icon={Home}
                label="Home feed (non-chat media)"
                id="nav-home"
                badge={feedCount}
              />
              <NavButton
                active={tab === 'messages'}
                onClick={() => setTab('messages')}
                icon={Send}
                label="Messages"
                id="nav-messages"
              />
              <NavButton
                active={tab === 'reels'}
                onClick={() => setTab('reels')}
                icon={Clapperboard}
                label="Reels (non-chat videos)"
                id="nav-reels"
                badge={reelsCount}
              />
            </div>
          </div>

          <div className="flex flex-col items-center gap-2">
            <NavButton
              active={false}
              onClick={onUpload}
              icon={Upload}
              label="Upload new files"
              id="nav-upload"
            />
            <NavButton
              active={false}
              onClick={onExportJson}
              icon={Download}
              label="Export compiled JSON"
              id="nav-export-json"
            />
            <NavButton
              active={false}
              onClick={onSwitchToClassic}
              icon={LayoutList}
              label="Switch to Classic UI"
              id="nav-classic-ui"
            />
            {fsSupported && (
              <NavButton
                active={isFullscreen}
                onClick={toggleFullscreen}
                icon={isFullscreen ? Minimize2 : Maximize2}
                label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                id="nav-fullscreen"
              />
            )}
            <ThemePicker />
            <NavButton
              active={false}
              onClick={onLogout}
              icon={LogOut}
              label={logoutLabel}
              id="nav-logout"
            />
          </div>
        </nav>

        {/* Main area */}
        {showingFeed ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border px-4 py-2.5 md:hidden">
              <span className="truncate font-display text-sm font-bold text-ig-text-primary">
                THE_RISHIKESH_FILES
              </span>
              <div className="flex items-center gap-1">
                {fsSupported && (
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
                    aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  >
                    {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToClassic}
                  className="flex h-10 items-center gap-1 rounded-full px-2.5 text-xs text-ig-text-secondary hover:bg-ig-surface-hover"
                  aria-label="Switch to Classic UI"
                >
                  <LayoutList size={15} />
                  Classic
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover"
                  aria-label={logoutLabel}
                >
                  <LogOut size={16} />
                </button>
              </div>
            </header>
            <InstaFeed
              feedMedia={feedMedia}
              feedTotalCount={feedTotalCount}
              mode={tab}
              onUpload={onUpload}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Inbox sidebar */}
            <aside
              aria-label="Conversations"
              className={`min-h-0 w-full shrink-0 flex-col border-r border-ig-border bg-ig-bg md:w-80 lg:w-96 ${
                activeChat ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border/70 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {ownerAvatarUrl ? (
                    <img
                      src={ownerAvatarUrl}
                      alt={accountLabel}
                      className="h-8 w-8 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <div className={`emoji-font flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${avatarGradientFor(accountLabel)}`}>
                      {avatarInitial(accountLabel)}
                    </div>
                  )}
                  <h1 className="min-w-0 truncate text-lg font-bold tracking-tight text-ig-text-primary">
                    {accountLabel}
                  </h1>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={onUpload}
                    className="flex h-10 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-accent hover:bg-ig-surface-hover"
                    id="btn-sidebar-upload"
                  >
                    <Upload size={14} />
                    <span className="hidden sm:inline">Upload</span>
                  </button>
                  {fsSupported && (
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover md:hidden"
                      aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                    >
                      {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onSwitchToClassic}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover md:hidden"
                    aria-label="Switch to Classic UI"
                  >
                    <LayoutList size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-ig-text-secondary hover:bg-ig-surface-hover md:hidden"
                    aria-label={logoutLabel}
                  >
                    <LogOut size={15} />
                  </button>
                </div>
              </div>

              <div className="shrink-0 px-3 py-2.5">
                <div className="flex items-center gap-2 rounded-xl border border-ig-border/50 bg-ig-surface px-3 py-2 focus-within:border-accent">
                  <Search size={15} className="shrink-0 text-ig-text-tertiary" />
                  <input
                    type="text"
                    placeholder="Search chats"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    className="w-full bg-transparent text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:outline-none"
                    aria-label="Search chats"
                  />
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between px-4 pb-1.5 pt-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-ig-text-secondary">
                  Messages ({chatsList.length})
                </span>
                {chatsList.length > 0 && (
                  <button
                    type="button"
                    onClick={onExportJson}
                    className="flex min-h-8 items-center gap-1 text-xs font-medium text-accent hover:underline"
                    id="btn-sidebar-export"
                  >
                    <Download size={12} />
                    JSON
                  </button>
                )}
              </div>

              <div className="gpu-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-16 md:pb-3">
                {filteredChats.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 p-8 text-center">
                    <p className="text-sm text-ig-text-tertiary">
                      {chatsList.length === 0
                        ? 'No chats loaded yet. Upload an Instagram export or compiled JSON file.'
                        : 'No chats match your search.'}
                    </p>
                    {chatsList.length === 0 && (
                      <button
                        type="button"
                        onClick={onUpload}
                        className="flex min-h-11 items-center gap-2 rounded-xl bg-accent-solid px-4 py-2 text-xs font-semibold text-white"
                      >
                        <Upload size={14} />
                        Import files
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="divide-y divide-ig-border/20">
                    {filteredChats.map((c) => {
                      const isSelected = meta?.id === c.id;
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => onSelectChat(c.id)}
                            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                              isSelected ? 'bg-ig-surface-elevated' : 'hover:bg-ig-surface/60'
                            }`}
                          >
                            <div className={`emoji-font flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-base font-semibold text-white ${avatarGradientFor(c.title)}`}>
                              {avatarInitial(c.title)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-ig-text-primary">
                                  {c.title}
                                </span>
                                {c.lastTs > 0 && (
                                  <span className="shrink-0 text-[11px] text-ig-text-tertiary">
                                    {formatShortDate(c.lastTs)}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-ig-text-secondary">
                                {previewText(c)}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            {/* Active chat pane */}
            <main
              className={`min-h-0 flex-1 flex-col overflow-hidden bg-ig-bg ${
                activeChat || busy || error ? 'flex' : 'hidden md:flex'
              }`}
            >
              {busy && !activeChat && (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                  <Loader2 size={28} className="animate-spin text-accent" aria-hidden="true" />
                  <p className="text-sm text-ig-text-secondary">{busy}</p>
                </div>
              )}
              {error && !busy && !activeChat && (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                  <p className="max-w-sm rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={onClearActiveChat}
                    className="flex min-h-10 items-center gap-1.5 rounded-xl border border-ig-border px-4 py-2 text-xs font-medium text-ig-text-primary hover:bg-ig-surface-hover md:hidden"
                  >
                    <ArrowLeft size={14} />
                    Back to messages
                  </button>
                </div>
              )}
              {activeChat && (
                <>
                  {busy && (
                    <div className="flex shrink-0 items-center gap-2 border-b border-ig-border bg-ig-surface px-4 py-1.5 text-xs text-ig-text-secondary">
                      <Loader2 size={13} className="animate-spin text-accent" aria-hidden="true" />
                      <span>{busy}</span>
                    </div>
                  )}
                  <header className="flex shrink-0 items-center justify-between gap-2 border-b border-ig-border bg-ig-bg px-3 py-2.5 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={onClearActiveChat}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ig-text-primary hover:bg-ig-surface-hover md:hidden"
                        aria-label="Back to messages"
                      >
                        <ArrowLeft size={20} />
                      </button>
                      <div className={`emoji-font flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white ${avatarGradientFor(meta.title)}`}>
                        {avatarInitial(meta.title)}
                      </div>
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold text-ig-text-primary">
                          {meta.participants.length <= 2
                            ? meta.title
                            : `${meta.title} · ${meta.participants.length} participants`}
                        </h2>
                        {meta.participants.length > 1 && (
                          <label className="relative flex w-fit max-w-full items-center gap-1 rounded text-[11px] text-ig-text-tertiary">
                            <span className="shrink-0">You are</span>
                            <span className="truncate text-ig-text-secondary">
                              {youKnown ? meta.you : '—'}
                            </span>
                            <ChevronDown size={12} className="shrink-0" />
                            <select
                              value={youKnown ? meta.you : ''}
                              onChange={(e) => onSetYou(e.target.value)}
                              className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0"
                              aria-label="Which participant are you?"
                            >
                              {!youKnown && <option value="">—</option>}
                              {meta.participants.map((p) => (
                                <option key={p} value={p}>{p}</option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => (searchOpen ? closeSearch() : onSearchOpenChange(true))}
                        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          searchOpen ? 'bg-accent/15 text-accent' : 'text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary'
                        }`}
                        aria-label="Search messages"
                        title="Search messages"
                      >
                        <Search size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={onToggleInverted}
                        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          invertedView ? 'bg-accent/15 text-accent' : 'text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary'
                        }`}
                        aria-label="Swap sides"
                        title="Swap sides"
                      >
                        <ArrowRightLeft size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={onToggleTimestamps}
                        className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                          showTimestamps ? 'bg-accent/15 text-accent' : 'text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary'
                        }`}
                        aria-label="Toggle timestamps"
                        title="Toggle timestamps"
                      >
                        <Clock size={18} />
                      </button>
                    </div>
                  </header>

                  {searchOpen && (
                    <ChatToolbar
                      query={query}
                      onQueryChange={setQuery}
                      matchCount={matches.length}
                      matchPos={matchPos}
                      onNext={() => step(-1)}
                      onPrev={() => step(1)}
                      onClose={closeSearch}
                      firstTs={meta.firstTs}
                      lastTs={meta.lastTs}
                      onJumpToDate={jumpToDate}
                    />
                  )}

                  {!meta.youConfident && meta.participants.length > 1 && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ig-border bg-ig-surface px-4 py-2">
                      <UserRound size={15} className="text-accent" />
                      <span className="text-xs text-ig-text-primary">Which one is you?</span>
                      {meta.participants.slice(0, 8).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => onSetYou(p)}
                          className="min-h-8 rounded-full border border-ig-border px-3 py-1 text-xs text-ig-text-secondary hover:border-accent hover:text-ig-text-primary"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}

                  <ChatView
                    ref={chatRef}
                    messages={messages}
                    showTimestamps={showTimestamps}
                    invertedView={invertedView}
                    isGroup={meta.participants.length > 2}
                    searchQuery={needle}
                    matchSet={matchSet}
                    activeMatch={activeMatch}
                  />
                </>
              )}
              {!activeChat && !busy && !error && (
                <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                  <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full border-2 border-ig-border text-ig-text-tertiary">
                    <Send size={34} className="-rotate-12" />
                  </div>
                  <h2 className="text-xl font-semibold text-ig-text-primary">Your Messages</h2>
                  <p className="mt-1 max-w-sm text-sm text-ig-text-tertiary">
                    Select any conversation on the left, browse non-chat media in Home, or upload an export.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={onUpload}
                      className="flex min-h-11 items-center gap-2 rounded-xl bg-accent-solid px-4 py-2 text-sm font-semibold text-white"
                    >
                      <Upload size={16} />
                      Upload files
                    </button>
                    <button
                      type="button"
                      onClick={onSwitchToClassic}
                      className="flex min-h-11 items-center gap-2 rounded-xl border border-ig-border px-4 py-2 text-sm font-medium text-ig-text-primary hover:bg-ig-surface-hover"
                    >
                      <LayoutList size={16} />
                      Classic UI
                    </button>
                  </div>
                </div>
              )}
            </main>
          </div>
        )}

        {/* Mobile bottom nav bar */}
        <nav
          aria-label="Mobile Navigation"
          className={`flex shrink-0 items-center justify-around border-t border-ig-border bg-ig-bg px-2 py-1 md:hidden ${
            tab === 'messages' && activeChat ? 'hidden' : 'flex'
          }`}
        >
          <button
            type="button"
            onClick={() => setTab('home')}
            className={`flex h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] ${
              tab === 'home' ? 'text-ig-text-primary' : 'text-ig-text-tertiary'
            }`}
            aria-label="Home"
          >
            <Home size={20} />
            Home
          </button>
          <button
            type="button"
            onClick={() => setTab('reels')}
            className={`flex h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] ${
              tab === 'reels' ? 'text-ig-text-primary' : 'text-ig-text-tertiary'
            }`}
            aria-label="Reels"
          >
            <Clapperboard size={20} />
            Reels
          </button>
          <button
            type="button"
            onClick={() => setTab('messages')}
            className={`flex h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] ${
              tab === 'messages' ? 'text-ig-text-primary' : 'text-ig-text-tertiary'
            }`}
            aria-label="Messages"
          >
            <Send size={20} />
            Messages
          </button>
          <button
            type="button"
            onClick={onUpload}
            className="flex h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] text-ig-text-tertiary"
            aria-label="Upload"
          >
            <Upload size={20} />
            Upload
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="flex h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] text-ig-text-tertiary"
            aria-label="Export JSON"
          >
            <Download size={20} />
            Export
          </button>
        </nav>
      </div>
    </MediaContext>
  );
}
