import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { Database } from '../src/db.js';
import { nodeDriver } from '../src/sqlite-node.js';
import { harness } from './mock.js';

let h; let user; let hero;
const PRICE = 190_000; // 0.1234 * 1.3 + 0.02, rounded up
const START = 5_000_000;
const order = () => h.app.db.get('SELECT * FROM orders ORDER BY created_at DESC, rowid DESC LIMIT 1');
const labels = () => user.last().keyboard.flat().map((b) => b.text);
const purchases = () => hero.calls.filter((c) => c.action === 'getNumberV2');
const later = () => new Promise((r) => setTimeout(r, 30));

async function setup(env) {
  h = await harness({ HEROSMS_API_KEY: 'hero-key', ...env });
  hero = h.state.hero;
  user = h.person(7);
  await user.say('/start');
  await user.tap('I agree');
  user.fund(START);
}
beforeEach(() => setup());
afterEach(() => {
  for (const u of h.app.db.all('SELECT id, balance FROM users')) {
    assert.equal(h.app.db.get('SELECT COALESCE(SUM(delta), 0) AS s FROM ledger WHERE user_id = ?', u.id).s, u.balance);
  }
  h.close();
});
async function buy() { await user.press('c:907:9'); await user.tap('Server 2'); }

test('countries show the best price of both servers, and the ones only HeroSMS has', async () => {
  await user.press('s:907:0');
  assert.ok(labels().includes('🇮🇩 $0.19 · Indonesia'), labels().join());
  await user.say('china');
  assert.ok(labels().includes('🇨🇳 $1.19 · China'), labels().join());
  await user.tap('China');
  assert.ok(labels().includes('✅ Buy · $1.19'), labels().join());
  await user.press('c:907:1'); // "USA" is SMSPool's "United States"
  assert.equal(labels().filter((l) => l.includes('Server')).length, 3);
  await user.press('s:250:0'); // Discord is not sold by the mock HeroSMS
  assert.ok(labels().includes('🇮🇩 $0.28 · Indonesia'));
});

test('offers of both servers are compared; the code is delivered', async () => {
  await user.press('c:907:9');
  assert.deepEqual(labels().slice(0, 3), ['2️⃣ Server 2 · $0.19', '1️⃣ Server 1 · $0.28', '1️⃣ Server 1 · best success · up to $0.54']);
  await user.tap('Server 2');
  assert.equal(user.balance(), START - PRICE);
  assert.match(user.last().text, /\+628999/);
  assert.deepEqual([purchases()[0].service, purchases()[0].country, purchases()[0].maxPrice], ['tg', '6', '0.1234']);
  assert.equal(h.state.purchases.size, 0);
  Object.assign(hero.active[0], { smsCode: '55555', smsText: 'Code 55555' });
  await h.app.orders.tick();
  assert.equal(order().status, 'completed');
  assert.match(user.last().text, /<code>55555<\/code>/);
  assert.equal(user.last().text.includes('HeroSMS'), false);
});

test('a lost reply is refunded and never bought again', async () => {
  hero.purchase = () => [502, 'Bad gateway'];
  await buy();
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), START);
  await h.app.orders.tick();
  assert.equal(purchases().length, 1);
  await later();
  assert.ok(h.state.sent.some((m) => m.chatId === 1 && m.text.includes('no clear answer')));
});

test('a purchase interrupted by a restart is refunded, not repeated', async () => {
  await buy();
  h.app.db.run("UPDATE orders SET status = 'buying', created_at = created_at - 15000");
  await h.app.orders.tick();
  assert.equal(order().status, 'refunded');
  assert.equal(purchases().length, 1);
  assert.equal(user.balance(), START);
});

test('refusals refund at once; problems with the account alert the admin', async () => {
  for (const [reply, screen, alert] of [
    [[200, 'NO_NUMBERS'], /No number was available/, null],
    [[400, { title: 'WRONG_MAX_PRICE', details: '', info: { min: 1 } }], /No number was available/, null],
    [[200, 'NO_BALANCE'], /Temporarily unavailable/, 'BALANCE_ERROR'],
    [[200, 'BANNED:2027-01-01'], /Temporarily unavailable/, 'BANNED'],
  ]) {
    hero.purchase = () => reply;
    await buy();
    assert.equal(user.balance(), START);
    assert.match(user.last().text, screen);
    await later();
    if (alert) assert.ok(h.state.sent.some((m) => m.chatId === 1 && m.text.includes(alert)), alert);
  }
});

test('cancel: too early, cancelled, or the code came first', async () => {
  await buy();
  hero.cancel = 'EARLY_CANCEL_DENIED';
  await user.tap('Cancel');
  assert.equal(order().status, 'active');
  hero.cancel = 'ACCESS_CANCEL';
  await user.tap('Cancel');
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), START);
  await buy();
  hero.cancel = 'OTP_RECEIVED';
  hero.status[order().provider_id] = 'STATUS_OK:777';
  await user.tap('Cancel');
  assert.equal(order().code, '777');
  assert.equal(user.balance(), START - PRICE);
});

test('an activation refunded by HeroSMS is refunded to the customer', async () => {
  await buy();
  hero.active = [];
  hero.status[order().provider_id] = 'STATUS_CANCEL';
  await h.app.orders.tick();
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), START);
});

test('one server being down does not stop the other', async () => {
  await user.press('c:907:9'); await user.tap('Server 1 · $0.28');
  await buy();
  h.app.pools.herosms.active = async () => { throw new Error('down'); };
  h.app.pools.herosms.price = async () => { throw new Error('down'); };
  h.state.active[0].code = '48213';
  await h.app.orders.tick();
  assert.equal(h.app.db.get("SELECT status FROM orders WHERE provider = 'smspool'").status, 'completed');
  await user.press('c:907:9');
  assert.ok(labels()[0].includes('Cheapest'));
});

test('orders of a removed provider are refunded once expired', async () => {
  await buy();
  delete h.app.pools.herosms;
  await h.app.orders.tick();
  assert.equal(order().status, 'active');
  h.app.db.run('UPDATE orders SET expires_at = 1');
  await h.app.orders.tick();
  assert.equal(user.balance(), START);
});

test('stats list both balances; a wrong key alerts without leaking it', async () => {
  const admin = h.person(1);
  await admin.say('/stats');
  assert.match(admin.last().text, /SMSPool balance: <b>\$42\.00<\/b>\n🏦 HeroSMS balance: <b>\$7\.50/);
  h.close();
  await setup({ HEROSMS_API_KEY: 'secret-key' });
  await h.app.checkProviderBalance();
  await later();
  assert.ok(h.state.sent.some((m) => m.chatId === 1 && m.text.includes('BAD_KEY')));
  assert.ok(!JSON.stringify(h.state.sent).includes('secret-key'));
  await user.press('c:907:9'); // the catalogue still works through SMSPool
  assert.ok(labels()[0].includes('Cheapest'));
});

test('a 1.1.0 database is upgraded in place and its open order still completes', async () => {
  const driver = nodeDriver(':memory:');
  driver.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, name TEXT, lang TEXT NOT NULL DEFAULT 'en', balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0), banned INTEGER NOT NULL DEFAULT 0, terms_at INTEGER, input TEXT, created_at INTEGER NOT NULL) STRICT;
    CREATE TABLE quotes (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, service_id INTEGER NOT NULL, service TEXT NOT NULL, country_id INTEGER NOT NULL, country TEXT NOT NULL, tier TEXT NOT NULL, cost INTEGER NOT NULL, price INTEGER NOT NULL, created_at INTEGER NOT NULL) STRICT;
    CREATE TABLE orders (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), service_id INTEGER NOT NULL, service TEXT NOT NULL, country_id INTEGER NOT NULL, country TEXT NOT NULL, tier TEXT NOT NULL, max_cost INTEGER NOT NULL, cost INTEGER, price INTEGER NOT NULL, status TEXT NOT NULL CHECK (status IN ('buying','active','completed','refunded')), provider_id TEXT, phone TEXT, code TEXT, sms TEXT, message_id INTEGER, expires_at INTEGER, created_at INTEGER NOT NULL) STRICT;
    INSERT INTO users VALUES (7, NULL, 'Alex', 'en', 100, 0, 1, NULL, 1);
    INSERT INTO orders VALUES ('a', 7, 907, 'Telegram', 9, 'Indonesia', 'cheap', 200000, NULL, 280000, 'buying', NULL, NULL, NULL, NULL, NULL, NULL, ${Date.now() - 20_000});`);
  const db = new Database(driver);
  new Database(driver); // running it again changes nothing
  assert.equal(db.get('SELECT provider FROM orders').provider, 'smspool');
  h.app.orders.db = db;
  await h.app.orders.tick();
  const [, params] = h.state.calls.find(([path]) => path === '/purchase/sms');
  assert.deepEqual([params.service, params.country], ['907', '9']);
  assert.equal(db.get('SELECT status FROM orders').status, 'active');
  h.app.orders.db = h.app.db;
  db.close();
});
