/** fetch + timeout + JSON parsing. `body` is null when the response was not JSON; `raw` is always the text. */
export async function fetchJson(url, { timeoutMs = 20_000, ...options } = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  const raw = await res.text();
  let body = null;
  try { body = JSON.parse(raw); } catch { /* reported as null */ }
  return { status: res.status, body, raw };
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * `definite` means the provider answered and nothing was bought or changed. Anything else
 * (timeout, 5xx, malformed reply) is an UNKNOWN outcome.
 */
export class ProviderError extends Error {
  constructor(message, { type = null, definite = false } = {}) {
    super(message);
    this.type = type;
    this.definite = definite;
  }
}

export class Cache {
  #entries = new Map();
  async get(key, ttlMs, load) {
    const hit = this.#entries.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    try {
      const value = await load();
      if (this.#entries.size > 2000) this.#entries.clear();
      this.#entries.set(key, { value, until: Date.now() + ttlMs });
      return value;
    } catch (error) {
      if (hit) return hit.value; // stale catalogue beats no catalogue; quotes are re-priced anyway
      throw error;
    }
  }
}
