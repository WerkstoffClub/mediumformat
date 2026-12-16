const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 3;
const BACKOFF_MS = 1_000;
const TIMEOUT_MS = 20_000;

export type FetchFn = typeof fetch;

/**
 * JSON request with a timeout and retries. Every call in this module only reads,
 * so repeating one is safe. `label` names the call in errors: the URL carries
 * tokens and signatures and must never be printed. `busy` spots a "try again"
 * reply that arrives with HTTP 200; after the last retry the caller gets it as is.
 */
export async function requestJson<T>(
  label: string, url: URL, init: RequestInit = {},
  opts: { fetchFn?: FetchFn; retries?: number; busy?: (reply: T) => boolean } = {},
): Promise<T> {
  const { fetchFn = fetch, retries = MAX_RETRIES, busy = () => false } = opts;
  for (let attempt = 0; ; attempt++) {
    let failure: string;
    let retryable = true;
    try {
      const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await res.text();
      if (res.ok) {
        const reply = parseReply<T>(text);
        if (!busy(reply) || attempt >= retries) return reply;
        failure = 'busy';
      } else {
        failure = `HTTP ${res.status} ${errorText(text)}`.trim();
        retryable = RETRYABLE.has(res.status);
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
    if (!retryable || attempt >= retries) throw new Error(`${label} failed: ${failure}`);
    await new Promise(r => setTimeout(r, BACKOFF_MS * 2 ** attempt));
  }
}

function parseReply<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('the reply is not JSON');
  }
}

/** Only the marketplace's own error fields, never the whole body. */
function errorText(body: string): string {
  try {
    const { code, error, message } = JSON.parse(body) as Record<string, unknown>;
    return [code, error, message].filter(Boolean).join(' ').slice(0, 200);
  } catch {
    return '';
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
