import { useState } from 'react';
import { Download, X, FileJson, CheckSquare, Square } from 'lucide-react';

export default function ExportJsonModal({ chats, onClose }) {
  const [includePhotos, setIncludePhotos] = useState(true);
  const [includeVideos, setIncludeVideos] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeReactions, setIncludeReactions] = useState(true);

  const handleExport = () => {
    const cleaned = chats.map((chat) => ({
      id: chat.id,
      title: chat.title,
      platform: chat.platform,
      participants: chat.participants,
      you: chat.you,
      youConfident: chat.youConfident,
      messages: chat.messages.map((m) => {
        const copy = { ...m };
        if (!includePhotos && copy.photos) delete copy.photos;
        if (!includeVideos && copy.videos) delete copy.videos;
        if (!includeAudio && copy.audioFiles) delete copy.audioFiles;
        if (!includeReactions && copy.reactions) delete copy.reactions;
        return copy;
      }),
      media: chat.media ? chat.media.map((m) => ({ name: m.name })) : [],
    }));

    const jsonStr = JSON.stringify(cleaned, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `THE_RISHIKESH_FILES_export_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in">
      <div className="w-full max-w-md rounded-2xl border border-ig-border bg-ig-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-ig-border">
          <div className="flex items-center gap-2.5">
            <FileJson size={22} className="text-accent" />
            <h2 className="text-lg font-bold text-ig-text-primary">Export to Clean JSON</h2>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-ig-surface-hover text-ig-text-tertiary hover:text-ig-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        <p className="py-4 text-sm text-ig-text-secondary">
          Package all loaded chats into a single clean JSON file in the format supported by THE_RISHIKESH_FILES. Choose what data to include:
        </p>

        <div className="space-y-3 py-2">
          <label className="flex items-center gap-3 cursor-pointer text-sm text-ig-text-primary">
            <input
              type="checkbox"
              checked={includePhotos}
              onChange={(e) => setIncludePhotos(e.target.checked)}
              className="h-4 w-4 rounded border-ig-border accent-accent"
            />
            <span>Include Photos / Gifs references</span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer text-sm text-ig-text-primary">
            <input
              type="checkbox"
              checked={includeVideos}
              onChange={(e) => setIncludeVideos(e.target.checked)}
              className="h-4 w-4 rounded border-ig-border accent-accent"
            />
            <span>Include Videos references</span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer text-sm text-ig-text-primary">
            <input
              type="checkbox"
              checked={includeAudio}
              onChange={(e) => setIncludeAudio(e.target.checked)}
              className="h-4 w-4 rounded border-ig-border accent-accent"
            />
            <span>Include Voice / Audio notes references</span>
          </label>
          <label className="flex items-center gap-3 cursor-pointer text-sm text-ig-text-primary">
            <input
              type="checkbox"
              checked={includeReactions}
              onChange={(e) => setIncludeReactions(e.target.checked)}
              className="h-4 w-4 rounded border-ig-border accent-accent"
            />
            <span>Include Message Reactions</span>
          </label>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 pt-4 border-t border-ig-border">
          <button
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm font-medium text-ig-text-secondary hover:bg-ig-surface-hover hover:text-ig-text-primary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleExport}
            className="flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors shadow-lg shadow-accent/20"
          >
            <Download size={16} />
            <span>Download Clean JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
}
