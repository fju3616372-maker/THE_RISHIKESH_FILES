import { streamCompiledBundleFromStream } from './bundleFormat.js';

function formatMb(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/**
 * Fetches and streams a remote compiled THE_RISHIKESH_FILES JSON bundle.
 * Chats emit immediately as soon as the `chats` array finishes streaming,
 * while chat media, feed media, and videos keep loading in the background.
 */
export async function loadCompiledBundleFromUrl(
  url,
  { onProgress, onStatus, onStage, signal } = {},
) {
  if (!url) {
    throw new Error('Missing bundle URL.');
  }

  onStatus?.({ phase: 'loading_files', bytesRead: 0, totalBytes: 0, percent: 0, label: 'Loading files…' });

  const isGitHubRelease = /github\.com\/.+\/releases\/download\//i.test(url);
  const timeoutController = new AbortController();
  const onParentAbort = () => timeoutController.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, 20000);
  signal?.addEventListener('abort', onParentAbort, { once: true });

  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      signal: timeoutController.signal,
    });
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }
    if (timedOut) {
      const timeoutErr = new Error(
        'Timed out connecting to the remote JSON file. Check your connection or download it manually.',
        { cause: err },
      );
      timeoutErr.isCorsOrNetwork = true;
      throw timeoutErr;
    }
    if (err?.name === 'AbortError') throw err;
    const message = isGitHubRelease
      ? 'GitHub Releases blocks direct browser downloads (CORS): its 302 redirect to objects.githubusercontent.com omits Access-Control-Allow-Origin headers.'
      : 'Could not download the file directly in the browser due to a network or CORS restriction.';
    const wrapped = new Error(message, { cause: err });
    wrapped.isCorsOrNetwork = true;
    throw wrapped;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }

  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${response.status}).`);
  }

  const contentLength = Number.parseInt(response.headers.get('content-length') || '0', 10);
  const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;

  if (!response.body) {
    throw new Error('Streaming is not supported in this browser for remote downloads.');
  }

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
        label: `Loading chats… ${sizeText}`,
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

  // Tap stream chunks to track exact downloaded bytes in real time
  let streamReader = null;
  const meteredStream = new ReadableStream({
    start() {
      streamReader = response.body.getReader();
    },
    async pull(controller) {
      if (signal?.aborted) {
        await streamReader?.cancel().catch(() => {});
        controller.error(new DOMException('Download cancelled', 'AbortError'));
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
            label: lastBytes < 65536 ? `Loading files… ${sizeText}` : `Loading chats… ${sizeText}`,
          });
        }
        controller.enqueue(value);
      } catch (err) {
        controller.error(err);
      }
    },
    cancel(reason) {
      return streamReader?.cancel(reason);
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
  };
}
