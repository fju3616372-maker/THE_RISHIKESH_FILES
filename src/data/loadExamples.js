/**
 * Auto-discovers compiled single-digit example bundles placed in the root
 * `FILES/` folder (`FILES/0.json` through `FILES/9.json`) at build time.
 *
 * Uses Vite's eager `import.meta.glob` so everything is bundled locally with
 * zero runtime network requests (compatible with strict CSP `connect-src 'none'`).
 */

import { isCompiledBundle, parseCompiledBundle } from '../utils/bundleFormat.js';

const FILE_MODULES = import.meta.glob('/FILES/[0-9].json', {
  eager: true,
  import: 'default',
});

/**
 * Returns metadata + parsed payload for every valid `FILES/0.json`..`9.json`.
 */
export function loadCompiledExamples() {
  return Object.entries(FILE_MODULES)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([path, data]) => {
      if (!isCompiledBundle(data)) return null;
      const parsed = parseCompiledBundle(data);
      if (parsed.chats.length === 0 && parsed.feedMedia.length === 0) return null;
      const fileName = path.split('/').pop() || path;
      const totalMessages = parsed.chats.reduce((sum, c) => sum + c.messages.length, 0);
      const label = parsed.label
        || (parsed.chats.length === 1 ? parsed.chats[0].title : `${fileName} (${parsed.chats.length} chats)`);
      return {
        id: `example-file-${fileName}`,
        fileName,
        label,
        chatCount: parsed.chats.length,
        messageCount: totalMessages,
        feedCount: parsed.feedMedia.length,
        chats: parsed.chats,
        feedMedia: parsed.feedMedia,
      };
    })
    .filter(Boolean);
}
