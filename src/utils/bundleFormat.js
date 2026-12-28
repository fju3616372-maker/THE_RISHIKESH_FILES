/**
 * Single-file compiled JSON bundle format for THE_RISHIKESH_FILES.
 *
 * Schema (version 1):
 * {
 *   "format": "the_rishikesh_files",
 *   "version": 1,
 *   "exportedAt": "2026-12-28T00:00:00.000Z",
 *   "label": "optional display label",
 *   "chats": [
 *     {
 *       "id": "...",
 *       "title": "...",
 *       "platform": "instagram",
 *       "participants": ["..."],
 *       "you": "...",
 *       "youConfident": true,
 *       "messages": [...],
 *       "media": [{ "name": "...", "type": "image/jpeg", "dataUrl": "data:..." }]
 *     }
 *   ],
 *   "feedMedia": [
 *     {
 *       "id": "...",
 *       "name": "media/posts/...",
 *       "kind": "image" | "video",
 *       "category": "posts" | "reels" | "stories" | "archived" | "profile" | "media",
 *       "timestamp": 0,
 *       "type": "image/jpeg",
 *       "dataUrl": "data:..."
 *     }
 *   ]
 * }
 *
 * Also accepts legacy flat arrays of normalized chat objects (or a single
 * normalized chat object) so earlier exports still load cleanly.
 */

import { chatId, mimeFor } from '../parsers/common.js';
import { normalizeMediaPath } from '../parsers/instagram.js';

export const BUNDLE_FORMAT = 'the_rishikesh_files';
export const BUNDLE_VERSION = 1;

function isNormalizedChat(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  if (!Array.isArray(obj.messages)) return false;
  if (obj.platform === 'instagram' || typeof obj.you === 'string' || typeof obj.youConfident === 'boolean') {
    return true;
  }
  if (obj.messages.length === 0) return false;
  const sample = obj.messages[0];
  return sample
    && typeof sample === 'object'
    && 'sender' in sample
    && 'timestamp' in sample
    && !('sender_name' in sample)
    && !('timestamp_ms' in sample);
}

function hasCompiledFormatTag(obj) {
  return typeof obj?.format === 'string' && obj.format.toLowerCase() === BUNDLE_FORMAT;
}

function isFeedItemLike(obj) {
  return Boolean(
    obj
    && typeof obj === 'object'
    && (typeof obj.name === 'string' || typeof obj.dataUrl === 'string' || obj.blob instanceof Blob),
  );
}

/**
 * Detects whether parsed JSON is a compiled THE_RISHIKESH_FILES bundle or a
 * normalized chat array/object exported by this app.
 */
export function isCompiledBundle(data) {
  if (!data) return false;
  if (Array.isArray(data)) {
    return data.length > 0 && data.every((item) => isNormalizedChat(item));
  }
  if (typeof data !== 'object') return false;
  if (hasCompiledFormatTag(data) && (Array.isArray(data.chats) || Array.isArray(data.feedMedia))) {
    return true;
  }
  if (Array.isArray(data.chats)) {
    const hasNormalizedChats = data.chats.length > 0 && data.chats.every((item) => isNormalizedChat(item));
    const hasFeed = Array.isArray(data.feedMedia) && data.feedMedia.length > 0 && data.feedMedia.every(isFeedItemLike);
    if (hasNormalizedChats || hasFeed) return true;
  }
  if (Array.isArray(data.feedMedia) && data.feedMedia.length > 0 && data.feedMedia.every(isFeedItemLike)) {
    return true;
  }
  return isNormalizedChat(data);
}

/**
 * Fast header sniff on the first 8 KB of a JSON Blob so huge 500MB+ compiled
 * bundles are detected immediately without calling blob.text().
 */
export async function peekIsCompiledBundle(blob) {
  if (!blob || typeof blob.slice !== 'function') return false;
  try {
    const head = await blob.slice(0, 8192).text();
    const trimmed = head.replace(/^\uFEFF/, '').trimStart();
    if (!trimmed.startsWith('{')) return false;
    if (/"format"\s*:\s*"the_rishikesh_files"/i.test(trimmed)) return true;
    if (/"feedMedia"\s*:\s*\[/.test(trimmed) && /"chats"\s*:\s*\[/.test(trimmed)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Converts a data: URL to a Blob without calling fetch() (respects
 * strict CSP `connect-src 'none'`).
 */
export function dataUrlToBlob(dataUrl, fallbackMime = 'application/octet-stream') {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return null;

  const header = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  const isBase64 = /;base64$/i.test(header);
  const mimeMatch = header.match(/^([^;,]+)/);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;

  try {
    if (isBase64) {
      const compact = /\s/.test(payload) ? payload.replace(/\s+/g, '') : payload;
      const binary = atob(compact);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Converts a Blob to a base64 data: URL for self-contained JSON export.
 */
export async function blobToDataUrl(blob) {
  const mime = blob.type || 'application/octet-stream';
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function normalizeCompiledMessage(msg, idx) {
  return {
    id: Number.isFinite(msg.id) ? msg.id : idx,
    sender: typeof msg.sender === 'string' ? msg.sender : '',
    timestamp: Number.isFinite(msg.timestamp) ? msg.timestamp : 0,
    content: typeof msg.content === 'string' ? msg.content : '',
    type: typeof msg.type === 'string' ? msg.type : 'Generic',
    ...(msg.reaction ? { reaction: msg.reaction } : {}),
    reactions: Array.isArray(msg.reactions) ? msg.reactions : [],
    photos: Array.isArray(msg.photos) ? msg.photos : [],
    videos: Array.isArray(msg.videos) ? msg.videos : [],
    audioFiles: Array.isArray(msg.audioFiles) ? msg.audioFiles : [],
    share: msg.share && typeof msg.share === 'object' ? msg.share : null,
    sticker: msg.sticker && typeof msg.sticker === 'object' ? msg.sticker : null,
    ...(msg.repliedTo && typeof msg.repliedTo === 'object' ? { repliedTo: msg.repliedTo } : {}),
    ...(msg.isUnsent ? { isUnsent: true } : {}),
    ...(msg.isCall ? { isCall: true } : {}),
    ...(Number.isFinite(msg.callDuration) ? { callDuration: msg.callDuration } : {}),
  };
}

function normalizeCompiledMedia(list) {
  if (!Array.isArray(list)) return [];
  const items = [];
  for (const entry of list) {
    if (!entry || typeof entry.name !== 'string' || !entry.name) continue;
    const { blob: entryBlob, dataUrl, type: entryType } = entry;
    const name = normalizeMediaPath(entry.name);
    const mime = entryType || mimeFor(name);
    let blob = null;
    if (entryBlob instanceof Blob) {
      blob = entryBlob;
    } else if (typeof dataUrl === 'string') {
      blob = dataUrlToBlob(dataUrl, mime);
    }
    if (blob) items.push({ name, blob });
  }
  return items;
}

function normalizeCompiledFeed(list) {
  if (!Array.isArray(list)) return [];
  const items = [];
  for (const [i, entry] of list.entries()) {
    if (!entry || typeof entry !== 'object') continue;
    const { blob: entryBlob, dataUrl, type: entryType, id, category } = entry;
    const name = normalizeMediaPath(entry.name || `media_${i}`);
    const kind = entry.kind === 'video' ? 'video' : 'image';
    const mime = entryType || mimeFor(name);
    let blob = null;
    if (entryBlob instanceof Blob) {
      blob = entryBlob;
    } else if (typeof dataUrl === 'string') {
      blob = dataUrlToBlob(dataUrl, mime);
    }
    if (!blob) continue;
    items.push({
      id: id || `feed-${i}-${name}`,
      name,
      kind,
      category: typeof category === 'string' ? category : 'media',
      timestamp: Number.isFinite(entry.timestamp) ? entry.timestamp : 0,
      blob,
    });
  }
  return items;
}

function normalizeCompiledChatObject(c) {
  if (!c || !Array.isArray(c.messages) || c.messages.length === 0) return null;
  const messages = c.messages.map((m, idx) => normalizeCompiledMessage(m, idx));
  const participants = Array.isArray(c.participants) && c.participants.length > 0
    ? c.participants
    : [...new Set(messages.map((m) => m.sender).filter(Boolean))];
  const title = typeof c.title === 'string' && c.title ? c.title : participants.join(', ');
  const you = typeof c.you === 'string' && c.you ? c.you : (participants[0] || '');
  const normalized = {
    platform: typeof c.platform === 'string' ? c.platform : 'instagram',
    title,
    participants,
    you,
    youConfident: Boolean(c.youConfident),
    messages,
    media: normalizeCompiledMedia(c.media),
  };
  normalized.id = typeof c.id === 'string' && c.id ? c.id : chatId(normalized);
  return normalized;
}

/**
 * Parses a compiled THE_RISHIKESH_FILES bundle (or legacy chat array/object)
 * into `{ chats, feedMedia, label }`.
 */
export function parseCompiledBundle(data) {
  let rawChats = [];
  let rawFeed = [];
  let label = '';

  if (Array.isArray(data)) {
    rawChats = data;
  } else if (data && typeof data === 'object' && (hasCompiledFormatTag(data) || Array.isArray(data.chats) || Array.isArray(data.feedMedia))) {
    rawChats = Array.isArray(data.chats) ? data.chats : [];
    rawFeed = Array.isArray(data.feedMedia) ? data.feedMedia : [];
    label = typeof data.label === 'string' ? data.label : '';
  } else if (data && isNormalizedChat(data)) {
    rawChats = [data];
  }

  const chats = rawChats.map(normalizeCompiledChatObject).filter(Boolean);

  return {
    label,
    chats,
    feedMedia: normalizeCompiledFeed(rawFeed),
  };
}

const STREAM_PARSE_THRESHOLD_BYTES = 64 * 1024 * 1024;

/**
 * Streams a large compiled THE_RISHIKESH_FILES JSON Blob array-element by
 * array-element so 500MB+ single-file exports import completely without
 * hitting V8's maximum string length.
 */
async function streamCompiledBundleBlob(blob, onProgress) {
  const reader = blob.stream().getReader();
  const decoder = new TextDecoder();
  const totalBytes = blob.size || 0;
  let bytesRead = 0;

  let section = null; // null | 'chats' | 'feedMedia'
  let inString = false;
  let escaped = false;
  let depth = 0;
  let arrayDepth = 0;
  let objStart = -1;
  let objParts = [];
  let keyWindow = '';
  let lastProgressAt = 0;

  const chats = [];
  const feedMedia = [];
  let label = '';

  const report = (force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < 120) return;
    lastProgressAt = now;
    const pct = totalBytes > 0 ? Math.min(99, Math.round((bytesRead / totalBytes) * 100)) : 0;
    onProgress?.(
      `Importing compiled bundle (${pct}%) · ${chats.length} chats · ${feedMedia.length} feed items…`,
    );
  };

  const handleCompletedObject = (rawText) => {
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }
    if (section === 'chats') {
      const normalized = normalizeCompiledChatObject(parsed);
      if (normalized) chats.push(normalized);
    } else if (section === 'feedMedia') {
      const [item] = normalizeCompiledFeed([parsed]);
      if (item) feedMedia.push(item);
    }
  };

  const scanChunk = (chunk, isLast) => {
    const len = chunk.length;
    if (objStart === 0 && depth > 0) {
      // Continuing an object across chunk boundary
      objStart = 0;
    } else {
      objStart = -1;
    }

    for (let i = 0; i < len; i++) {
      const ch = chunk[i];

      if (inString) {
        if (section === null && depth === 0) {
          keyWindow = `${keyWindow}${ch}`.slice(-64);
        }
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
          if (section === null && depth === 0 && !label) {
            const lm = keyWindow.match(/"label"\s*:\s*"([^"]*)"$/);
            if (lm) label = lm[1];
          }
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        if (section === null && depth === 0) {
          keyWindow = `${keyWindow}${ch}`.slice(-64);
        }
        continue;
      }

      if (section === null) {
        keyWindow = `${keyWindow}${ch}`.slice(-64);
        if (ch === '[') {
          if (/"chats"\s*:\s*\[$/.test(keyWindow)) {
            section = 'chats';
            arrayDepth = 1;
            keyWindow = '';
          } else if (/"feedMedia"\s*:\s*\[$/.test(keyWindow)) {
            section = 'feedMedia';
            arrayDepth = 1;
            keyWindow = '';
          }
        }
        continue;
      }

      if (depth === 0) {
        if (ch === '{') {
          depth = 1;
          objStart = i;
          objParts = [];
        } else if (ch === ']') {
          arrayDepth -= 1;
          if (arrayDepth === 0) {
            section = null;
            keyWindow = '';
          }
        }
        continue;
      }

      if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const slice = chunk.slice(objStart, i + 1);
          objParts.push(slice);
          const rawObj = objParts.join('');
          objParts = [];
          objStart = -1;
          handleCompletedObject(rawObj);
        }
      }
    }

    if (depth > 0 && objStart >= 0) {
      objParts.push(chunk.slice(objStart));
      objStart = 0;
    }

    if (isLast && depth > 0 && objParts.length > 0) {
      objParts = [];
      objStart = -1;
    }
  };

  let streamDone = false;
  while (!streamDone) {
    const { done, value } = await reader.read();
    if (done) {
      streamDone = true;
      const tail = decoder.decode();
      if (tail) scanChunk(tail, true);
    } else {
      bytesRead += value.byteLength;
      const text = decoder.decode(value, { stream: true });
      scanChunk(text, false);
      report(false);
    }
  }

  report(true);
  return { label, chats, feedMedia };
}

/**
 * Parses a compiled bundle from a Blob, automatically streaming files >= 64 MB
 * so huge single-file JSON backups import completely without running out of memory.
 */
export async function parseCompiledBundleFromBlob(blob, onProgress) {
  onProgress?.('Detected compiled THE_RISHIKESH_FILES bundle…');
  if (blob.size >= STREAM_PARSE_THRESHOLD_BYTES && typeof blob.stream === 'function') {
    return streamCompiledBundleBlob(blob, onProgress);
  }
  const text = (await blob.text()).replace(/^\uFEFF/, '');
  const data = JSON.parse(text);
  if (!isCompiledBundle(data)) return null;
  onProgress?.('Decoding compiled chats and media…');
  return parseCompiledBundle(data);
}

function collectAllowedMediaNames(messages) {
  const allowed = new Set();
  for (const m of messages) {
    for (const p of m.photos || []) {
      if (p.uri) allowed.add(normalizeMediaPath(p.uri));
    }
    for (const v of m.videos || []) {
      if (v.uri) allowed.add(normalizeMediaPath(v.uri));
    }
    for (const a of m.audioFiles || []) {
      if (a.uri) allowed.add(normalizeMediaPath(a.uri));
    }
    if (m.sticker?.uri) allowed.add(normalizeMediaPath(m.sticker.uri));
  }
  return allowed;
}

/**
 * Serializes selected chats (and optional non-chat feedMedia) into the single
 * compiled JSON bundle format.
 */
export async function buildCompiledBundle(chats, feedMedia, options, onProgress) {
  const {
    includePhotos = true,
    includeVideos = true,
    includeAudio = true,
    includeStickers = true,
    includeReactions = true,
    includeShares = true,
    includeFeed = true,
    embedMedia = true,
    label = '',
  } = options;

  const outChats = [];
  const totalBlobs =
    chats.reduce((sum, c) => sum + (embedMedia ? (c.media?.length || 0) : 0), 0)
    + (includeFeed && embedMedia ? feedMedia.length : 0);
  let done = 0;

  for (const chat of chats) {
    const messages = chat.messages.map((m) => {
      const next = {
        sender: m.sender,
        timestamp: m.timestamp,
        content: m.content,
        type: m.type,
        ...(m.reaction ? { reaction: m.reaction } : {}),
        reactions: includeReactions ? (m.reactions || []) : [],
        photos: includePhotos ? (m.photos || []) : [],
        videos: includeVideos ? (m.videos || []) : [],
        audioFiles: includeAudio ? (m.audioFiles || []) : [],
        share: includeShares ? (m.share || null) : null,
        sticker: includeStickers ? (m.sticker || null) : null,
        ...(m.repliedTo ? { repliedTo: m.repliedTo } : {}),
        ...(m.isUnsent ? { isUnsent: true } : {}),
        ...(m.isCall ? { isCall: true } : {}),
        ...(Number.isFinite(m.callDuration) ? { callDuration: m.callDuration } : {}),
      };
      return next;
    });

    const allowedUris = collectAllowedMediaNames(messages);
    const outMedia = [];
    for (const item of chat.media || []) {
      const normName = normalizeMediaPath(item.name);
      if (!allowedUris.has(normName)) {
        done++;
        continue;
      }
      if (embedMedia && item.blob instanceof Blob) {
        done++;
        if (done === 1 || done % 5 === 0 || done === totalBlobs) {
          onProgress?.(`Embedding media (${done} / ${totalBlobs})…`);
        }
        const dataUrl = await blobToDataUrl(item.blob);
        outMedia.push({
          name: normName,
          type: item.blob.type || mimeFor(normName),
          dataUrl,
        });
      } else {
        outMedia.push({
          name: normName,
          type: item.blob?.type || mimeFor(normName),
        });
      }
    }

    outChats.push({
      id: chat.id,
      title: chat.title,
      platform: chat.platform,
      participants: chat.participants,
      you: chat.you,
      youConfident: chat.youConfident,
      messages,
      media: outMedia,
    });
  }

  const outFeed = [];
  if (includeFeed && feedMedia.length > 0) {
    for (const item of feedMedia) {
      if (item.kind === 'image' && !includePhotos) continue;
      if (item.kind === 'video' && !includeVideos) continue;
      if (embedMedia && item.blob instanceof Blob) {
        done++;
        if (done === 1 || done % 5 === 0 || done === totalBlobs) {
          onProgress?.(`Embedding feed media (${done} / ${totalBlobs})…`);
        }
        const dataUrl = await blobToDataUrl(item.blob);
        outFeed.push({
          id: item.id,
          name: item.name,
          kind: item.kind,
          category: item.category,
          timestamp: item.timestamp || 0,
          type: item.blob.type || mimeFor(item.name),
          dataUrl,
        });
      } else {
        outFeed.push({
          id: item.id,
          name: item.name,
          kind: item.kind,
          category: item.category,
          timestamp: item.timestamp || 0,
          type: item.blob?.type || mimeFor(item.name),
        });
      }
    }
  }

  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    ...(label ? { label } : {}),
    chats: outChats,
    feedMedia: outFeed,
  };
}

/**
 * Serializes a single chat (with optional embedded base64 media) into a JSON
 * string chunk so huge 500MB+ exports never hold the entire bundle string in RAM.
 */
export async function serializeChatChunk(chat, options, { onMediaProgress, shouldStop } = {}) {
  const {
    includePhotos = true,
    includeVideos = true,
    includeAudio = true,
    includeStickers = true,
    includeReactions = true,
    includeShares = true,
    embedMedia = true,
  } = options;

  const messages = (chat.messages || []).map((m) => ({
    sender: m.sender,
    timestamp: m.timestamp,
    content: m.content,
    type: m.type,
    ...(m.reaction ? { reaction: m.reaction } : {}),
    reactions: includeReactions ? (m.reactions || []) : [],
    photos: includePhotos ? (m.photos || []) : [],
    videos: includeVideos ? (m.videos || []) : [],
    audioFiles: includeAudio ? (m.audioFiles || []) : [],
    share: includeShares ? (m.share || null) : null,
    sticker: includeStickers ? (m.sticker || null) : null,
    ...(m.repliedTo ? { repliedTo: m.repliedTo } : {}),
    ...(m.isUnsent ? { isUnsent: true } : {}),
    ...(m.isCall ? { isCall: true } : {}),
    ...(Number.isFinite(m.callDuration) ? { callDuration: m.callDuration } : {}),
  }));

  const allowedUris = collectAllowedMediaNames(messages);
  const mediaEntries = (chat.media || []).filter((item) => allowedUris.has(normalizeMediaPath(item.name)));
  const outMedia = [];

  for (const [idx, item] of mediaEntries.entries()) {
    if (shouldStop?.()) return null;
    const normName = normalizeMediaPath(item.name);
    if (embedMedia && item.blob instanceof Blob) {
      onMediaProgress?.(idx + 1, mediaEntries.length, normName);
      const dataUrl = await blobToDataUrl(item.blob);
      outMedia.push({
        name: normName,
        type: item.blob.type || mimeFor(normName),
        dataUrl,
      });
    } else {
      outMedia.push({
        name: normName,
        type: item.blob?.type || mimeFor(normName),
      });
    }
  }

  return JSON.stringify({
    id: chat.id,
    title: chat.title,
    platform: chat.platform,
    participants: chat.participants,
    you: chat.you,
    youConfident: chat.youConfident,
    messages,
    media: outMedia,
  });
}

/**
 * Serializes a single non-chat feedMedia item into a JSON string chunk.
 */
export async function serializeFeedItemChunk(item, options) {
  const { includePhotos = true, includeVideos = true, embedMedia = true } = options;
  if (item.kind === 'image' && !includePhotos) return null;
  if (item.kind === 'video' && !includeVideos) return null;

  const base = {
    id: item.id,
    name: item.name,
    kind: item.kind,
    category: item.category,
    timestamp: item.timestamp || 0,
    type: item.blob?.type || mimeFor(item.name),
  };

  if (embedMedia && item.blob instanceof Blob) {
    return JSON.stringify({
      ...base,
      dataUrl: await blobToDataUrl(item.blob),
    });
  }
  return JSON.stringify(base);
}
