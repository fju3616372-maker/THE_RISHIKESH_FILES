import { useState } from 'react';
import {
  Home,
  Send,
  Search,
  Compass,
  Clapperboard,
  Heart,
  PlusSquare,
  User,
  Menu,
  Phone,
  Video,
  Info,
  Edit3,
  Image as ImageIcon,
  Mic,
  Smile,
  Sticker,
  ArrowLeft,
  Download,
} from 'lucide-react';
import ChatView from './ChatView.jsx';
import { MediaContext } from '../hooks/useMediaUrl.js';
import { computeStats } from '../utils/layout.js';

export default function InstaWebLayout({
  activeChat,
  chatsList, // all available chats in library/session
  onSelectChat,
  onBackToLibrary,
  onExportJson,
  showTimestamps,
  onToggleTimestamps,
}) {
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [messageInput, setMessageInput] = useState('');

  const meta = activeChat?.meta;
  const messages = activeChat
    ? activeChat.messages.map((m) => ({
        ...m,
        isSent: m.type !== 'System' && m.sender === meta.you,
      }))
    : [];
  const stats = activeChat ? computeStats(messages) : null;

  const filteredChats = chatsList.filter((c) =>
    c.title.toLowerCase().includes(sidebarSearch.toLowerCase())
  );

  return (
    <MediaContext value={activeChat?.media}>
      <div className="flex h-full w-full bg-ig-bg text-ig-text-primary overflow-hidden">
        {/* 1. Far Left Instagram Nav Rail */}
        <nav aria-label="Instagram Navigation" className="hidden md:flex flex-col justify-between border-r border-ig-border bg-ig-bg px-3 py-6 shrink-0 w-18 select-none">
          <div className="flex flex-col items-center gap-7">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-yellow-500 via-red-500 to-purple-600 text-white shadow-md">
              <InstagramIcon size={24} />
            </div>
            <div className="flex flex-col gap-6 text-ig-text-primary">
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Home" aria-label="Home">
                <Home size={24} />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl bg-ig-surface-hover text-white transition-colors relative" title="Messages" aria-label="Messages">
                <Send size={24} className="rotate-[-15deg]" />
                <span className="absolute top-2 right-2 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">5</span>
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Search" aria-label="Search">
                <Search size={24} />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Explore" aria-label="Explore">
                <Compass size={24} />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Reels" aria-label="Reels">
                <Clapperboard size={24} />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Notifications" aria-label="Notifications">
                <Heart size={24} />
              </button>
              <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Create" aria-label="Create">
                <PlusSquare size={24} />
              </button>
            </div>
          </div>
          <div className="flex flex-col items-center gap-5">
            <button
              onClick={onExportJson}
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/20 text-accent hover:bg-accent/30 transition-colors"
              title="Export Clean JSON"
              aria-label="Export Clean JSON"
            >
              <Download size={22} />
            </button>
            <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="Profile" aria-label="Profile">
              <div className="h-7 w-7 rounded-full bg-gradient-to-tr from-purple-500 to-pink-500 flex items-center justify-center text-xs font-bold text-white">
                {meta?.you?.[0]?.toUpperCase() || 'R'}
              </div>
            </button>
            <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-ig-surface-hover transition-colors" title="More" aria-label="More">
              <Menu size={24} />
            </button>
          </div>
        </nav>

        {/* 2. Inbox Sidebar (Chat List) */}
        <aside aria-label="Chat List" className={`w-full md:w-96 flex flex-col border-r border-ig-border bg-ig-bg shrink-0 ${activeChat ? 'hidden md:flex' : 'flex'}`}>
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-ig-border/60">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-ig-text-primary">
                {meta?.you || '_r_vasudevv'}
              </h1>
              <span className="text-xs text-ig-text-tertiary">▼</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={onBackToLibrary}
                className="text-xs font-medium text-accent hover:underline"
              >
                Upload / Files
              </button>
              <button className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-ig-surface-hover text-ig-text-primary" title="New message" aria-label="New message">
                <Edit3 size={20} />
              </button>
            </div>
          </div>

          {/* Search box */}
          <div className="px-4 py-3">
            <div className="flex items-center gap-2 rounded-xl bg-ig-surface px-3.5 py-2 text-ig-text-secondary border border-ig-border/40 focus-within:border-accent">
              <Search size={16} className="text-ig-text-tertiary" />
              <input
                type="text"
                placeholder="Search chats"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                className="w-full bg-transparent text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:outline-none"
              />
            </div>
          </div>

          {/* Stories / Notes row */}
          <div className="flex gap-4 px-4 py-2 overflow-x-auto scrollbar-none border-b border-ig-border/40">
            {[
              { name: 'Your note', text: 'Current obsession...' },
              { name: 'Muhammed Raz...', text: "Where'd Al..." },
              { name: 'Anuketh Siva', text: 'The Aftern...' },
              { name: 'zahral', text: 'No Si...' },
            ].map((story, i) => (
              <div key={i} className="flex flex-col items-center gap-1 shrink-0 cursor-pointer">
                <div className="relative h-16 w-16 rounded-full p-[2px] bg-gradient-to-tr from-yellow-500 via-red-500 to-purple-600">
                  <div className="h-full w-full rounded-full bg-ig-surface flex items-center justify-center text-xs font-bold text-ig-text-primary border-2 border-ig-bg">
                    {story.name[0]}
                  </div>
                </div>
                <span className="text-[11px] text-ig-text-tertiary truncate w-16 text-center">{story.name}</span>
              </div>
            ))}
          </div>

          {/* Messages & Requests tab header */}
          <div className="flex items-center justify-between px-5 pt-3 pb-1">
            <span className="text-sm font-semibold text-ig-text-primary">Messages</span>
            <button className="text-xs font-semibold text-ig-text-tertiary hover:text-ig-text-primary">Requests (1)</button>
          </div>

          {/* Chats list */}
          <div className="flex-1 overflow-y-auto divide-y divide-ig-border/20">
            {filteredChats.length === 0 ? (
              <div className="p-8 text-center text-sm text-ig-text-tertiary">
                No chats found. Upload an Instagram export or select FILES/0.json.
              </div>
            ) : (
              filteredChats.map((c) => {
                const isSelected = activeChat?.meta?.id === c.id;
                return (
                  <div
                    key={c.id}
                    onClick={() => onSelectChat(c.id)}
                    className={`flex items-center gap-3 px-5 py-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-ig-surface-elevated' : 'hover:bg-ig-surface/50'
                    }`}
                  >
                    <div className="relative h-12 w-12 shrink-0 rounded-full bg-gradient-to-tr from-ig-gradient-start to-ig-gradient-end flex items-center justify-center text-base font-bold text-white shadow">
                      {c.title[0]?.toUpperCase()}
                      <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-green-500 border-2 border-ig-bg" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-ig-text-primary truncate">{c.title}</h2>
                        <span className="text-[11px] text-ig-text-tertiary shrink-0">1m</span>
                      </div>
                      <p className="text-xs text-ig-text-secondary truncate mt-0.5">
                        {c.messageCount ? `${c.messageCount} messages · ${c.platform}` : 'Tap to open chat'}
                      </p>
                    </div>
                    <span className="h-2 w-2 rounded-full bg-blue-500 shrink-0" />
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* 3. Active Chat Pane (Right) */}
        <main className={`flex-1 flex flex-col bg-ig-bg overflow-hidden ${!activeChat ? 'hidden md:flex' : 'flex'}`}>
          {activeChat ? (
            <>
              {/* Chat Header */}
              <header className="flex items-center justify-between px-5 py-3 border-b border-ig-border bg-ig-bg shrink-0">
                <div className="flex items-center gap-3">
                  <button
                    onClick={onBackToLibrary}
                    className="md:hidden flex h-9 w-9 items-center justify-center rounded-full hover:bg-ig-surface-hover text-ig-text-primary"
                    aria-label="Back to chat list"
                  >
                    <ArrowLeft size={20} />
                  </button>
                  <div className="h-10 w-10 rounded-full bg-gradient-to-tr from-ig-gradient-start to-ig-gradient-end flex items-center justify-center text-sm font-bold text-white">
                    {meta.title[0]?.toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-ig-text-primary">{meta.title}</h2>
                    <p className="text-[11px] text-ig-text-tertiary">{meta.title.toLowerCase()}_hhhh</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-ig-text-primary">
                  <button className="h-9 w-9 flex items-center justify-center rounded-full hover:bg-ig-surface-hover" title="Start voice call" aria-label="Start voice call">
                    <Phone size={20} />
                  </button>
                  <button className="h-9 w-9 flex items-center justify-center rounded-full hover:bg-ig-surface-hover" title="Start video call" aria-label="Start video call">
                    <Video size={20} />
                  </button>
                  <button className="h-9 w-9 flex items-center justify-center rounded-full hover:bg-ig-surface-hover" title="Details" aria-label="Details">
                    <Info size={20} />
                  </button>
                  <button
                    onClick={onExportJson}
                    className="hidden sm:flex items-center gap-1.5 rounded-lg bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25 transition-colors"
                  >
                    <Download size={14} />
                    <span>Export JSON</span>
                  </button>
                </div>
              </header>

              {/* Chat Messages View */}
              <ChatView
                messages={messages}
                showTimestamps={showTimestamps}
                invertedView={false}
                isGroup={meta.participants.length > 2}
                searchQuery=""
                matchSet={new Set()}
                activeMatch={-1}
              />

              {/* Bottom Message Input Bar */}
              <div className="p-4 border-t border-ig-border bg-ig-bg shrink-0">
                <div className="flex items-center gap-3 rounded-full border border-ig-border bg-ig-surface px-4 py-2.5">
                  <button className="text-ig-text-tertiary hover:text-ig-text-primary transition-colors" title="Emoji" aria-label="Emoji">
                    <Smile size={22} />
                  </button>
                  <input
                    type="text"
                    placeholder="Message..."
                    value={messageInput}
                    onChange={(e) => setMessageInput(e.target.value)}
                    className="flex-1 bg-transparent text-sm text-ig-text-primary placeholder:text-ig-text-tertiary focus:outline-none"
                  />
                  <div className="flex items-center gap-3 text-ig-text-tertiary">
                    <button className="hover:text-ig-text-primary transition-colors" title="Voice note" aria-label="Voice note">
                      <Mic size={20} />
                    </button>
                    <button className="hover:text-ig-text-primary transition-colors" title="Upload photo or video" aria-label="Upload photo or video">
                      <ImageIcon size={20} />
                    </button>
                    <button className="hover:text-ig-text-primary transition-colors" title="Sticker" aria-label="Sticker">
                      <Sticker size={20} />
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-ig-border mb-4 text-ig-text-tertiary">
                <Send size={36} className="rotate-[-15deg]" />
              </div>
              <h2 className="text-xl font-semibold text-ig-text-primary">Your Messages</h2>
              <p className="text-sm text-ig-text-tertiary mt-1 max-w-sm">
                Send private photos and messages to a friend or group. Select a chat from the sidebar or upload an export.
              </p>
            </div>
          )}
        </main>
      </div>
    </MediaContext>
  );
}

function InstagramIcon({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}
