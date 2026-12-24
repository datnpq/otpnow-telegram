/** fetch + timeout + JSON parsing. `body` is null when the response was not JSON. */
export async function fetchJson(url, { timeoutMs = 20_000, ...options } = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  const raw = await res.text();
  let body = null;
  try { body = JSON.parse(raw); } catch { /* reported as null */ }
  return { status: res.status, body };
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
