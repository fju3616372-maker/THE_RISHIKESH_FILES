/**
 * Instagram HTML export parser (message_*.html).
 *
 * Runs purely with string scanning (no DOMParser), so it works identically
 * inside Web Workers and Node.js tests without DOM dependencies.
 *
 * Supports:
 *   - Meta Accounts Center HTML exports (2024–2026: h1 title, h2/_a6-h sender,
 *     _a6-p/_2let body, _a6-o timestamp, _a6-q reactions)
 *   - Classic Instagram HTML exports (2020–2023: div._a6-g / section._a6-g,
 *     "Participants: ..." card)
 *   - Legacy Instagram/Facebook HTML exports (2019–2021: _2lej, _2lek/_2pio,
 *     _2let, _2lem)
 *
 * Returns the same raw export object shape as Instagram JSON files so
 * parseInstagram() handles merging, deduplication, reactions, and owner
 * detection identically for both formats.
 */

import { fixEncoding, normalizeMediaPath } from './instagram.js';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const IGNORE_SENDER_LABELS = new Set([
  'participants',
  'messages',
  'your instagram activity',
  'instagram',
]);

const UI_ASSET_RE = /(^|\/)files\/.*\.(png|jpe?g|svg|gif)$/i;
const EXTERNAL_URL_RE = /^https?:\/\//i;
const DATA_URL_RE = /^data:/i;
const RELATIVE_MEDIA_PREFIX_RE = /^(photos|videos|audio|gifs|stickers|images)\//i;

/**
 * Decodes HTML named, decimal, and hex entities (using fromCodePoint so
 * emoji surrogate pairs decode cleanly).
 */
export function decodeHtmlEntities(input) {
  if (!input || !input.includes('&')) return input || '';
  return input.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return Object.hasOwn(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : match;
  });
}

function getAttr(attrText, name) {
  if (!attrText) return '';
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i');
  const match = attrText.match(re);
  if (!match) return '';
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? '');
}

function classTokens(attrText) {
  const cls = getAttr(attrText, 'class');
  return new Set(cls.split(/\s+/).filter(Boolean));
}

function hasAnyClass(tokens, candidates) {
  for (const c of candidates) {
    if (tokens.has(c)) return true;
  }
  return false;
}

/**
 * Finds the end of the opening tag starting at `start` (skipping `>` inside quotes).
 */
function findTagEnd(html, start) {
  let quote = '';
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

/**
 * Parses a tag opening beginning at `<` (`index`). Returns null if it is not
 * a valid element open/close tag.
 */
function readTag(html, index) {
  if (html[index] !== '<') return null;
  if (html.startsWith('<!--', index)) {
    const end = html.indexOf('-->', index + 4);
    return { kind: 'comment', end: end === -1 ? html.length : end + 3 };
  }
  const tagEnd = findTagEnd(html, index + 1);
  if (tagEnd === -1) return null;

  const raw = html.slice(index + 1, tagEnd);
  const closing = raw.startsWith('/');
  const body = closing ? raw.slice(1).trim() : raw.trim();
  const nameMatch = body.match(/^([a-z][a-z0-9]*)/i);
  if (!nameMatch) return null;

  const name = nameMatch[1].toLowerCase();
  const attrs = closing ? '' : body.slice(nameMatch[0].length);
  const selfClosing = !closing && (VOID_TAGS.has(name) || /\/\s*$/.test(body));

  return {
    kind: closing ? 'close' : 'open',
    name,
    attrs,
    selfClosing,
    start: index,
    contentStart: tagEnd + 1,
    end: tagEnd + 1,
  };
}

/**
 * Given an opening tag, locates its matching closing tag in O(remaining).
 */
function findClosingTag(html, openTag) {
  if (openTag.selfClosing) return { contentEnd: openTag.end, blockEnd: openTag.end };

  let depth = 1;
  let pos = openTag.contentStart;
  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) break;
    const tag = readTag(html, lt);
    if (!tag) {
      pos = lt + 1;
      continue;
    }
    if (tag.kind === 'comment') {
      pos = tag.end;
      continue;
    }
    if (tag.name === openTag.name) {
      if (tag.kind === 'open' && !tag.selfClosing) depth++;
      else if (tag.kind === 'close') depth--;
      if (depth === 0) {
        return { contentEnd: tag.start, blockEnd: tag.end };
      }
    }
    pos = tag.end;
  }

  return { contentEnd: html.length, blockEnd: html.length };
}

/**
 * Linear scan for top-level (non-nested) elements matching `predicate`.
 */
function findTopLevelElements(html, tagNames, predicate) {
  const allowed = new Set(tagNames);
  const found = [];
  let pos = 0;

  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) break;
    const tag = readTag(html, lt);
    if (!tag) {
      pos = lt + 1;
      continue;
    }
    if (tag.kind === 'comment' || tag.kind === 'close') {
      pos = tag.end;
      continue;
    }
    if (allowed.has(tag.name) && predicate(tag, classTokens(tag.attrs))) {
      const { contentEnd, blockEnd } = findClosingTag(html, tag);
      found.push({
        name: tag.name,
        attrs: tag.attrs,
        inner: html.slice(tag.contentStart, contentEnd),
        start: tag.start,
        end: blockEnd,
      });
      pos = blockEnd;
      continue;
    }
    pos = tag.end;
  }

  return found;
}

function findFirstElement(html, tagNames, predicate) {
  const allowed = new Set(tagNames);
  let pos = 0;

  while (pos < html.length) {
    const lt = html.indexOf('<', pos);
    if (lt === -1) break;
    const tag = readTag(html, lt);
    if (!tag) {
      pos = lt + 1;
      continue;
    }
    if (tag.kind === 'comment' || tag.kind === 'close') {
      pos = tag.end;
      continue;
    }
    if (allowed.has(tag.name) && predicate(tag, classTokens(tag.attrs))) {
      const { contentEnd, blockEnd } = findClosingTag(html, tag);
      return {
        name: tag.name,
        attrs: tag.attrs,
        inner: html.slice(tag.contentStart, contentEnd),
        start: tag.start,
        end: blockEnd,
      };
    }
    pos = tag.end;
  }

  return null;
}

/**
 * Strips tags cleanly while preserving line breaks from <br> and block closes.
 */
function htmlToText(fragment) {
  if (!fragment) return '';
  const cleaned = fragment
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(cleaned)
    .replace(/\r/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function safeDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveRelativePath(baseFolder, rawPath) {
  const clean = normalizeMediaPath(safeDecodeUri(rawPath).split('#')[0].split('?')[0]);
  if (!clean) return '';

  const needsBase = rawPath.startsWith('./')
    || rawPath.startsWith('../')
    || RELATIVE_MEDIA_PREFIX_RE.test(clean);

  const combined = needsBase && baseFolder ? `${baseFolder}/${clean}` : clean;
  const parts = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function normalizeHtmlMediaUri(rawSrc, baseFolder) {
  if (!rawSrc || typeof rawSrc !== 'string') return '';
  const trimmed = rawSrc.trim();
  if (!trimmed || DATA_URL_RE.test(trimmed)) return '';
  if (EXTERNAL_URL_RE.test(trimmed)) return '';
  const stripped = trimmed.replace(/^file:\/\//i, '');
  const resolved = resolveRelativePath(baseFolder, stripped);
  if (!resolved || UI_ASSET_RE.test(resolved)) return '';
  return resolved;
}

/**
 * Parses Instagram HTML timestamps into epoch ms.
 * Handles formats like:
 *   "Oct 02, 2024 10:16 am"
 *   "Oct 02, 2024, 10:16:05 AM"
 *   "2 Oct 2024, 10:16"
 *   "Oct 02, 2024 at 10:16 pm"
 *   "2024-10-02 22:16"
 */
export function parseHtmlTimestamp(raw) {
  if (!raw) return 0;
  const text = raw
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\b(a\.m\.|p\.m\.)/gi, (m) => m.replace(/\./g, ''))
    .replace(/\s+at\s+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Month DD, YYYY h:mm[:ss] [am/pm]
  let m = text.match(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (m && Object.hasOwn(MONTHS, m[1].toLowerCase())) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = Number.parseInt(m[2], 10);
    const year = Number.parseInt(m[3], 10);
    let hour = Number.parseInt(m[4], 10);
    const minute = Number.parseInt(m[5], 10);
    const second = m[6] ? Number.parseInt(m[6], 10) : 0;
    const meridiem = m[7]?.toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return new Date(year, month, day, hour, minute, second).getTime();
  }

  // DD Month YYYY h:mm[:ss] [am/pm]
  m = text.match(/^(\d{1,2})\s+([a-z]+),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (m && Object.hasOwn(MONTHS, m[2].toLowerCase())) {
    const day = Number.parseInt(m[1], 10);
    const month = MONTHS[m[2].toLowerCase()];
    const year = Number.parseInt(m[3], 10);
    let hour = Number.parseInt(m[4], 10);
    const minute = Number.parseInt(m[5], 10);
    const second = m[6] ? Number.parseInt(m[6], 10) : 0;
    const meridiem = m[7]?.toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return new Date(year, month, day, hour, minute, second).getTime();
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseReactions(bodyHtml) {
  const reactions = [];
  const lists = findTopLevelElements(bodyHtml, ['ul'], (_tag, tokens) => (
    hasAnyClass(tokens, ['_a6-q', '_tqp'])
  ));

  let stripped = bodyHtml;
  // Remove in reverse order so earlier indices stay valid
  for (let i = lists.length - 1; i >= 0; i--) {
    const list = lists[i];
    stripped = stripped.slice(0, list.start) + stripped.slice(list.end);
    const items = findTopLevelElements(list.inner, ['li'], () => true);
    for (const item of items) {
      const spans = findTopLevelElements(item.inner, ['span'], () => true);
      if (spans.length >= 2) {
        const emoji = fixEncoding(htmlToText(spans[0].inner));
        const actor = fixEncoding(htmlToText(spans[1].inner));
        if (emoji) reactions.push({ reaction: emoji, actor });
        continue;
      }
      const line = fixEncoding(htmlToText(item.inner));
      if (!line) continue;
      // Modern Meta exports write "<li>❤️Me</li>" or "<li>😂 Alex</li>"
      const match = line.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*(.*)$/u);
      if (match) {
        reactions.push({ reaction: match[1], actor: match[2].trim() });
      }
    }
  }

  return { reactions, bodyWithoutReactions: stripped };
}

function extractMediaFromBody(bodyHtml, baseFolder) {
  const photos = [];
  const gifs = [];
  const videos = [];
  const audioFiles = [];
  let sticker = null;
  const mediaSet = new Set();

  const pushPhotoOrSticker = (uri) => {
    if (!uri || mediaSet.has(uri)) return;
    mediaSet.add(uri);
    if (/\/stickers?\//i.test(uri) && !sticker) {
      sticker = { uri };
    } else if (/\.gif$/i.test(uri) || /\/gifs?\//i.test(uri)) {
      gifs.push({ uri });
    } else {
      photos.push({ uri });
    }
  };

  for (const el of findTopLevelElements(bodyHtml, ['img'], () => true)) {
    const uri = normalizeHtmlMediaUri(getAttr(el.attrs, 'src'), baseFolder);
    pushPhotoOrSticker(uri);
  }

  for (const el of findTopLevelElements(bodyHtml, ['video'], () => true)) {
    let rawSrc = getAttr(el.attrs, 'src');
    if (!rawSrc) {
      const sourceEl = findFirstElement(el.inner, ['source'], () => true);
      if (sourceEl) rawSrc = getAttr(sourceEl.attrs, 'src');
    }
    const uri = normalizeHtmlMediaUri(rawSrc, baseFolder);
    if (uri && !mediaSet.has(uri)) {
      mediaSet.add(uri);
      videos.push({ uri });
    }
  }

  for (const el of findTopLevelElements(bodyHtml, ['audio'], () => true)) {
    let rawSrc = getAttr(el.attrs, 'src');
    if (!rawSrc) {
      const sourceEl = findFirstElement(el.inner, ['source'], () => true);
      if (sourceEl) rawSrc = getAttr(sourceEl.attrs, 'src');
    }
    const uri = normalizeHtmlMediaUri(rawSrc, baseFolder);
    if (uri && !mediaSet.has(uri)) {
      mediaSet.add(uri);
      audioFiles.push({ uri });
    }
  }

  return { photos, gifs, videos, audioFiles, sticker, mediaSet };
}

function extractShareFromBody(bodyHtml, mediaSet, baseFolder) {
  const anchors = findTopLevelElements(bodyHtml, ['a'], () => true);
  for (const a of anchors) {
    const href = getAttr(a.attrs, 'href').trim();
    if (!href) continue;
    if (/<(img|video|audio)\b/i.test(a.inner)) continue;

    // Skip links that just point at a local media file we already linked
    if (!EXTERNAL_URL_RE.test(href)) {
      const localUri = normalizeHtmlMediaUri(href, baseFolder);
      if (localUri && mediaSet.has(localUri)) continue;
      continue;
    }

    const label = fixEncoding(htmlToText(a.inner));
    return {
      share: {
        link: href,
        share_text: label && label !== href ? label : '',
      },
      bodyWithoutShare: bodyHtml.slice(0, a.start) + bodyHtml.slice(a.end),
    };
  }
  return { share: null, bodyWithoutShare: bodyHtml };
}

function parseCallDuration(text) {
  const hours = text.match(/(\d+)\s*(?:h|hr|hour)/i);
  const mins = text.match(/(\d+)\s*(?:m|min|minute)/i);
  const secs = text.match(/(\d+)\s*(?:s|sec|second)/i);
  let total = 0;
  if (hours) total += Number.parseInt(hours[1], 10) * 3600;
  if (mins) total += Number.parseInt(mins[1], 10) * 60;
  if (secs) total += Number.parseInt(secs[1], 10);
  return total;
}

function stripEmptyMediaBlocks(bodyHtml) {
  return bodyHtml
    .replace(/<video\b[\s\S]*?<\/video>/gi, '')
    .replace(/<audio\b[\s\S]*?<\/audio>/gi, '')
    .replace(/<img\b[^>]*>/gi, '');
}

function parseTitle(html, folderPath) {
  const header = findFirstElement(html, ['header'], () => true);
  if (header) {
    const h1 = findFirstElement(header.inner, ['h1'], () => true);
    if (h1) {
      const t = fixEncoding(htmlToText(h1.inner));
      if (t && !IGNORE_SENDER_LABELS.has(t.toLowerCase())) return t;
    }
  }

  const h1 = findFirstElement(html, ['h1'], () => true);
  if (h1) {
    const t = fixEncoding(htmlToText(h1.inner));
    if (t && !IGNORE_SENDER_LABELS.has(t.toLowerCase())) return t;
  }

  const titleEl = findFirstElement(html, ['title'], () => true);
  if (titleEl) {
    const cleaned = fixEncoding(htmlToText(titleEl.inner))
      .replace(/\s*\|\s*Instagram$/i, '')
      .trim();
    if (cleaned && !IGNORE_SENDER_LABELS.has(cleaned.toLowerCase())) return cleaned;
  }

  if (folderPath) {
    const leaf = folderPath.split('/').pop() || '';
    const cleaned = leaf.replace(/_\d{6,}$/, '').replace(/_/g, ' ').trim();
    if (cleaned) return cleaned;
  }

  return '';
}

function parseParticipantsFromCard(text) {
  const m = text.match(/^Participants:\s*(.+)$/i);
  if (!m) return null;
  return m[1]
    .split(',')
    .map((name) => fixEncoding(name.trim()))
    .filter(Boolean);
}

/**
 * Checks whether an HTML string looks like an Instagram message export file.
 */
export function isInstagramHtmlExport(html) {
  if (!html || typeof html !== 'string') return false;
  return /class="[^"]*\b(_a6-g|_2lej|_a6-h|_a6-p)\b/.test(html)
    || /class='[^']*\b(_a6-g|_2lej|_a6-h|_a6-p)\b/.test(html);
}

/**
 * Parses a single Instagram `message_*.html` file into the raw Instagram JSON
 * export object shape consumed by `parseInstagram()`.
 *
 * @param {string} html
 * @param {string} [filePath] - Zip entry path or relative path (for resolving relative media src)
 * @returns {{ participants: Array<{ name: string }>, title: string, messages: object[] }}
 */
export function parseInstagramHtml(html, filePath = '') {
  const normFile = normalizeMediaPath(filePath);
  const slash = normFile.lastIndexOf('/');
  const baseFolder = slash === -1 ? '' : normFile.slice(0, slash);

  const mainEl = findFirstElement(html, ['main'], () => true);
  const scope = mainEl ? mainEl.inner : html;

  let cards = findTopLevelElements(scope, ['div', 'section'], (_tag, tokens) => tokens.has('_a6-g'));
  if (cards.length === 0) {
    cards = findTopLevelElements(scope, ['div', 'section'], (_tag, tokens) => (
      tokens.has('_2lej') || (tokens.has('pam') && tokens.has('uiBoxWhite'))
    ));
  }

  const participants = new Set();
  const parsedMessages = [];

  for (const card of cards) {
    const headerEl = findFirstElement(card.inner, ['h2', 'div', 'header'], (_tag, tokens) => (
      hasAnyClass(tokens, ['_a6-h', '_2lek', '_2pio'])
    ));
    const bodyEl = findFirstElement(card.inner, ['div'], (_tag, tokens) => (
      hasAnyClass(tokens, ['_2let', '_a6-p'])
    ));
    const timeEl = findFirstElement(card.inner, ['div', 'span', 'footer'], (_tag, tokens) => (
      hasAnyClass(tokens, ['_a6-o', '_2lem'])
    ));

    const headerText = headerEl ? fixEncoding(htmlToText(headerEl.inner)) : '';
    const cardParticipants = parseParticipantsFromCard(headerText)
      || (bodyEl ? parseParticipantsFromCard(htmlToText(bodyEl.inner)) : null);
    if (cardParticipants) {
      for (const p of cardParticipants) participants.add(p);
      continue;
    }

    if (!headerText || IGNORE_SENDER_LABELS.has(headerText.toLowerCase())) continue;

    const rawBody = bodyEl ? bodyEl.inner : '';
    const { reactions, bodyWithoutReactions } = parseReactions(rawBody);
    const { photos, gifs, videos, audioFiles, sticker, mediaSet } = extractMediaFromBody(bodyWithoutReactions, baseFolder);
    const { share, bodyWithoutShare } = extractShareFromBody(bodyWithoutReactions, mediaSet, baseFolder);

    let content = fixEncoding(htmlToText(stripEmptyMediaBlocks(bodyWithoutShare)));
    // Drop standalone share URL text if it also appeared outside the anchor tag
    if (share && content === share.link) {
      content = '';
    }

    const isUnsent = /^(this message was unsent|you unsent a message|message unsent)$/i.test(content);
    const isCall = /\b(video chat|audio call|voice call)\b/i.test(content)
      && /\b(started|ended|missed|duration)\b/i.test(content);
    const callDuration = isCall ? parseCallDuration(content) : undefined;

    const hasAnything = Boolean(
      content
      || photos.length
      || gifs.length
      || videos.length
      || audioFiles.length
      || sticker
      || share
      || reactions.length
      || isUnsent
      || isCall,
    );
    if (!hasAnything) continue;

    const timestamp = timeEl ? parseHtmlTimestamp(htmlToText(timeEl.inner)) : 0;
    participants.add(headerText);

    parsedMessages.push({
      sender_name: headerText,
      timestamp_ms: timestamp,
      content,
      type: isCall ? 'Call' : 'Generic',
      reactions,
      photos,
      gifs,
      videos,
      audio_files: audioFiles,
      share,
      sticker,
      is_unsent: isUnsent || undefined,
      call_duration: callDuration,
    });
  }

  // Instagram HTML exports list messages newest-first; reversing preserves
  // true chronological order for messages sharing the same minute timestamp.
  parsedMessages.reverse();

  return {
    participants: [...participants].map((name) => ({ name })),
    title: parseTitle(html, baseFolder),
    messages: parsedMessages,
  };
}
