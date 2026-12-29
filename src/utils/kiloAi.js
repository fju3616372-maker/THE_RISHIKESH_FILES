/**
 * Kilo AI Gateway client & compact chat-context builder for the per-chat
 * "Ask AI" assistant. Sends real requests to Kilo's OpenAI-compatible free
 * routing model (`kilo-auto/free`) with zero mock/hardcoded responses.
 */

export const DEFAULT_KILO_MODEL = 'kilo-auto/free';

export const KILO_ENDPOINTS = [
  'https://ai-gateway.kilo.ai/api/v1/chat/completions',
  'https://api.kilo.ai/api/gateway/chat/completions',
];

const KILO_SETTINGS_KEY = 'rishikesh_files_kilo_settings';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man',
  'new', 'now', 'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put',
  'say', 'she', 'too', 'use', 'this', 'that', 'with', 'have', 'from', 'they',
  'will', 'would', 'there', 'their', 'what', 'about', 'which', 'when', 'make',
  'like', 'time', 'just', 'know', 'take', 'into', 'your', 'some', 'them',
  'then', 'than', 'been', 'were', 'also', 'chat', 'tell', 'give', 'show',
  'find', 'list', 'please', 'does', 'could', 'should', 'much', 'many', 'any',
]);

export function readKiloSettings() {
  try {
    const raw = window.localStorage.getItem(KILO_SETTINGS_KEY);
    if (!raw) return { model: DEFAULT_KILO_MODEL, apiKey: '' };
    const parsed = JSON.parse(raw);
    return {
      model: typeof parsed?.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : DEFAULT_KILO_MODEL,
      apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
    };
  } catch {
    return { model: DEFAULT_KILO_MODEL, apiKey: '' };
  }
}

export function writeKiloSettings({ model, apiKey }) {
  try {
    const payload = {
      model: (model || '').trim() || DEFAULT_KILO_MODEL,
      apiKey: (apiKey || '').trim(),
    };
    window.localStorage.setItem(KILO_SETTINGS_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

function formatMsgDate(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function describeMessage(msg) {
  const parts = [];
  const text = (msg.content || '').replace(/\s+/g, ' ').trim();
  if (text) parts.push(text.slice(0, 320));
  if (msg.isUnsent) parts.push('[unsent message]');
  if (msg.photos?.length) parts.push(msg.photos.length > 1 ? `[${msg.photos.length} photos]` : '[photo]');
  if (msg.videos?.length) parts.push(msg.videos.length > 1 ? `[${msg.videos.length} videos]` : '[video]');
  if (msg.audioFiles?.length) parts.push('[voice note]');
  if (msg.sticker) parts.push('[sticker]');
  if (msg.share?.link || msg.share?.text || msg.share?.shareText) {
    parts.push(`[shared link: ${(msg.share.text || msg.share.shareText || msg.share.link || '').slice(0, 120)}]`);
  }
  if (msg.isCall) parts.push('[call]');
  if (parts.length === 0) return '';
  const sender = msg.sender || 'Unknown';
  const when = formatMsgDate(msg.timestamp);
  return when ? `[${when}] ${sender}: ${parts.join(' ')}` : `${sender}: ${parts.join(' ')}`;
}

function extractKeywords(text) {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return [...new Set(words)].slice(0, 10);
}

/**
 * Builds a compact, token-safe context string from the active chat's real
 * messages: summary header + keyword-matched messages across the full history
 * + the most recent messages, capped to `maxChars`.
 */
export function buildChatContext(meta, messages, question = '', maxChars = 14000) {
  const safeMessages = Array.isArray(messages) ? messages : [];
  const totalCount = safeMessages.length;
  const senderCounts = new Map();
  let photoCount = 0;
  let videoCount = 0;
  let audioCount = 0;

  for (const m of safeMessages) {
    if (m.type === 'System' || m.type === 'Reaction') continue;
    const who = m.sender || 'Unknown';
    senderCounts.set(who, (senderCounts.get(who) || 0) + 1);
    photoCount += m.photos?.length || 0;
    videoCount += m.videos?.length || 0;
    audioCount += m.audioFiles?.length || 0;
  }

  const rankedSenders = [...senderCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => `${name} (${count.toLocaleString()} msgs)`)
    .join(', ');

  const firstTs = meta?.firstTs ?? safeMessages[0]?.timestamp ?? null;
  const lastTs = meta?.lastTs ?? safeMessages[totalCount - 1]?.timestamp ?? null;
  const headerLines = [
    `Chat title: ${meta?.title || 'Untitled chat'}`,
    `Participants: ${(meta?.participants || []).join(', ') || 'Unknown'}`,
    meta?.you ? `User ("you"): ${meta.you}` : null,
    `Total messages in chat: ${totalCount.toLocaleString()}`,
    rankedSenders ? `Message counts: ${rankedSenders}` : null,
    firstTs && lastTs ? `Date range: ${formatMsgDate(firstTs)} to ${formatMsgDate(lastTs)}` : null,
    `Media totals: ${photoCount} photos, ${videoCount} videos, ${audioCount} voice notes`,
  ].filter(Boolean);

  const header = headerLines.join('\n');
  const budget = Math.max(2000, maxChars - header.length - 200);

  // Score keyword matches across the whole chat so old topics are ALWAYS found
  const keywords = extractKeywords(question);
  const keywordRanked = [];
  const chosenSet = new Set();
  const chosenEntries = [];
  let usedChars = 0;

  const tryAddIndex = (idx, maxAllowed = budget) => {
    if (chosenSet.has(idx)) return false;
    const m = safeMessages[idx];
    if (!m || m.type === 'System' || m.type === 'Reaction') return false;
    const line = describeMessage(m);
    if (!line) return false;
    const cost = line.length + 1;
    if (usedChars + cost > maxAllowed) return false;
    chosenSet.add(idx);
    chosenEntries.push({ idx, line });
    usedChars += cost;
    return true;
  };

  if (keywords.length > 0) {
    for (let i = 0; i < safeMessages.length; i++) {
      const m = safeMessages[i];
      if (m.type === 'System' || m.type === 'Reaction') continue;
      const lower = (m.content || '').toLowerCase();
      if (!lower) continue;
      let score = 0;
      for (const kw of keywords) {
        if (lower.includes(kw)) score += 1;
      }
      if (score > 0) keywordRanked.push({ idx: i, score });
    }
    keywordRanked.sort((a, b) => b.score - a.score || b.idx - a.idx);
    const keywordBudget = Math.floor(budget * 0.5);
    for (const hit of keywordRanked.slice(0, 80)) {
      tryAddIndex(hit.idx, keywordBudget);
    }
  }

  // Always fill with the newest messages next
  for (let i = totalCount - 1; i >= Math.max(0, totalCount - 120); i--) {
    tryAddIndex(i, budget);
  }

  // Fill any remaining budget with evenly-spaced earlier messages for broad summaries
  if (usedChars < budget && totalCount > 120) {
    const step = Math.max(1, Math.floor((totalCount - 120) / 40));
    for (let i = totalCount - 121; i >= 0; i -= step) {
      tryAddIndex(i, budget);
    }
  }

  chosenEntries.sort((a, b) => a.idx - b.idx);
  const lines = chosenEntries.map((entry) => entry.line);

  const contextText = `${header}\n\nSelected conversation excerpts (${lines.length} of ${totalCount} messages, chronological):\n${lines.join('\n')}`;
  return {
    contextText,
    includedCount: lines.length,
    totalCount,
  };
}

function extractReplyText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : (part?.text || '')))
      .join('')
      .trim();
  }
  return '';
}

/**
 * Calls the Kilo AI Gateway (`kilo-auto/free` by default) with real messages.
 * Falls back to the secondary Kilo endpoint on network/404 errors.
 */
export async function askKiloAi({
  messages,
  apiKey = '',
  model = DEFAULT_KILO_MODEL,
  signal,
}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error('No messages to send to AI.');
  }

  const resolvedModel = (model || '').trim() || DEFAULT_KILO_MODEL;
  const trimmedKey = (apiKey || '').trim();
  const headers = {
    'Content-Type': 'application/json',
  };
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }

  const body = JSON.stringify({
    model: resolvedModel,
    messages,
    temperature: 0.4,
  });

  let lastError = null;
  for (const endpoint of KILO_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body,
        signal,
      });

      if (!response.ok) {
        let detail = '';
        try {
          const errJson = await response.json();
          detail = errJson?.error?.message || errJson?.message || '';
        } catch {
          // Ignore non-JSON error body
        }

        if (response.status === 404 || response.status === 405) {
          lastError = new Error(detail || `Endpoint unavailable (${response.status}).`);
          continue;
        }
        if (response.status === 401 || response.status === 403) {
          throw new Error(
            detail || 'Kilo AI Gateway requires an API key. Tap the gear icon above to add your Kilo API key (or check free access limits).',
          );
        }
        if (response.status === 429) {
          throw new Error(detail || 'Free AI rate limit reached. Wait a moment and try again.');
        }
        throw new Error(detail || `AI request failed (${response.status}).`);
      }

      const data = await response.json();
      const text = extractReplyText(data);
      if (!text) {
        throw new Error('The AI model returned an empty response. Please try rephrasing.');
      }
      return {
        text,
        model: data?.model || resolvedModel,
        endpoint,
      };
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      // Network/CORS errors are worth trying the secondary endpoint once
      if (err instanceof TypeError) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }

  if (lastError instanceof TypeError) {
    throw new Error(
      'Could not reach Kilo AI Gateway from the browser (network or CORS restriction). Check your connection or try adding a Kilo API key in settings.',
      { cause: lastError },
    );
  }
  throw lastError || new Error('Could not reach Kilo AI Gateway.');
}
