import { randomInt } from 'node:crypto';

/** A late payment is still credited automatically for a day; its amount stays reserved until then. */
export const MATCH_WINDOW = 24 * 3_600_000;
const MAX_PER_HOUR = 10;
/** How far a transfer may be from a request to be suggested to an admin: 1.5 USDT, a typical exchange fee. */
const NEAR = 1_500_000;

/**
 * One wallet per network, no private keys on the server. Each deposit gets its own exact
 * amount (up to 0.009999 USDT above the round figure), which identifies the payer.
 */
export class Deposits {
  #running = new Map();

  constructor({ db, config, scanners, notify, unmatched, alertAdmins }) {
    Object.assign(this, { db, config, scanners, notify, unmatched, alertAdmins });
  }

  get networks() { return Object.keys(this.scanners); }
  get(id, userId) { return this.db.get('SELECT * FROM deposits WHERE id = ? AND user_id = ?', id, userId); }

  /** @returns {{ deposit: object } | { error: 'limit'|'busy' }} */
  create(userId, network, base) {
    const now = Date.now();
    return this.db.tx(() => {
      const { n } = this.db.get('SELECT COUNT(*) AS n FROM deposits WHERE user_id = ? AND created_at > ?', userId, now - 3_600_000);
      if (n >= MAX_PER_HOUR) return { error: 'limit' };
      for (let attempt = 0; attempt < 50; attempt++) {
        const amount = base + randomInt(1, 10_000);
        if (this.db.get('SELECT 1 FROM deposits WHERE network = ? AND amount = ? AND created_at > ?', network, amount, now - MATCH_WINDOW - 3_600_000)) continue;
        this.db.run("UPDATE deposits SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'", userId);
        const { id } = this.db.get(`INSERT INTO deposits (user_id, network, amount, status, created_at, expires_at)
          VALUES (?, ?, ?, 'pending', ?, ?) RETURNING id`, userId, network, amount, now, now + this.config.depositTtlMs);
        return { deposit: this.get(id, userId) };
      }
      return { error: 'busy' };
    });
  }

  cancel(id, userId) {
    return this.db.run("UPDATE deposits SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'", id, userId) > 0;
  }

  /** Record a transfer once, and credit whoever was given exactly this amount. */
  apply(t) {
    if (t.amount <= 0) return null;
    const result = this.db.tx(() => {
      const isNew = this.db.run('INSERT OR IGNORE INTO transfers (key, network, txid, sender, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        t.key, t.network, t.txid, t.sender, t.amount, Date.now());
      if (!isNew) return null;
      const paidAt = t.at ?? Date.now();
      const d = this.db.get(`SELECT * FROM deposits WHERE network = ? AND amount = ? AND status <> 'paid'
        AND created_at BETWEEN ? AND ? ORDER BY created_at DESC LIMIT 1`, t.network, t.amount, paidAt - MATCH_WINDOW, paidAt + 60_000);
      if (!d) return { unmatched: true };
      this.db.run("UPDATE deposits SET status = 'paid', txid = ? WHERE id = ?", t.txid, d.id);
      this.db.run('UPDATE transfers SET user_id = ? WHERE key = ?', d.user_id, t.key);
      this.db.move(d.user_id, t.amount, 'deposit', t.key);
      return { deposit: this.get(d.id, d.user_id) };
    });
    if (result?.deposit) this.notify('paid', result.deposit);
    // Ignore dust: "address poisoning" spam sends tiny amounts to every wallet.
    else if (result?.unmatched && t.amount >= 500_000) {
      this.unmatched(this.db.get('SELECT rowid AS id, * FROM transfers WHERE key = ?', t.key));
    }
    return result;
  }

  /** Open requests this transfer was probably meant for: rounded amounts and deducted fees. Closest first. */
  candidates(t) {
    return this.db.all(`SELECT d.*, u.name, u.username FROM deposits d JOIN users u ON u.id = d.user_id
      WHERE d.network = ? AND d.status <> 'paid' AND d.created_at BETWEEN ? AND ? AND ABS(d.amount - ?) <= ?
      ORDER BY d.status <> 'pending', ABS(d.amount - ?), d.id DESC`, t.network, t.created_at - MATCH_WINDOW, t.created_at + 60_000, t.amount, NEAR, t.amount)
      .filter((d, i, all) => all.findIndex((x) => x.user_id === d.user_id) === i).slice(0, 4);
  }

  /** Transfers nobody has been credited for, without the dust. */
  waiting() { return this.db.all('SELECT rowid AS id, * FROM transfers WHERE user_id IS NULL AND amount >= 500000 ORDER BY created_at DESC LIMIT 5'); }

  /** Give an unmatched transfer (by txid or row id) to a user, at most once. Returns { amount, deposit } or null. */
  assign(ref, userId) {
    return this.db.tx(() => {
      const t = this.db.get(`SELECT rowid AS id, * FROM transfers WHERE ${typeof ref === 'number' ? 'rowid' : 'txid'} = ? AND user_id IS NULL`, ref);
      if (!t || !this.db.get('SELECT 1 FROM users WHERE id = ?', userId)) return null;
      // The request it was meant for is settled too, or its QR code would invite a second payment.
      const deposit = this.candidates(t).find((d) => d.user_id === userId);
      if (deposit) this.db.run("UPDATE deposits SET status = 'paid', txid = ? WHERE id = ?", t.txid, deposit.id);
      this.db.run('UPDATE transfers SET user_id = ? WHERE key = ?', userId, t.key);
      this.db.move(userId, t.amount, 'deposit', t.key);
      return { amount: t.amount, deposit };
    });
  }

  /** Scan one network. Concurrent callers share the same run. */
  scan(network) {
    if (!this.#running.has(network)) {
      this.#running.set(network, this.#scan(network).finally(() => this.#running.delete(network)));
    }
    return this.#running.get(network);
  }

  async #scan(network) {
    const waiting = this.db.get("SELECT 1 FROM deposits WHERE network = ? AND status <> 'paid' AND created_at > ? LIMIT 1", network, Date.now() - MATCH_WINDOW);
    if (!waiting) return this.scanners[network].skip();
    const gap = await this.scanners[network].scan((t) => this.apply(t));
    if (gap) this.alertAdmins('payments', `⚠️ The bot was offline too long: ${network.toUpperCase()} blocks ${gap[0]}-${gap[1]} were not scanned. Check your wallet for payments and use /credit.`);
  }

  async tick() {
    const results = await Promise.allSettled(this.networks.map((n) => this.scan(n)));
    for (const r of results) if (r.status === 'rejected') console.error('Payment scan:', r.reason.message);
    for (const d of this.db.all("SELECT * FROM deposits WHERE status = 'pending' AND expires_at < ?", Date.now())) {
      if (this.db.run("UPDATE deposits SET status = 'expired' WHERE id = ? AND status = 'pending'", d.id)) this.notify('expired', { ...d, status: 'expired' });
    }
  }
}
