import { streamCompiledBundleFromStream } from './bundleFormat.js';

const HEADER_TIMEOUT_MS = 15000;

export const CORS_PROXIES = [
  {
    id: 'corsproxy-io',
    name: 'CorsProxy.io',
    buildUrl: (target) => `https://corsproxy.io/?url=${encodeURIComponent(target)}`,
  },
  {
    id: 'corsfix',
    name: 'Corsfix',
    buildUrl: (target) => `https://proxy.corsfix.com/?${target}`,
  },
  {
    id: 'allorigins',
    name: 'AllOrigins',
    buildUrl: (target) => `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
  },
  {
    id: 'codetabs',
    name: 'CodeTabs',
    buildUrl: (target) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(target)}`,
  },
];

function formatMb(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function buildDownloadCandidates(url) {
  const isGitHubRelease = /github\.com\/.+\/releases\/download\//i.test(url);
  const direct = { id: 'direct', name: 'Direct', requestUrl: url };
  const proxied = CORS_PROXIES.map((p) => ({
    id: p.id,
    name: p.name,
    requestUrl: p.buildUrl(url),
  }));
  return isGitHubRelease ? [...proxied, direct] : [direct, ...proxied];
}

function looksLikeHtml(bytes) {
  if (!bytes || bytes.byteLength === 0) return false;
  const sample = new TextDecoder().decode(bytes.subarray(0, 256)).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html');
}

async function fetchCandidateResponse(candidate, parentSignal) {
  const timeoutController = new AbortController();
  const onParentAbort = () => timeoutController.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, HEADER_TIMEOUT_MS);
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const response = await fetch(candidate.requestUrl, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      signal: timeoutController.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    if (!response.body) {
      throw new Error('Streaming unsupported');
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      throw new Error('Proxy returned HTML instead of JSON');
    }
    return response;
  } catch (err) {
    if (parentSignal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }
    if (timedOut) {
      throw new Error('timed out', { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Fetches and streams a remote compiled THE_RISHIKESH_FILES JSON bundle,
 * automatically falling back through free CORS proxies (CorsProxy.io, Corsfix,
 * AllOrigins, CodeTabs) when GitHub Releases blocks direct browser fetches.
 */
export async function loadCompiledBundleFromUrl(
  url,
  { onProgress, onStatus, onStage, signal } = {},
) {
  if (!url) {
    throw new Error('Missing bundle URL.');
  }

  const candidates = buildDownloadCandidates(url);
  const errors = [];
  let chosenResponse = null;
  let chosenName = '';
  let firstChunk = null;

  for (let i = 0; i < candidates.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }

    const candidate = candidates[i];
    const label = i === 0
      ? `Loading files via ${candidate.name}…`
      : `Trying fallback (${candidate.name} ${i + 1}/${candidates.length})…`;
    onStatus?.({ phase: 'loading_files', bytesRead: 0, totalBytes: 0, percent: 0, label });

    try {
      const response = await fetchCandidateResponse(candidate, signal);
      // Peek the first chunk so proxies that return HTTP 200 HTML error pages are skipped cleanly
      const tempReader = response.body.getReader();
      const first = await tempReader.read();
      if (first.done || !first.value || first.value.byteLength === 0) {
        tempReader.releaseLock();
        throw new Error('empty response');
      }
      if (looksLikeHtml(first.value)) {
        await tempReader.cancel().catch(() => {});
        throw new Error('proxy returned HTML error page');
      }
      chosenResponse = response;
      chosenName = candidate.name;
      firstChunk = { reader: tempReader, value: first.value };
      break;
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      const reason = err instanceof TypeError ? 'CORS/network error' : (err?.message || 'failed');
      errors.push(`${candidate.name}: ${reason}`);
    }
  }

  if (!chosenResponse || !firstChunk) {
    const last = errors[errors.length - 1] || 'unknown error';
    const wrapped = new Error(
      `Could not download via direct fetch or ${CORS_PROXIES.length} free CORS proxies. (${last})`,
    );
    wrapped.isCorsOrNetwork = true;
    throw wrapped;
  }

  const contentLength = Number.parseInt(chosenResponse.headers.get('content-length') || '0', 10);
  const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;

  let sawChats = false;
  let lastBytes = 0;

  const emitProgress = (label) => {
    const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
    onProgress?.(label);
    if (!sawChats) {
      const sizeText = totalBytes > 0
        ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
        : formatMb(lastBytes);
      onStatus?.({
        phase: 'loading_chats',
        bytesRead: lastBytes,
        totalBytes,
        percent: pct,
        label: `Loading chats via ${chosenName}… ${sizeText}`,
      });
    }
  };

  const wrappedOnStage = (payload) => {
    if (payload.bytesRead) lastBytes = payload.bytesRead;
    if (payload.stage === 'chats') {
      sawChats = true;
      onStatus?.({
        phase: 'streaming_media',
        bytesRead: payload.bytesRead || lastBytes,
        totalBytes: payload.totalBytes || totalBytes,
        percent: totalBytes > 0 ? Math.min(99, Math.round(((payload.bytesRead || lastBytes) / totalBytes) * 100)) : 0,
        label: 'Chats ready! Loading media…',
      });
    }
    onStage?.(payload);
  };

  const streamReader = firstChunk.reader;
  let queuedFirst = firstChunk.value;

  const meteredStream = new ReadableStream({
    async pull(controller) {
      if (signal?.aborted) {
        await streamReader.cancel().catch(() => {});
        controller.error(new DOMException('Download cancelled', 'AbortError'));
        return;
      }

      if (queuedFirst) {
        const chunk = queuedFirst;
        queuedFirst = null;
        lastBytes += chunk.byteLength;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
        const sizeText = totalBytes > 0
          ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
          : formatMb(lastBytes);
        onStatus?.({
          phase: 'loading_files',
          bytesRead: lastBytes,
          totalBytes,
          percent: pct,
          label: `Loading files via ${chosenName}… ${sizeText}`,
        });
        controller.enqueue(chunk);
        return;
      }

      try {
        const { done, value } = await streamReader.read();
        if (done) {
          controller.close();
          return;
        }
        lastBytes += value.byteLength;
        if (!sawChats) {
          const pct = totalBytes > 0 ? Math.min(99, Math.round((lastBytes / totalBytes) * 100)) : 0;
          const sizeText = totalBytes > 0
            ? `${formatMb(lastBytes)} / ${formatMb(totalBytes)} (${pct}%)`
            : formatMb(lastBytes);
          onStatus?.({
            phase: lastBytes < 65536 ? 'loading_files' : 'loading_chats',
            bytesRead: lastBytes,
            totalBytes,
            percent: pct,
            label: lastBytes < 65536
              ? `Loading files via ${chosenName}… ${sizeText}`
              : `Loading chats via ${chosenName}… ${sizeText}`,
          });
        }
        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return streamReader.cancel(reason);
    },
  });

  const result = await streamCompiledBundleFromStream(
    meteredStream,
    totalBytes,
    emitProgress,
    wrappedOnStage,
    signal,
  );

  return {
    ...result,
    progressive: true,
    chats: [],
    feedMedia: [],
    feedTotalCount: result.totalFeed || 0,
    source: chosenName,
  };
}
