import { Cache, fetchJson, ProviderError } from './http.js';
import { parseUsd } from './money.js';

const LIFETIME = 20 * 60_000; // numbers without a code are refunded by HeroSMS after 20 minutes
const PAGE = 100;
const TYPES = { NO_NUMBERS: 'OUT_OF_STOCK', WRONG_MAX_PRICE: 'PRICE_NOT_FOUND', NO_BALANCE: 'BALANCE_ERROR' };
const UNCLEAR = ['ERROR_SQL', 'SERVER_ERROR'];

/** Client for the HeroSMS (SMS-Activate style) API: replies are JSON or plain words such as NO_NUMBERS. */
export class HeroSms {
  name = 'HeroSMS';
  /** There is no idempotency key, so a purchase is never repeated. See Orders.#purchase. */
  idempotent = false;
  #key; #url; #cache = new Cache();
  constructor(key, url) { this.#key = key; this.#url = url; }

  /** Returns { word, rest } for plain replies ("STATUS_OK:123") and { body } for JSON ones. */
  async #request(action, params = {}, timeoutMs) {
    let reply;
    try {
      reply = await fetchJson(`${this.#url}?${new URLSearchParams({ api_key: this.#key, action, ...params })}`, { timeoutMs });
    } catch (error) {
      // Never pass the original message on: the URL contains the key.
      throw new ProviderError(`${action}: ${error.name === 'TimeoutError' ? 'timed out' : 'network error'}`);
    }
    const { status, body, raw } = reply;
    if (status >= 500) throw new ProviderError(`${action}: HTTP ${status}`);
    if (body !== null && typeof body === 'object') return body.title && !body.activationId ? { word: String(body.title), rest: '' } : { word: null, body };
    const [, word, rest] = /^"?([A-Z][A-Z_]+)(?::([^]*?))?"?$/.exec(raw.trim()) ?? [];
    if (!word) throw new ProviderError(`${action}: unexpected reply (HTTP ${status})`);
    return { word, rest: rest ?? '' };
  }

  #fail(action, word) {
    return new ProviderError(`${action}: ${word}`, { type: TYPES[word] ?? word, definite: !UNCLEAR.includes(word) });
  }
  async #json(action, params) {
    const { word, body } = await this.#request(action, params);
    if (word) throw this.#fail(action, word);
    return body;
  }

  async balance() {
    const { word, rest } = await this.#request('getBalance');
    const balance = word === 'ACCESS_BALANCE' ? parseUsd(rest) : null;
    if (balance === null) throw this.#fail('getBalance', word ?? 'unexpected reply');
    return balance;
  }

  services() {
    return this.#cache.get('services', 3_600_000, async () =>
      ((await this.#json('getServicesList', { lang: 'en' })).services ?? []).map((s) => ({ id: String(s.code), name: String(s.name).trim() })));
  }

  #countryNames() {
    return this.#cache.get('countries', 3_600_000, async () =>
      new Map(Object.values(await this.#json('getCountries')).map((c) => [Number(c.id), String(c.eng)])));
  }

  /** Prices look like { "6": { "tg": { cost, count } } }. */
  async #prices(serviceId, countryId) {
    const body = await this.#json('getPrices', { service: serviceId, ...(countryId !== undefined && { country: countryId }) });
    return Object.entries(body)
      .map(([id, services]) => ({ id: Number(id), cost: parseUsd(services?.[serviceId]?.cost), stock: Number(services?.[serviceId]?.count) || 0 }))
      .filter((p) => p.cost > 0 && p.stock > 0);
  }

  countries(serviceId) {
    return this.#cache.get(`prices:${serviceId}`, 300_000, async () => {
      const [names, prices] = await Promise.all([this.#countryNames(), this.#prices(serviceId)]);
      return prices.filter((p) => names.has(p.id)).map((p) => ({ id: p.id, name: names.get(p.id), cost: p.cost }));
    });
  }

  async price(serviceId, countryId) {
    const found = (await this.#prices(serviceId, countryId)).find((p) => p.id === Number(countryId));
    return found ? { low: found.cost, high: found.cost, successRate: null, stock: found.stock } : null;
  }

  async purchase({ serviceId, countryId, maxCost }) {
    const { word, body } = await this.#request('getNumberV2', { service: serviceId, country: countryId, maxPrice: String(maxCost / 1e6) }, 45_000);
    if (word) throw this.#fail('getNumberV2', word);
    if (!body.activationId || !body.phoneNumber) throw new ProviderError('getNumberV2: unexpected reply');
    return {
      providerId: String(body.activationId), phone: `+${String(body.phoneNumber).replace(/^\+/, '')}`,
      cost: parseUsd(body.activationCost) ?? maxCost, expiresAt: Date.now() + LIFETIME,
    };
  }

  async active() {
    const found = new Map();
    for (let start = 0; ; start += PAGE) {
      const { word, body } = await this.#request('getActiveActivations', { start, limit: PAGE });
      if (word === 'NO_ACTIVATIONS') break;
      const rows = body?.data ?? body;
      if (word || !Array.isArray(rows)) throw this.#fail('getActiveActivations', word ?? 'unexpected reply');
      for (const r of rows) found.set(String(r.activationId), { code: r.smsCode ? String([r.smsCode].flat().at(-1)) : null, sms: r.smsText ? String([r.smsText].flat().at(-1)) : null });
      if (rows.length < PAGE) break;
    }
    return found;
  }

  async check(providerId) {
    const { word, rest } = await this.#request('getStatus', { id: providerId });
    if (['STATUS_OK', 'STATUS_WAIT_RETRY'].includes(word) && rest) return { state: 'completed', code: rest, sms: null };
    return { state: word === 'STATUS_CANCEL' ? 'refunded' : 'pending' };
  }

  async cancel(providerId) {
    const { word } = await this.#request('setStatus', { id: providerId, status: 8 });
    if (word === 'ACCESS_CANCEL') return 'refunded';
    // Anything but "too early" means the activation is already closed or has a code: check() tells which.
    return word === 'EARLY_CANCEL_DENIED' ? 'refused' : 'archived';
  }
}
