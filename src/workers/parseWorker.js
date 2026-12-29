/**
 * Web Worker for off-main-thread parsing.
 *
 * Parsing 100k+ messages, running the encoding fix on every string and
 * scanning full Instagram export zips is CPU-intensive. This worker keeps the
 * main thread (and UI) fully responsive during the parse.
 *
 * It's bundled inline (`?worker&inline`) so it runs from a blob: URL, which
 * inherits the page's Content-Security-Policy. A worker loaded from its own
 * .js file would get its policy from that file's HTTP headers instead, and
 * the meta-tag CSP (connect-src 'none') wouldn't apply to it.
 *
 * Input:  { files: Array<{ name, relativePath?, blob }> } -- the user's File objects
 * Output: { progress } | { chats, feedMedia, feedTotalCount } | { error }
 */

import { parseImportBundle } from '../parsers/index.js';

self.onmessage = async (e) => {
  const { files } = e.data;

  try {
    const result = await parseImportBundle(files, {
      onProgress: (progress) => self.postMessage({ progress }),
      onStage: (payload) => self.postMessage({ partial: true, ...payload }),
    });
    if (result.progressive) {
      self.postMessage({ done: true, ...result });
    } else {
      self.postMessage(result);
    }
  } catch (err) {
    self.postMessage({ error: err.message || 'Failed to parse the file.' });
  }
};
