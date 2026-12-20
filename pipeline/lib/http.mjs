// Small fetch wrapper: timeout, retries with backoff, polite User-Agent,
// and an error that says which source failed and why.

export const USER_AGENT = 'ski-dashboard/0.1 (+https://github.com/EchoPlayer/ski-dashboard)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class FetchError extends Error {
  constructor(message, { status, url, body } = {}) {
    super(message);
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

/**
 * Fetch with retries. Retries on network errors, 429 and 5xx.
 * Honours Retry-After (seconds) when the server sends it.
 * @param {string} url
 * @param {object} [opts]
 * @param {number} [opts.retries=3]
 * @param {number} [opts.timeoutMs=45000]
 * @param {object} [opts.headers]
 * @param {string} [opts.method]
 * @param {any} [opts.body]
 * @param {(url:string)=>string} [opts.redact] hides secrets in error messages
 * @returns {Promise<Response>}
 */
export async function fetchWithRetry(url, opts = {}) {
  const { retries = 3, timeoutMs = 45_000, headers = {}, method = 'GET', body, redact = (s) => s } = opts;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        body,
        headers: { 'User-Agent': USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      const text = await res.text().catch(() => '');
      const err = new FetchError(`HTTP ${res.status} from ${redact(url)}: ${text.slice(0, 300)}`, {
        status: res.status, url: redact(url), body: text.slice(0, 2000),
      });
      // Client errors other than 429 won't fix themselves: stop now.
      if (res.status !== 429 && res.status < 500) throw err;
      lastErr = err;
      const retryAfter = Number(res.headers.get('retry-after'));
      if (attempt < retries) await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 120) * 1000 : backoff(attempt));
    } catch (err) {
      if (err instanceof FetchError && err.status && err.status !== 429 && err.status < 500) throw err;
      lastErr = err instanceof FetchError ? err : new FetchError(`${err?.cause?.message || err?.message || err} (${redact(url)})`, { url: redact(url) });
      if (attempt < retries) await sleep(backoff(attempt));
    }
  }
  throw lastErr;
}

function backoff(attempt) {
  return Math.min(30_000, 2_000 * 2 ** attempt) + Math.random() * 1_000;
}

export async function getJson(url, opts) {
  const res = await fetchWithRetry(url, opts);
  return res.json();
}

export async function getText(url, opts) {
  const res = await fetchWithRetry(url, opts);
  return res.text();
}
