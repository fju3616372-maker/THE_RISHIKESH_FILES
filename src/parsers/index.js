/**
 * Import entry point: Instagram-only parser supporting:
 *   - Full Instagram data export .zip archives (JSON or HTML format, Zip64 included)
 *   - Single-chat .zip archives (JSON or HTML)
 *   - Loose message_*.json, message_*.html, or reported_conversations*.html files
 *   - Unzipped Instagram export folders (JSON/HTML + referenced media via relativePath)
 *
 * Every chat is normalized to:
 *   { id, title, platform, participants, you, youConfident, messages, media }
 * where `media` is an array of { name, blob } containing only media referenced
 * by that chat's messages.
 */

import {
  isInstagramExport,
  parseInstagram,
  fixEncoding,
  normalizeMediaPath,
  collectMediaUris,
} from './instagram.js';
import {
  isInstagramHtmlExport,
  parseInstagramHtmlExport,
  parseInstagramIndexHtml,
} from './instagramHtml.js';
import { chatId, mimeFor } from './common.js';
import { openZip } from './zip.js';

const NOT_INSTAGRAM =
  "This doesn't look like an Instagram export. Upload the downloaded Instagram .zip (JSON or HTML) or message_*.json / message_*.html files.";

const NO_MESSAGES_IN_ZIP =
  'No Instagram messages found in this .zip. Make sure you included Messages (JSON or HTML format) when requesting your Instagram export.';

const MESSAGE_JSON_RE = /(^|\/)message_\d+\.json$/i;
const MESSAGE_HTML_RE = /(^|\/)(message_\d+|reported_conversations(_\w+)?)\.html?$/i;
const AI_THREAD_HTML_RE = /(^|\/)ai_conversations\/[^/]+\.html?$/i;
const INDEX_HTML_RE = /(^|\/)(chats|ai_conversations)(_\w+)?\.html?$/i;
const MESSAGES_PREFIX_RE = /(^|\/)(messages\/.*)$/i;
const EXTERNAL_URL_RE = /^https?:\/\//i;

function safeDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function dirname(path) {
  const norm = normalizeMediaPath(path);
  const slash = norm.lastIndexOf('/');
  return slash === -1 ? '' : norm.slice(0, slash);
}

function buildEntryIndex(entries) {
  const byPath = new Map();
  const byLower = new Map();
  const byMessagesSuffix = new Map();

  for (const entry of entries) {
    const norm = normalizeMediaPath(entry.name);
    if (!norm) continue;
    byPath.set(norm, entry);
    byLower.set(norm.toLowerCase(), entry);

    const decoded = normalizeMediaPath(safeDecodeUri(norm));
    if (decoded && decoded !== norm) {
      if (!byPath.has(decoded)) byPath.set(decoded, entry);
      if (!byLower.has(decoded.toLowerCase())) byLower.set(decoded.toLowerCase(), entry);
    }

    const suffix = norm.match(MESSAGES_PREFIX_RE);
    if (suffix) {
      const key = suffix[2].toLowerCase();
      if (!byMessagesSuffix.has(key)) byMessagesSuffix.set(key, entry);
    }
  }

  return { byPath, byLower, byMessagesSuffix };
}

function findEntry(uri, index) {
  const candidates = [uri];
  const decoded = safeDecodeUri(uri);
  if (decoded !== uri) candidates.push(decoded);
  const fixed = fixEncoding(uri);
  if (fixed !== uri) candidates.push(fixed);

  for (const candidate of candidates) {
    const norm = normalizeMediaPath(candidate);
    if (!norm) continue;

    const exact = index.byPath.get(norm);
    if (exact) return exact;

    const lower = index.byLower.get(norm.toLowerCase());
    if (lower) return lower;

    const suffix = norm.match(MESSAGES_PREFIX_RE);
    if (suffix) {
      const matched = index.byMessagesSuffix.get(suffix[2].toLowerCase());
      if (matched) return matched;
    }
  }

  return null;
}

async function attachReferencedMedia(chats, index, readBlob, onProgress) {
  const totalUris = chats.reduce((sum, c) => sum + collectMediaUris(c.messages).size, 0);
  let checked = 0;

  for (const chat of chats) {
    const uris = collectMediaUris(chat.messages);
    const media = [];

    for (const uri of uris) {
      checked++;
      if (checked % 50 === 0) {
        onProgress?.(`Linking media (${checked} / ${totalUris})…`);
      }
      if (EXTERNAL_URL_RE.test(uri)) continue;

      const entry = findEntry(uri, index);
      if (!entry) continue;

      try {
        const blob = await readBlob(entry, mimeFor(uri));
        if (blob) media.push({ name: uri, blob });
      } catch {
        // Unreadable attachment (encrypted or unsupported method): leave placeholder
      }
    }

    chat.media = media;
  }
}

function applyIndexTitles(exports, titleMap) {
  if (titleMap.size === 0) return exports;
  return exports.map((exp) => {
    if (!exp._sourcePath) return exp;
    const norm = normalizeMediaPath(exp._sourcePath).toLowerCase();
    const folder = dirname(norm);
    const betterTitle = titleMap.get(norm) || titleMap.get(folder);
    return betterTitle ? { ...exp, title: betterTitle } : exp;
  });
}

function registerIndexEntries(indexData, titleMap) {
  for (const item of indexData.entries) {
    const href = normalizeMediaPath(item.href).toLowerCase();
    if (!href || !item.title) continue;
    titleMap.set(href, item.title);
    const folder = dirname(href);
    if (folder) titleMap.set(folder, item.title);
  }
}

async function readMessageExports(entries, format, onProgress, titleMap) {
  const exports = [];
  for (const [i, entry] of entries.entries()) {
    if (entries.length > 1 && (i === 0 || (i + 1) % 5 === 0 || i + 1 === entries.length)) {
      onProgress?.(`Reading chats (${i + 1} / ${entries.length})…`);
    }
    try {
      if (format === 'json') {
        const text = await (await entry.blob('application/json')).text();
        const data = JSON.parse(text);
        if (isInstagramExport(data)) exports.push(data);
      } else {
        const html = await (await entry.blob('text/html')).text();
        if (!isInstagramHtmlExport(html)) continue;

        const parsedList = parseInstagramHtmlExport(html, entry.name);
        if (parsedList.length > 0) {
          for (const parsed of parsedList) {
            exports.push({ ...parsed, _sourcePath: entry.name });
          }
        } else if (titleMap) {
          const indexData = parseInstagramIndexHtml(html);
          if (indexData.entries.length > 0) registerIndexEntries(indexData, titleMap);
        }
      }
    } catch {
      // Skip unrelated or malformed entries so one bad file doesn't fail the whole export
    }
  }
  return titleMap ? applyIndexTitles(exports, titleMap) : exports;
}

function indexOnlyMessage(indexData) {
  return `This is an Instagram index file (${indexData.title} — ${indexData.entries.length} conversations listed). It only links to the chats, not the messages inside them. Upload your full Instagram .zip or the message_*.html files inside messages/inbox/ to view them.`;
}

async function readInstagramZip(fileName, blob, onProgress) {
  onProgress?.('Opening Instagram archive…');
  let entries;
  try {
    entries = await openZip(blob);
  } catch (err) {
    throw new Error(`${fileName}: ${err.message}.`, { cause: err });
  }

  const files = entries
    .filter((e) => !e.name.endsWith('/') && !e.name.includes('__MACOSX'))
    .map((e) => ({ ...e, name: normalizeMediaPath(e.name) }));

  // Read any chats.html / ai_conversations.html index first for clean titles
  const titleMap = new Map();
  let lastIndex = null;
  for (const entry of files.filter((e) => INDEX_HTML_RE.test(e.name))) {
    try {
      const html = await (await entry.blob('text/html')).text();
      const indexData = parseInstagramIndexHtml(html);
      if (indexData.entries.length > 0) {
        registerIndexEntries(indexData, titleMap);
        lastIndex = indexData;
      }
    } catch {
      // Ignore unreadable index files
    }
  }

  let jsonFiles = files.filter((e) => MESSAGE_JSON_RE.test(e.name));
  let htmlFiles = files.filter((e) => MESSAGE_HTML_RE.test(e.name) || AI_THREAD_HTML_RE.test(e.name));

  let usedFallback = false;
  if (jsonFiles.length === 0 && htmlFiles.length === 0) {
    usedFallback = true;
    jsonFiles = files.filter(
      (e) => e.name.toLowerCase().endsWith('.json') && /(^|\/)messages\//i.test(e.name),
    );
    if (jsonFiles.length === 0) {
      jsonFiles = files.filter((e) => e.name.toLowerCase().endsWith('.json') && !e.name.includes('/'));
    }
    htmlFiles = files.filter(
      (e) => /\.html?$/i.test(e.name) && /(^|\/)messages\//i.test(e.name) && !INDEX_HTML_RE.test(e.name),
    );
    if (htmlFiles.length === 0) {
      htmlFiles = files.filter((e) => /\.html?$/i.test(e.name) && !e.name.includes('/') && !INDEX_HTML_RE.test(e.name));
    }
  }

  if (jsonFiles.length === 0 && htmlFiles.length === 0) {
    if (lastIndex) throw new Error(indexOnlyMessage(lastIndex));
    throw new Error(NO_MESSAGES_IN_ZIP);
  }

  let exports = [];
  if (jsonFiles.length > 0) {
    exports = await readMessageExports(jsonFiles, 'json', onProgress);
  }
  if (exports.length === 0 && htmlFiles.length > 0) {
    exports = await readMessageExports(htmlFiles, 'html', onProgress, titleMap);
  }

  if (exports.length === 0) {
    if (lastIndex) throw new Error(indexOnlyMessage(lastIndex));
    throw new Error(usedFallback ? NOT_INSTAGRAM : NO_MESSAGES_IN_ZIP);
  }

  return { exports, index: buildEntryIndex(files) };
}

/**
 * @param {Array<{ name: string, relativePath?: string, text?: string, blob?: Blob }>} files
 * @param {object} [opts]
 * @param {(status: string) => void} [opts.onProgress]
 * @returns {Promise<object[]>} chats
 */
export async function parseImport(files, { onProgress } = {}) {
  const instagram = [];
  const chats = [];
  const looseMediaEntries = [];
  const titleMap = new Map();
  let lastIndex = null;
  let sawZip = false;
  let sawChatFile = false;

  for (const file of files) {
    const path = normalizeMediaPath(file.relativePath || file.name);
    const lower = path.toLowerCase();

    if (lower.endsWith('.zip')) {
      sawZip = true;
      const { exports, index } = await readInstagramZip(file.name, file.blob, onProgress);
      const parsed = parseInstagram(exports);
      await attachReferencedMedia(
        parsed,
        index,
        (entry, type) => entry.blob(type),
        onProgress,
      );
      chats.push(...parsed);
      continue;
    }

    if (lower.endsWith('.json')) {
      sawChatFile = true;
      const text = file.text ?? (await file.blob.text());
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        if (files.length === 1) throw new Error(`${file.name}: invalid JSON.`);
        continue;
      }

      if (isInstagramExport(data)) {
        instagram.push(data);
      } else if (files.length === 1) {
        throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
      }
      continue;
    }

    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      sawChatFile = true;
      const html = file.text ?? (await file.blob.text());
      if (!isInstagramHtmlExport(html)) {
        if (files.length === 1) throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
        continue;
      }

      const parsedList = parseInstagramHtmlExport(html, path);
      if (parsedList.length > 0) {
        for (const parsed of parsedList) {
          instagram.push({ ...parsed, _sourcePath: path });
        }
        continue;
      }

      const indexData = parseInstagramIndexHtml(html);
      if (indexData.entries.length > 0) {
        registerIndexEntries(indexData, titleMap);
        lastIndex = indexData;
      } else if (files.length === 1) {
        throw new Error('No messages found in the selected Instagram HTML file.');
      }
      continue;
    }

    if (file.blob) {
      looseMediaEntries.push({ name: path, blob: file.blob });
    } else if (files.length === 1) {
      throw new Error(`${file.name}: ${NOT_INSTAGRAM}`);
    }
  }

  if (instagram.length > 0) {
    onProgress?.('Parsing Instagram messages…');
    const titled = applyIndexTitles(instagram, titleMap);
    const parsed = parseInstagram(titled);
    if (looseMediaEntries.length > 0) {
      const index = buildEntryIndex(looseMediaEntries);
      await attachReferencedMedia(
        parsed,
        index,
        (entry, type) => Promise.resolve(entry.blob.slice(0, entry.blob.size, type)),
        onProgress,
      );
    }
    chats.push(...parsed);
  } else if (lastIndex && !sawZip) {
    throw new Error(indexOnlyMessage(lastIndex));
  } else if (!sawZip && !sawChatFile) {
    throw new Error(NOT_INSTAGRAM);
  }

  const nonEmpty = chats.filter((c) => c.messages.length > 0);
  if (nonEmpty.length === 0) {
    throw new Error('No messages found in the selected Instagram export.');
  }

  for (const chat of nonEmpty) {
    chat.id = chatId(chat);
    chat.media ||= [];
  }
  return nonEmpty;
}
