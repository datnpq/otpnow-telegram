import { randomBytes } from 'node:crypto';
import { ProviderError } from './http.js';
import { sellPrice, usd } from './money.js';

const QUOTE_TTL = 10 * 60_000;
const GIVE_UP_AFTER = 10 * 60_000;
const CHECK_EVERY = 20_000;

/**
 * Order life cycle:  buying -> active -> completed
 *                        \-------\----> refunded
 * Every transition is guarded by the current status, so a code arriving at the same moment
 * as a cancellation can only ever produce one outcome.
 */
export class Orders {
  #inFlight = new Set();
  #lastCheck = new Map();

  constructor({ db, pools, config, notify, alertAdmins }) {
    Object.assign(this, { db, pools, config, notify, alertAdmins });
  }

  get(id, userId) { return this.db.get('SELECT * FROM orders WHERE id = ? AND user_id = ?', id, userId); }
  recent(userId, limit = 8) {
    return this.db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', userId, limit);
  }

  /** Prices live on the server: callback data only carries an unguessable quote id. */
  quote(userId, service, country, offer, tier, cost) {
    const id = randomBytes(9).toString('base64url');
    const price = sellPrice(cost, this.config.markupPercent, this.config.fixedFee);
    this.db.run('DELETE FROM quotes WHERE created_at < ?', Date.now() - QUOTE_TTL);
    this.db.run(`INSERT INTO quotes (id, user_id, service_id, service, country_id, country, tier, cost, price, created_at, provider, service_ref, country_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, userId, service.id, service.name, country.id, country.name, tier, cost, price, Date.now(), offer.provider, String(offer.serviceRef), String(offer.countryRef));
    return { id, price };
  }

  /**
   * Take the money, then buy. A quote is consumed in the same transaction as the debit, so a
   * double tap cannot buy twice.
   * @returns {{ error: 'expired'|'limit'|'balance' } | { order: object, reason?: string }}
   */
  async buy(userId, quoteId, messageId) {
    const created = this.db.tx(() => {
      const q = this.db.get('SELECT * FROM quotes WHERE id = ? AND user_id = ? AND created_at >= ?', quoteId, userId, Date.now() - QUOTE_TTL);
      if (!q) return { error: 'expired' };
      const { n } = this.db.get("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN ('buying','active')", userId);
      if (n >= this.config.maxActiveOrders) return { error: 'limit' };
      if (this.db.get('SELECT balance FROM users WHERE id = ?', userId).balance < q.price) return { error: 'balance', price: q.price };
      this.db.run('DELETE FROM quotes WHERE id = ?', q.id);
      this.db.run(`INSERT INTO orders (id, user_id, service_id, service, country_id, country, tier, max_cost, price, status, message_id, created_at, provider, service_ref, country_ref)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'buying', ?, ?, ?, ?, ?)`,
        q.id, userId, q.service_id, q.service, q.country_id, q.country, q.tier, q.cost, q.price, messageId ?? null, Date.now(), q.provider, q.service_ref, q.country_ref);
      this.db.move(userId, -q.price, 'order', q.id);
      return {};
    });
    if (created.error) return created;
    const reason = await this.#purchase(this.get(quoteId, userId));
    return { order: this.get(quoteId, userId), reason };
  }

  /**
   * Returns a failure reason when the order was refunded, otherwise undefined.
   *
   * After an unknown outcome an idempotent provider is simply asked again. A provider without
   * idempotency keys must never be asked twice: the customer is refunded, and a number that was
   * bought after all gets no code, so the provider refunds it by itself.
   */
  async #purchase(order, { retry = false } = {}) {
    if (this.#inFlight.has(order.id)) return undefined;
    this.#inFlight.add(order.id);
    const pool = this.pools[order.provider];
    const provider = pool?.name ?? order.provider;
    try {
      if (!pool) throw new ProviderError('no longer configured', { definite: true });
      if (retry && !pool.idempotent) throw new ProviderError('interrupted while buying');
      const n = await pool.purchase({
        serviceId: order.service_ref ?? order.service_id, countryId: order.country_ref ?? order.country_id, maxCost: order.max_cost,
        best: order.tier === 'best', idempotencyKey: `otpnow-${order.id}`,
      });
      this.db.run("UPDATE orders SET status = 'active', provider_id = ?, phone = ?, cost = ?, expires_at = ? WHERE id = ? AND status = 'buying'",
        n.providerId, n.phone, n.cost, n.expiresAt, order.id);
      return undefined;
    } catch (error) {
      if (error.definite) {
        this.#refund(order.id);
        if (!['OUT_OF_STOCK', 'PRICE_NOT_FOUND'].includes(error.type)) {
          this.alertAdmins('provider', `⚠️ ${provider} refused order ${order.id}: ${error.type ?? ''} ${error.message}`, `${order.provider}:${error.type}`);
          return 'unavailable';
        }
        return 'stock';
      }
      if (!pool.idempotent) {
        this.#refund(order.id);
        this.alertAdmins('orders', `⚠️ Order ${order.id} refunded: ${provider} gave no clear answer (${error.message}). If a number was bought, ${provider} refunds it when no code arrives.`, `${order.provider}:unknown`);
        return 'unavailable';
      }
      if (Date.now() - order.created_at > GIVE_UP_AFTER) {
        this.#refund(order.id);
        this.alertAdmins('orders', `⚠️ Order ${order.id} refunded after repeated ${provider} failures (${error.message}). Check your ${provider} history for an orphaned number.`);
        return 'unavailable';
      }
      console.error(`Purchase ${order.id} has an unknown outcome, will retry:`, error.message);
      return undefined;
    } finally {
      this.#inFlight.delete(order.id);
    }
  }

  #refund(id) {
    this.#lastCheck.delete(id);
    return this.db.tx(() => {
      if (!this.db.run("UPDATE orders SET status = 'refunded' WHERE id = ? AND status IN ('buying','active')", id)) return false;
      const o = this.db.get('SELECT user_id, price FROM orders WHERE id = ?', id);
      this.db.move(o.user_id, o.price, 'refund', id);
      return true;
    });
  }

  async #complete(order, { code, sms }) {
    this.#lastCheck.delete(order.id);
    if (this.db.run("UPDATE orders SET status = 'completed', code = ?, sms = ? WHERE id = ? AND status = 'active'", code, sms ?? null, order.id)) {
      await this.notify('code', this.get(order.id, order.user_id));
    }
  }

  /** @returns {'refunded'|'completed'|'early'|'closed'} */
  async cancel(order) {
    if (order.status !== 'active') return 'closed';
    const pool = this.pools[order.provider];
    if (!pool) return 'early';
    const result = await pool.cancel(order.provider_id);
    if (result === 'refused') return 'early';
    if (result === 'refunded') return this.#refund(order.id) ? 'refunded' : 'closed';
    return (await this.#settle(order)) ?? 'early';
  }

  /** Ask the provider about a single order and apply a final state if there is one. */
  async #settle(order) {
    const remote = await this.pools[order.provider].check(order.provider_id);
    if (remote.state === 'completed') { await this.#complete(order, remote); return 'completed'; }
    if (remote.state === 'refunded') return this.#refund(order.id) ? 'refunded' : 'closed';
    return null;
  }

  /** One polling round. */
  async tick() {
    for (const order of this.db.all("SELECT * FROM orders WHERE status = 'buying' AND created_at < ?", Date.now() - 10_000)) {
      if (this.#inFlight.has(order.id)) continue;
      const reason = await this.#purchase(order, { retry: true });
      const now = this.get(order.id, order.user_id);
      if (now.status === 'active') await this.notify('active', now);
      else if (now.status === 'refunded') await this.notify('refunded', now, reason);
    }

    const byProvider = Map.groupBy(this.db.all("SELECT * FROM orders WHERE status = 'active'"), (o) => o.provider);
    // One provider being down must not hold up the other's codes.
    const results = await Promise.allSettled([...byProvider].map(([id, orders]) => this.#poll(this.pools[id], orders)));
    for (const r of results) if (r.status === 'rejected') console.error('Polling:', r.reason.message);
  }

  async #poll(pool, orders) {
    if (!pool) {
      for (const order of orders.filter((o) => Date.now() > o.expires_at)) {
        if (!this.#refund(order.id)) continue;
        this.alertAdmins('orders', `⚠️ Order ${order.id} refunded: its provider (${order.provider}) is no longer configured.`);
        await this.notify('refunded', this.get(order.id, order.user_id));
      }
      return;
    }
    const remote = await pool.active();
    for (const order of orders) {
      try {
        const seen = remote.get(order.provider_id);
        if (seen?.code) await this.#complete(order, seen);
        else if (!seen || Date.now() > order.expires_at) await this.#investigate(order);
      } catch (error) {
        console.error(`Order ${order.id}:`, error.message);
      }
    }
  }

  /** The order vanished from the active list or ran out of time: find out what happened. */
  async #investigate(order) {
    if (Date.now() - (this.#lastCheck.get(order.id) ?? 0) < CHECK_EVERY) return;
    this.#lastCheck.set(order.id, Date.now());
    let result = await this.#settle(order);
    const overdue = Date.now() - order.expires_at;
    if (!result && overdue > 30_000) {
      const cancelled = await this.pools[order.provider].cancel(order.provider_id);
      if (cancelled === 'refunded') result = this.#refund(order.id) ? 'refunded' : 'closed';
      else if (cancelled === 'archived') result = await this.#settle(order);
    }
    if (!result && overdue > GIVE_UP_AFTER) {
      // No code reached the customer, so they get their money back; the operator reconciles.
      result = this.#refund(order.id) ? 'refunded' : 'closed';
      this.alertAdmins('orders', `⚠️ Order ${order.id} (${this.pools[order.provider].name} ${order.provider_id}, ${usd(order.cost ?? 0)}) expired with no clear result. Customer refunded; please check the provider.`);
    }
    if (result === 'refunded') await this.notify('refunded', this.get(order.id, order.user_id));
  }
}
