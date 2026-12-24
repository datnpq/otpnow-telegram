import { fetchJson } from './http.js';
import { parseUsd } from './money.js';

/**
 * `definite` means SMSPool answered and nothing was bought or changed. Anything else
 * (timeout, 5xx, malformed reply) is an UNKNOWN outcome and must be retried with the
 * same idempotency key, never refunded straight away.
 */
export class SmsPoolError extends Error {
  constructor(message, { type = null, definite = false } = {}) {
    super(message);
    this.type = type;
    this.definite = definite;
  }
}

const plain = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const realCode = (code) => (code && String(code) !== '0' ? String(code) : null);

/** The top-level type can say PRICE_NOT_FOUND while a pool inside failed on BALANCE_ERROR. */
export function errorType(body) {
  const types = [body?.type, ...Object.values(body?.pools ?? {}).map((p) => p?.type)];
  return ['BALANCE_ERROR', 'OUT_OF_STOCK'].find((t) => types.includes(t)) ?? body?.type ?? null;
}

export class SmsPool {
  #key; #url; #cache = new Map();
  constructor(key, url) { this.#key = key; this.#url = url; }

  async #request(path, params = {}, { method = 'POST', headers = {}, timeoutMs } = {}) {
    let status, body;
    try {
      ({ status, body } = await fetchJson(this.#url + path, {
        method, timeoutMs, headers: { authorization: `Bearer ${this.#key}`, ...headers },
        ...(method === 'POST' && { body: new URLSearchParams(params) }),
      }));
    } catch (error) {
      throw new SmsPoolError(`${path}: ${error.name === 'TimeoutError' ? 'timed out' : 'network error'}`);
    }
    if (body === null || status >= 500 || status === 409) throw new SmsPoolError(`${path}: HTTP ${status}`);
    return { status, body };
  }

  async #cached(key, ttlMs, load) {
    const hit = this.#cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    try {
      const value = await load();
      if (this.#cache.size > 2000) this.#cache.clear();
      this.#cache.set(key, { value, until: Date.now() + ttlMs });
      return value;
    } catch (error) {
      if (hit) return hit.value; // stale catalogue beats no catalogue; quotes are re-priced anyway
      throw error;
    }
  }

  async #list(path, params, options) {
    const { body } = await this.#request(path, params, options);
    if (!Array.isArray(body)) throw new SmsPoolError(`${path}: ${plain(body.message) || 'unexpected reply'}`, { definite: true });
    return body;
  }

  async balance() {
    const { body } = await this.#request('/request/balance');
    const balance = parseUsd(body.balance);
    if (balance === null) throw new SmsPoolError(plain(body.message) || 'no balance in reply', { type: body.type, definite: true });
    return balance;
  }

  services() {
    return this.#cached('services', 3_600_000, async () =>
      (await this.#list('/service/retrieve_all', {}, { method: 'GET' })).map((s) => ({ id: Number(s.ID), name: s.name })));
  }

  countries(serviceId) {
    return this.#cached(`countries:${serviceId}`, 300_000, async () =>
      (await this.#list('/request/suggested_countries', { service: serviceId }))
        .map((c) => ({ id: Number(c.country_id), name: c.name, iso: String(c.short_name ?? ''), cost: parseUsd(c.price) }))
        .filter((c) => c.cost > 0)
        .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name)));
  }

  /** Live price and stock for one service in one country, or null when it is not on sale. */
  async price(serviceId, countryId) {
    const params = { service: serviceId, country: countryId };
    const [price, stock] = await Promise.all([
      this.#request('/request/price', params),
      this.#request('/sms/stock', params).catch(() => null),
    ]);
    const low = parseUsd(price.body.price);
    if (!low || low <= 0) return null;
    return {
      low, high: Math.max(low, parseUsd(price.body.high_price) ?? low),
      successRate: Number.isFinite(Number(price.body.success_rate)) ? Number(price.body.success_rate) : null,
      stock: stock?.body.success ? Number(stock.body.amount) : null,
    };
  }

  /** Buy one number, paying at most maxCost. Safe to repeat with the same idempotencyKey. */
  async purchase({ serviceId, countryId, maxCost, best, idempotencyKey }) {
    const { status, body } = await this.#request('/purchase/sms', {
      service: serviceId, country: countryId, quantity: 1,
      max_price: (maxCost / 1e6).toFixed(2), pricing_option: best ? 1 : 0,
    }, { headers: { 'idempotency-key': idempotencyKey }, timeoutMs: 45_000 });
    if (Number(body.success) === 1 && body.order_id) {
      return {
        providerId: String(body.order_id), phone: `+${String(body.number).replace(/^\+/, '')}`,
        cost: parseUsd(body.cost) ?? maxCost,
        expiresAt: Number(body.expiration) > 0 ? Number(body.expiration) * 1000 : Date.now() + (Number(body.expires_in) || 1200) * 1000,
      };
    }
    // Only an explicit failure proves that nothing was bought.
    throw new SmsPoolError(plain(body.message) || `HTTP ${status}`, { type: errorType(body), definite: body.success !== undefined && Number(body.success) === 0 });
  }

  /** Map of provider order id -> { code, sms }. One request covers every order. */
  async active() {
    const rows = await this.#list('/request/active');
    return new Map(rows.map((r) => [String(r.order_code), { code: realCode(r.code), sms: r.full_code || null }]));
  }

  /** state: 'completed' | 'refunded' | 'pending' */
  async check(providerId) {
    const { body } = await this.#request('/sms/check', { orderid: providerId });
    if (Number(body.status) === 3 && realCode(body.sms)) return { state: 'completed', code: realCode(body.sms), sms: body.full_sms || null };
    return { state: Number(body.status) === 6 ? 'refunded' : 'pending' };
  }

  /** 'refunded', 'archived' (it already had a code) or 'refused' (e.g. too early to cancel). */
  async cancel(providerId) {
    const { body } = await this.#request('/sms/cancel', { orderid: providerId });
    if (Number(body.success) !== 1) return 'refused';
    return body.action === 'refunded' ? 'refunded' : 'archived';
  }
}
