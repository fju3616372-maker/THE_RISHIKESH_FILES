import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { LayoutGrid, Sparkles, ChevronDown, ChevronUp, FileJson, Maximize2, Minimize2 } from 'lucide-react';
import DropZone from './components/DropZone.jsx';
import ChatScreen from './components/ChatScreen.jsx';
import Library from './components/Library.jsx';
import VaultPanel from './components/VaultPanel.jsx';
import ReimportPanel from './components/ReimportPanel.jsx';
import ThemePicker from './components/ThemePicker.jsx';
import InstaWebLayout from './components/InstaWebLayout.jsx';
import ExportJsonModal from './components/ExportJsonModal.jsx';
import ParseWorker from './workers/parseWorker.js?worker&inline';
import { findSavedMatch, copyId, copyTitle } from './utils/library.js';
import { loadCompiledExamples, loadSplitIndex } from './data/loadExamples.js';
import { loadSplitChat } from './data/splitBundle.js';
import { useFullscreen } from './hooks/useFullscreen.js';
import {
  getVaultStatus,
  createVault,
  unlock,
  unlockLocal,
  unlockLocalIfExists,
  lock,
  isUnlocked,
  resetVault,
  saveChat,
  listChats,
  loadChat,
  getMediaBlob,
  updateYou,
  deleteChat,
  clearAll,
  getStorageEstimate,
} from './storage/db.js';

const INSTA_UI_KEY = 'rishikesh_files_insta_ui';

function readInstaUiPref() {
  try {
    return window.localStorage.getItem(INSTA_UI_KEY) === '1';
  } catch {
    return false;
  }
}

function writeInstaUiPref(on) {
  try {
    window.localStorage.setItem(INSTA_UI_KEY, on ? '1' : '0');
  } catch {
    // Ignore storage errors (private mode)
  }
}

function memoryMediaSource(media = []) {
  const map = new Map((media || []).map((m) => [m.name, m.blob]));
  return {
    has: (name) => map.has(name),
    get: (name) => Promise.resolve(map.get(name) ?? null),
  };
}

function dbMediaSource(chatId, names) {
  return {
    has: (name) => names.has(name),
    get: (name) => getMediaBlob(chatId, name),
  };
}

function lastMessagePreview(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.content) return m.content;
    if (m.isUnsent) return 'Message unsent';
    if (m.type === 'Unavailable') return 'Attachment unavailable';
    if (m.type === 'Reaction') return `Reacted ${m.reaction || ''}`.trim();
    if (m.photos?.length) return m.photos.length > 1 ? `Sent ${m.photos.length} photos` : 'Sent a photo';
    if (m.videos?.length) return m.videos.length > 1 ? `Sent ${m.videos.length} videos` : 'Sent a video';
    if (m.audioFiles?.length) return 'Sent a voice message';
    if (m.sticker) return 'Sent a sticker';
    if (m.share) return 'Shared a link';
    if (m.isCall) return 'Call';
  }
  return '';
}

function chatMeta(chat) {
  const { messages } = chat;
  return {
    id: chat.id,
    title: chat.title,
    platform: chat.platform,
    participants: chat.participants,
    you: chat.you,
    youConfident: chat.youConfident,
    firstTs: messages[0]?.timestamp ?? null,
    lastTs: messages[messages.length - 1]?.timestamp ?? null,
    messageCount: messages.length,
    mediaCount: chat.media?.length || 0,
    lastPreview: lastMessagePreview(messages),
  };
}

function ExamplesPicker({ examples, onImportExample }) {
  const [open, setOpen] = useState(false);
  if (examples.length === 0) return null;

  return (
    <section className="flex w-full max-w-md flex-col gap-2" aria-label="Example bundles">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl border border-ig-border bg-ig-surface px-4 py-2.5 text-sm font-medium text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
        aria-expanded={open}
        id="btn-examples"
      >
        <span className="flex items-center gap-2">
          <Sparkles size={16} className="text-accent" aria-hidden="true" />
          Examples ({examples.length})
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <ul className="flex flex-col gap-1.5 rounded-2xl border border-ig-border bg-ig-surface p-2 animate-fade-in">
          {examples.map((ex) => (
            <li key={ex.id}>
              <button
                type="button"
                onClick={() => onImportExample(ex)}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-ig-surface-hover"
                id={`btn-example-${ex.fileName.replace(/\W+/g, '-')}`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full ig-gradient text-white">
                  <FileJson size={16} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ig-text-primary">{ex.label}</p>
                  <p className="truncate text-[11px] text-ig-text-tertiary">
                    {ex.isSplit
                      ? `FILES/index.json · ${ex.chatCount} ${ex.chatCount === 1 ? 'chat' : 'chats'} (lazy chunks)`
                      : `FILES/${ex.fileName} · ${ex.chatCount} ${ex.chatCount === 1 ? 'chat' : 'chats'} · ${ex.messageCount.toLocaleString()} messages`}
                    {ex.feedCount > 0 ? ` · ${ex.feedCount} feed items` : ''}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function App() {
  const splitIndex = useMemo(() => loadSplitIndex(), []);
  const compiledExamples = useMemo(() => loadCompiledExamples(), []);
  const examples = useMemo(() => {
    if (!splitIndex) return compiledExamples;
    return [
      {
        id: 'example-split-index',
        fileName: 'index.json',
        label: splitIndex.label,
        isSplit: true,
        chatCount: splitIndex.chats.length,
        messageCount: splitIndex.chats.reduce((sum, c) => sum + (c.messageCount || 0), 0),
        feedCount: splitIndex.feedMedia.length,
        splitData: splitIndex,
      },
      ...compiledExamples,
    ];
  }, [splitIndex, compiledExamples]);
  const [active, setActive] = useState(null); // { meta, messages, media, saved, remote }
  const [vault, setVault] = useState(null); // { exists, unlocked, legacyChats } | { unavailable: true }
  const [library, setLibrary] = useState([]); // saved chat metadata (when unlocked)
  const [sessionChats, setSessionChats] = useState([]); // unsaved, this tab only
  const [splitChats, setSplitChats] = useState(() => splitIndex?.chats || []);
  const [feedMedia, setFeedMedia] = useState(() => splitIndex?.feedMedia || []); // non-chat images/videos from zip or bundle
  const [feedTotalCount, setFeedTotalCount] = useState(() => splitIndex?.feedMedia.length || 0);
  const [pendingChats, setPendingChats] = useState(null); // parsed, waiting for passphrase
  const [reimport, setReimport] = useState(null); // { key, items: [{ chat, match }], saved }
  const [storage, setStorage] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null); // progress label while parsing/saving
  const [showTimestamps, setShowTimestamps] = useState(false);
  const [invertedView, setInvertedView] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [instaUiMode, setInstaUiMode] = useState(readInstaUiPref);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const workerRef = useRef(null);
  const { supported: fsSupported, isFullscreen, toggleFullscreen } = useFullscreen();

  const setInstaUi = useCallback((on) => {
    setInstaUiMode(on);
    writeInstaUiPref(on);
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const status = await getVaultStatus();
      setVault(status);
      if (!status.unlocked) {
        setLibrary([]);
        return;
      }
      const [chats, estimate] = await Promise.all([listChats(), getStorageEstimate()]);
      setLibrary(chats);
      setStorage(estimate);
    } catch {
      setLibrary([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    unlockLocalIfExists()
      .catch(() => false)
      .then(() => getVaultStatus())
      .then(async (status) => {
        if (cancelled) return;
        setVault(status);
        if (status.unlocked) {
          const [chats, estimate] = await Promise.all([listChats(), getStorageEstimate()]);
          if (!cancelled) {
            setLibrary(chats);
            setStorage(estimate);
          }
        }
      })
      .catch(() => !cancelled && setVault({ unavailable: true }));
    return () => {
      cancelled = true;
    };
  }, []);

  const openInMemory = useCallback((chat, saved) => {
    setActive({ meta: chatMeta(chat), messages: chat.messages, media: memoryMediaSource(chat.media), saved });
  }, []);

  const keepInSession = useCallback((chats) => {
    setSessionChats((prev) => [...chats, ...prev.filter((c) => !chats.some((n) => n.id === c.id))]);
    if (chats.length === 1) openInMemory(chats[0], false);
    else if (chats.length > 1) setNotice(`Imported ${chats.length} chats for this session. Pick one below.`);
  }, [openInMemory]);

  const saveChats = useCallback(async (chats) => {
    const unsaved = [];
    for (const [n, chat] of chats.entries()) {
      const label = chats.length > 1 ? `Saving chat ${n + 1} of ${chats.length}` : 'Encrypting and saving';
      setBusy(`${label}…`);
      try {
        const saved = await saveChat(chat, {
          onProgress: (done, total) => total > 0 && setBusy(`${label}… ${Math.round((done / total) * 100)}%`),
        });
        chat.you = saved.you;
        chat.youConfident = saved.youConfident;
      } catch {
        unsaved.push(chat);
      }
    }
    setBusy(null);
    await refreshLibrary();

    if (unsaved.length > 0) {
      keepInSession(unsaved);
      setNotice("Couldn't save to this browser's storage (private mode or storage full). The chat is shown for this session.");
      return;
    }
    if (chats.length === 1) openInMemory(chats[0], true);
    else if (chats.length > 1) setNotice(`Imported ${chats.length} chats.`);
  }, [refreshLibrary, keepInSession, openInMemory]);

  const commitChats = useCallback(async (chats) => {
    const saved = await listChats().catch(() => []);
    const items = chats.map((chat) => ({ chat, match: findSavedMatch(chat, saved) }));
    if (items.some((item) => item.match)) {
      setReimport({ key: Date.now(), items, saved });
    } else {
      await saveChats(chats);
    }
  }, [saveChats]);

  const handleReimport = useCallback(async (choices) => {
    const { items, saved } = reimport;
    setReimport(null);
    const ids = saved.map((s) => s.id);
    const titles = saved.map((s) => s.title);
    const chats = items.map(({ chat, match }, i) => {
      if (match && choices[i] === 'replace') {
        chat.id = match.id;
      } else if (match) {
        chat.id = copyId(chat.id, ids);
        chat.title = copyTitle(chat.title, titles);
      }
      ids.push(chat.id);
      titles.push(chat.title);
      return chat;
    });
    await saveChats(chats);
  }, [reimport, saveChats]);

  const handleCancelReimport = useCallback(() => {
    setReimport(null);
    setNotice('Import cancelled. Nothing was changed.');
  }, []);

  const handleParsed = useCallback(async (chats, nextFeed = [], nextFeedTotal = 0) => {
    setBusy(null);
    if (nextFeed.length > 0) {
      setFeedMedia(nextFeed);
      setFeedTotalCount(nextFeedTotal || nextFeed.length);
    }
    if (chats.length === 0) {
      if (nextFeed.length > 0) {
        setNotice(`Loaded ${nextFeed.length} non-chat media items into the Insta UI Home feed.`);
        setInstaUi(true);
      }
      return;
    }
    if (vault?.unavailable) {
      keepInSession(chats);
      setNotice(
        nextFeed.length > 0
          ? `Loaded ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'} and ${nextFeed.length} feed items for this session.`
          : "This browser doesn't allow saving here. Chats are kept for this session only.",
      );
    } else if (vault?.exists && !isUnlocked()) {
      setPendingChats(chats);
    } else {
      try {
        if (!isUnlocked()) await unlockLocal();
        await commitChats(chats);
        if (nextFeed.length > 0) {
          setNotice(`Imported ${chats.length} ${chats.length === 1 ? 'chat' : 'chats'} and ${nextFeed.length} feed media items.`);
        }
      } catch {
        keepInSession(chats);
        setNotice("Couldn't save to this browser's storage. Chats are kept for this session.");
      }
    }
  }, [vault, keepInSession, commitChats, setInstaUi]);

  const handleImportExample = useCallback((example) => {
    setError(null);
    setNotice(null);
    setReimport(null);
    if (example.isSplit && example.splitData) {
      setSplitChats(example.splitData.chats);
      if (example.splitData.feedMedia.length > 0) {
        setFeedMedia(example.splitData.feedMedia);
        setFeedTotalCount(example.splitData.feedMedia.length);
      }
      setNotice(`Loaded ${example.splitData.chats.length} ${example.splitData.chats.length === 1 ? 'chat' : 'chats'} from FILES/index.json. Select any chat to stream it.`);
      return;
    }
    const chatsCopy = example.chats.map((c) => ({ ...c }));
    if (example.feedMedia.length > 0) {
      setFeedMedia(example.feedMedia);
      setFeedTotalCount(example.feedMedia.length);
    }
    keepInSession(chatsCopy);
    if (chatsCopy.length > 0) openInMemory(chatsCopy[0], false);
  }, [keepInSession, openInMemory]);

  const handleFiles = useCallback((files) => {
    setError(null);
    setNotice(null);
    setReimport(null);
    setBusy('Reading and parsing…');

    workerRef.current?.terminate();
    const worker = new ParseWorker();
    workerRef.current = worker;

    worker.onmessage = (evt) => {
      const { progress, chats, feedMedia: nextFeed, feedTotalCount: nextFeedTotal, error: parseError } = evt.data;
      if (progress) {
        setBusy(progress);
        return;
      }
      worker.terminate();
      workerRef.current = null;

      if (parseError) {
        setError(parseError);
        setBusy(null);
      } else {
        handleParsed(chats, nextFeed || [], nextFeedTotal || 0);
      }
    };

    worker.onerror = () => {
      setError('An unexpected error occurred during parsing.');
      setBusy(null);
      worker.terminate();
      workerRef.current = null;
    };

    worker.postMessage({
      files: files.map((file) => ({
        name: file.name,
        relativePath: file.relativePath || file.webkitRelativePath || '',
        blob: file,
      })),
    });
  }, [handleParsed]);

  const handleVaultSubmit = useCallback(async (passphrase) => {
    try {
      if (vault?.exists) {
        if (!(await unlock(passphrase))) return 'Wrong passphrase.';
      } else {
        await createVault(passphrase);
      }
    } catch (err) {
      if (!isUnlocked()) return err.message || 'Could not open encrypted storage.';
      setError(`Storage error: ${err.message}`);
    }

    const pending = pendingChats;
    setPendingChats(null);
    if (pending) await commitChats(pending);
    else await refreshLibrary();
    return null;
  }, [vault, pendingChats, commitChats, refreshLibrary]);

  const handleSkipSaving = useCallback(() => {
    const pending = pendingChats;
    setPendingChats(null);
    if (pending) keepInSession(pending);
  }, [pendingChats, keepInSession]);

  const handleLock = useCallback(() => {
    lock();
    setLibrary([]);
    setNotice(null);
    setReimport(null);
    setActive(null);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleLogout = useCallback(() => {
    if (vault?.unlocked) {
      lock();
    }
    setLibrary([]);
    setSessionChats([]);
    setSplitChats([]);
    setFeedMedia([]);
    setFeedTotalCount(0);
    setPendingChats(null);
    setReimport(null);
    setActive(null);
    setError(null);
    setNotice(null);
    setBusy(null);
    setInstaUi(false);
    refreshLibrary();
  }, [vault, setInstaUi, refreshLibrary]);

  const handleEraseVault = useCallback(async () => {
    try {
      await resetVault();
      setNotice('Saved chats and passphrase erased.');
    } catch {
      setError('Failed to erase storage.');
    }
    refreshLibrary();
  }, [refreshLibrary]);

  const handleOpen = useCallback(async (id) => {
    setError(null);
    setNotice(null);

    const session = sessionChats.find((c) => c.id === id);
    if (session) {
      openInMemory(session, false);
      return;
    }

    const remoteEntry = splitChats.find((c) => c.id === id);
    if (remoteEntry) {
      setBusy(`Loading ${remoteEntry.title}…`);
      try {
        const loaded = await loadSplitChat(remoteEntry);
        setActive(loaded);
      } catch (err) {
        setError(err?.message || `Failed to load ${remoteEntry.file}.`);
      } finally {
        setBusy(null);
      }
      return;
    }

    try {
      const loaded = await loadChat(id);
      if (!loaded) {
        setError('That chat could not be found in storage.');
        refreshLibrary();
        return;
      }
      setActive({
        meta: loaded.meta,
        messages: loaded.messages,
        media: dbMediaSource(id, loaded.mediaNames),
        saved: true,
      });
    } catch {
      setError('Failed to open the saved chat.');
    }
  }, [sessionChats, splitChats, openInMemory, refreshLibrary]);

  const handleDelete = useCallback(async (id) => {
    if (sessionChats.some((c) => c.id === id)) {
      setSessionChats((prev) => prev.filter((c) => c.id !== id));
      return;
    }
    if (splitChats.some((c) => c.id === id)) {
      setSplitChats((prev) => prev.filter((c) => c.id !== id));
      return;
    }
    await deleteChat(id).catch(() => setError('Failed to delete the chat.'));
    refreshLibrary();
  }, [sessionChats, splitChats, refreshLibrary]);

  const handleClearAll = useCallback(async () => {
    setSessionChats([]);
    setSplitChats([]);
    setFeedMedia([]);
    setFeedTotalCount(0);
    if (isUnlocked()) await clearAll().catch(() => setError('Failed to clear storage.'));
    setNotice(null);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleBack = useCallback(() => {
    setActive(null);
    setError(null);
    setNotice(null);
    setSearchOpen(false);
    refreshLibrary();
  }, [refreshLibrary]);

  const handleUploadFromInsta = useCallback(() => {
    setActive(null);
    setSearchOpen(false);
    setInstaUi(false);
  }, [setInstaUi]);

  const handleSetYou = useCallback((you) => {
    if (!active) return;
    const { id } = active.meta;
    setActive((a) => a && { ...a, meta: { ...a.meta, you, youConfident: true } });
    if (active.saved) {
      if (isUnlocked()) updateYou(id, you).catch(() => {});
    } else if (active.remote) {
      setSplitChats((prev) => prev.map((c) => (c.id === id ? { ...c, you, youConfident: true } : c)));
    } else {
      setSessionChats((prev) => prev.map((c) => (c.id === id ? { ...c, you, youConfident: true } : c)));
    }
  }, [active]);

  const toggleTimestamps = useCallback(() => {
    setShowTimestamps((v) => !v);
  }, []);

  const toggleInverted = useCallback(() => {
    setInvertedView((v) => !v);
  }, []);

  const libraryChats = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const c of sessionChats) {
      seen.add(c.id);
      out.push({ ...chatMeta(c), unsaved: true });
    }
    for (const m of library) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        out.push(m);
      }
    }
    for (const r of splitChats) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push({ ...r, unsaved: true });
      }
    }
    return out;
  }, [sessionChats, library, splitChats]);

  // Loads ONE chat + optional media blobs at a time so 500MB+ exports report
  // live progress and never freeze the UI before encoding begins.
  const loadSingleChatForExport = useCallback(async (id, { embedMedia = true, onMediaRead, shouldStop } = {}) => {
    const session = sessionChats.find((c) => c.id === id);
    if (session) return session;

    const remoteEntry = splitChats.find((c) => c.id === id);
    if (remoteEntry) {
      const loadedRemote = await loadSplitChat(remoteEntry);
      return { ...loadedRemote.meta, messages: loadedRemote.messages, media: [] };
    }

    const loaded = await loadChat(id);
    if (!loaded) return null;
    const media = [];
    if (embedMedia && loaded.mediaNames.size > 0) {
      const names = [...loaded.mediaNames];
      for (const [idx, name] of names.entries()) {
        if (shouldStop?.()) return null;
        onMediaRead?.(idx + 1, names.length);
        const blob = await getMediaBlob(id, name);
        if (blob) media.push({ name, blob });
        if (idx % 5 === 4) {
          await new Promise((resolve) => {
            setTimeout(resolve, 0);
          });
        }
      }
    }
    return { ...loaded.meta, messages: loaded.messages, media };
  }, [sessionChats, splitChats]);

  const exportModal = exportModalOpen && (
    <ExportJsonModal
      chats={libraryChats}
      feedMedia={feedMedia}
      onLoadChatById={loadSingleChatForExport}
      onClose={() => setExportModalOpen(false)}
    />
  );

  // Instagram Web UI mode
  if (instaUiMode) {
    return (
      <>
        <InstaWebLayout
          activeChat={active}
          chatsList={libraryChats}
          feedMedia={feedMedia}
          feedTotalCount={feedTotalCount}
          onSelectChat={handleOpen}
          onClearActiveChat={handleBack}
          onSetYou={handleSetYou}
          onSwitchToClassic={() => setInstaUi(false)}
          onUpload={handleUploadFromInsta}
          onExportJson={() => setExportModalOpen(true)}
          onLogout={handleLogout}
          logoutLabel={vault?.unlocked ? 'Lock & log out' : 'Log out / clear session'}
          showTimestamps={showTimestamps}
          onToggleTimestamps={toggleTimestamps}
          invertedView={invertedView}
          onToggleInverted={toggleInverted}
          searchOpen={searchOpen}
          onSearchOpenChange={setSearchOpen}
          busy={busy}
          error={error}
        />
        {exportModal}
      </>
    );
  }

  // Classic UI: Landing / upload / library screen
  if (!active) {
    const locked = vault?.exists && !vault.unlocked;
    const legacyOnly = vault && !vault.exists && vault.legacyChats > 0;

    let vaultPanel = null;
    if (pendingChats) {
      vaultPanel = (
        <VaultPanel
          key="pending"
          mode={vault?.exists ? 'unlock' : 'create'}
          legacyChats={vault?.legacyChats}
          pendingCount={pendingChats.length}
          onSubmit={handleVaultSubmit}
          onSkip={handleSkipSaving}
        />
      );
    } else if (locked) {
      vaultPanel = <VaultPanel key="unlock" mode="unlock" onSubmit={handleVaultSubmit} onReset={handleEraseVault} />;
    } else if (legacyOnly) {
      vaultPanel = <VaultPanel key="legacy" mode="create" legacyChats={vault.legacyChats} onSubmit={handleVaultSubmit} />;
    }

    return (
      <div className="h-full overflow-y-auto overscroll-contain bg-ig-bg">
        <DropZone
          onFiles={handleFiles}
          error={error}
          busy={busy}
          notice={notice}
          compact={Boolean(vaultPanel || reimport || libraryChats.length > 0)}
          headerActions={(
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {fsSupported && (
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-ig-border-light bg-ig-surface text-ig-text-secondary transition-colors hover:border-accent hover:bg-ig-surface-hover hover:text-ig-text-primary"
                  aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                  id="btn-fullscreen"
                >
                  {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setInstaUi(true)}
                className="flex min-h-10 items-center gap-1.5 rounded-full border border-ig-border-light bg-ig-surface px-3 py-1.5 text-xs font-semibold text-ig-text-primary transition-colors hover:border-accent hover:bg-ig-surface-hover"
                id="btn-toggle-insta-ui"
              >
                <LayoutGrid size={14} className="text-accent" aria-hidden="true" />
                <span>Insta UI</span>
              </button>
              <ThemePicker />
            </div>
          )}
        >
          <ExamplesPicker examples={examples} onImportExample={handleImportExample} />
          {vaultPanel}
          {reimport && (
            <ReimportPanel
              key={reimport.key}
              items={reimport.items}
              onResolve={handleReimport}
              onCancel={handleCancelReimport}
            />
          )}
          <Library
            chats={libraryChats}
            storage={vault?.unlocked ? storage : null}
            onOpen={handleOpen}
            onDelete={handleDelete}
            onClearAll={handleClearAll}
            onLock={vault?.unlocked ? handleLock : null}
            onExportJson={libraryChats.length > 0 || feedMedia.length > 0 ? () => setExportModalOpen(true) : null}
          />
        </DropZone>
        {exportModal}
      </div>
    );
  }

  // Classic UI: Single chat view
  return (
    <>
      <ChatScreen
        key={active.meta.id}
        active={active}
        notice={notice}
        onBack={handleBack}
        onSetYou={handleSetYou}
        showTimestamps={showTimestamps}
        onToggleTimestamps={toggleTimestamps}
        invertedView={invertedView}
        onToggleInverted={toggleInverted}
        searchOpen={searchOpen}
        onSearchOpenChange={setSearchOpen}
        onSwitchToInstaUi={() => setInstaUi(true)}
        onExportJson={() => setExportModalOpen(true)}
      />
      {exportModal}
    </>
  );
}
