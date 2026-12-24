const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT, name TEXT, lang TEXT NOT NULL DEFAULT 'en',
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  banned INTEGER NOT NULL DEFAULT 0, terms_at INTEGER, input TEXT, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL, balance_after INTEGER NOT NULL,
  kind TEXT NOT NULL, ref TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE (kind, ref)
) STRICT;
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, service_id INTEGER NOT NULL, service TEXT NOT NULL,
  country_id INTEGER NOT NULL, country TEXT NOT NULL, tier TEXT NOT NULL,
  cost INTEGER NOT NULL, price INTEGER NOT NULL, created_at INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'smspool', service_ref TEXT, country_ref TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  service_id INTEGER NOT NULL, service TEXT NOT NULL, country_id INTEGER NOT NULL, country TEXT NOT NULL,
  tier TEXT NOT NULL, max_cost INTEGER NOT NULL, cost INTEGER, price INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('buying','active','completed','refunded')),
  provider_id TEXT, phone TEXT, code TEXT, sms TEXT, message_id INTEGER,
  expires_at INTEGER, created_at INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'smspool', service_ref TEXT, country_ref TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at);
CREATE TABLE IF NOT EXISTS deposits (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  network TEXT NOT NULL, amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','expired','cancelled','paid')),
  txid TEXT, message_id INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS deposits_match ON deposits(network, amount, created_at);
CREATE TABLE IF NOT EXISTS transfers (
  key TEXT PRIMARY KEY, network TEXT NOT NULL, txid TEXT NOT NULL, sender TEXT NOT NULL,
  amount INTEGER NOT NULL, user_id INTEGER, created_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
`;

/**
 * Schema and ledger rules on top of a small synchronous driver ({ exec, all, run, tx, close }),
 * so the same code runs on Node (sqlite-node.js) and Cloudflare Durable Objects (sqlite-do.js).
 */
export class Database {
  #driver;
  constructor(driver) {
    this.#driver = driver;
    driver.exec(SCHEMA);
    this.#upgrade();
  }

  /** 1.2.0: orders remember which provider they were bought from, and that provider's own ids. */
  #upgrade() {
    for (const table of ['quotes', 'orders']) {
      const { sql } = this.get('SELECT sql FROM sqlite_schema WHERE name = ?', table);
      if (sql.includes('service_ref')) continue;
      this.tx(() => {
        for (const column of ["provider TEXT NOT NULL DEFAULT 'smspool'", 'service_ref TEXT', 'country_ref TEXT']) this.#driver.exec(`ALTER TABLE ${table} ADD COLUMN ${column}`);
      });
    }
  }

  all(sql, ...args) { return this.#driver.all(sql, args); }
  get(sql, ...args) { return this.#driver.all(sql, args)[0]; }
  /** Returns the number of changed rows. */
  run(sql, ...args) { return this.#driver.run(sql, args); }
  /** Synchronous transaction: nothing else in the process can interleave with fn. */
  tx(fn) { return this.#driver.tx(fn); }
  close() { this.#driver.close(); }

  getMeta(key) { return this.get('SELECT value FROM meta WHERE key = ?', key)?.value ?? null; }
  setMeta(key, value) {
    this.run('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, String(value));
  }

  /**
   * The only way a balance changes. Call inside tx(). (kind, ref) is unique, so the same
   * event can never be applied twice, and CHECK (balance >= 0) makes overdrafts impossible.
   */
  move(userId, delta, kind, ref) {
    if (!Number.isSafeInteger(delta)) throw new Error('Invalid amount');
    if (!this.run('UPDATE users SET balance = balance + ? WHERE id = ?', delta, userId)) throw new Error('Unknown user');
    const { balance } = this.get('SELECT balance FROM users WHERE id = ?', userId);
    this.run('INSERT INTO ledger (user_id, delta, balance_after, kind, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      userId, delta, balance, kind, ref, Date.now());
    return balance;
  }
}
