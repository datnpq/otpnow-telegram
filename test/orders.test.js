import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { harness } from './mock.js';

let h; let user;
const PRICE = 280_000; // 0.20 * 1.3 + 0.02
const order = () => h.app.db.get('SELECT * FROM orders ORDER BY created_at DESC, rowid DESC LIMIT 1');
const age = (sql, ...args) => h.app.db.run(sql, ...args);

beforeEach(async () => {
  h = await harness();
  user = h.person(7);
  await user.say('/start');
  await user.tap('I agree');
  user.fund(5_000_000);
});
afterEach(() => {
  // Invariant for every scenario: the ledger always explains the balance.
  for (const u of h.app.db.all('SELECT id, balance FROM users')) {
    assert.equal(h.app.db.get('SELECT COALESCE(SUM(delta), 0) AS s FROM ledger WHERE user_id = ?', u.id).s, u.balance);
  }
  h.close();
});

async function open() {
  await user.tap('Buy a number');
  await user.tap('Telegram');
  await user.tap('Indonesia');
}
async function buy() { await open(); await user.tap('Cheapest'); }

test('buy a number and receive the code', async () => {
  await buy();
  assert.equal(user.balance(), 5_000_000 - PRICE);
  assert.match(user.last().text, /\+6281234567892/);
  h.state.active[0].code = '48213';
  h.state.active[0].full_code = 'Code <48213>';
  await h.app.orders.tick();
  assert.equal(order().status, 'completed');
  assert.match(user.last().text, /<code>48213<\/code>/);
  assert.ok(h.state.sent.some((m) => m.text.includes('Code &lt;48213&gt;')), 'SMS text is escaped');
  await h.app.orders.tick();
  assert.equal(user.balance(), 5_000_000 - PRICE);
});

test('nothing works before the terms are accepted', async () => {
  const other = h.person(8);
  await other.say('/buy');
  assert.match(other.last().text, /Before you start/);
  await other.press('c:907:9');
  assert.match(other.last().text, /Before you start/);
});

test('double tap buys once', async () => {
  await open();
  const { callback_data: data } = user.last().keyboard.flat().find((b) => b.text.includes('Cheapest'));
  await Promise.all([user.press(data), user.press(data), user.press(data)]);
  assert.equal(h.state.purchases.size, 1);
  assert.equal(user.balance(), 5_000_000 - PRICE);
  assert.match(user.last().text, /Waiting for the code/);
});

test("a quote cannot be used by someone else, or after it expires", async () => {
  await open();
  const { callback_data: data } = user.last().keyboard.flat().find((b) => b.text.includes('Cheapest'));
  const thief = h.person(8);
  await thief.say('/start'); await thief.tap('I agree'); thief.fund(5_000_000);
  await thief.press(data);
  age('UPDATE quotes SET created_at = created_at - 700000');
  await user.press(data);
  assert.equal(h.state.purchases.size, 0);
  assert.match(h.state.toast, /expired/);
});

test('insufficient balance never reaches the provider', async () => {
  user.fund(-4_900_000);
  await buy();
  assert.equal(h.state.purchases.size, 0);
  assert.equal(user.balance(), 100_000);
  assert.match(user.last().text, /USDT/);
});

test('out of stock refunds at once; an empty provider account alerts the admin', async () => {
  h.state.purchase = () => [422, { success: 0, type: 'OUT_OF_STOCK', message: 'none' }];
  await buy();
  assert.equal(user.balance(), 5_000_000);
  assert.match(user.last().text, /not charged/);
  h.state.purchase = () => [422, { success: 0, type: 'PRICE_NOT_FOUND', pools: { a: { type: 'BALANCE_ERROR' } } }];
  await user.press('c:907:9'); await user.tap('Cheapest');
  assert.equal(user.balance(), 5_000_000);
  assert.match(user.last().text, /Temporarily unavailable/);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(h.state.sent.some((m) => m.chatId === 1 && m.text.includes('BALANCE_ERROR')));
});

test('a lost reply is retried with the same key and never bought twice', async () => {
  const keys = [];
  h.state.purchase = (p, key) => { keys.push(key); return [502, { message: 'bad gateway' }]; };
  await buy();
  assert.equal(order().status, 'buying');
  assert.equal(user.balance(), 5_000_000 - PRICE);
  h.state.purchase = (p, key) => { keys.push(key); return null; };
  age('UPDATE orders SET created_at = created_at - 15000');
  await h.app.orders.tick();
  assert.equal(order().status, 'active');
  assert.equal(new Set(keys).size, 1);
  assert.match(user.last().text, /Waiting for the code/);
});

test('a provider outage ends in a refund', async () => {
  h.state.purchase = () => [503, {}];
  await buy();
  age('UPDATE orders SET created_at = created_at - 700000');
  await h.app.orders.tick();
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), 5_000_000);
});

test('cancel refunds exactly once', async () => {
  await buy();
  h.state.cancel = [400, { success: 0, message: 'too early' }];
  await user.tap('Cancel');
  assert.equal(order().status, 'active');
  h.state.cancel = null;
  const { id } = order();
  await Promise.all([user.press(`x:${id}`), user.press(`x:${id}`), h.app.orders.tick()]);
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), 5_000_000);
});

test('cancelling when the code has just arrived delivers the code instead', async () => {
  await buy();
  h.state.cancel = [200, { success: 1, action: 'archived' }];
  h.state.check[order().provider_id] = { status: 3, sms: '777', full_sms: '777' };
  await user.tap('Cancel');
  assert.equal(order().status, 'completed');
  assert.equal(user.balance(), 5_000_000 - PRICE);
});

test('an expired order is refunded', async () => {
  await buy();
  h.state.active = [];
  age('UPDATE orders SET expires_at = ?', Date.now() - 60_000);
  await h.app.orders.tick();
  assert.equal(order().status, 'refunded');
  assert.equal(user.balance(), 5_000_000);
  assert.match(user.last().text, /back in your balance/);
});

test('active order limit', async () => {
  for (let i = 0; i < 6; i++) { await user.press('c:907:9'); await user.tap('Cheapest'); }
  assert.equal(h.state.purchases.size, 5);
});

test('search finds services, filters countries and hides blocked ones', async () => {
  await user.say('/buy');
  await user.say('discord');
  assert.ok(user.last().keyboard.flat().some((b) => b.text.endsWith('Discord')));
  await user.say('paypal');
  assert.match(user.last().text, /Nothing found/);
  await user.press('c:5000:9');
  assert.match(user.last().text, /not available/);
  await user.say('/buy'); await user.tap('Telegram'); await user.say('viet');
  assert.equal(user.last().keyboard.flat().filter((b) => b.callback_data?.startsWith('c:')).length, 1);
});

test('other people cannot read or cancel an order; banned users are locked out', async () => {
  await buy();
  const { id } = order();
  const other = h.person(8);
  await other.say('/start'); await other.tap('I agree');
  await other.press(`o:${id}`); await other.press(`x:${id}`);
  assert.ok(!h.state.sent.some((m) => m.chatId === 8 && m.text.includes('+62')));
  assert.equal(order().status, 'active');
  const admin = h.person(1);
  await other.say('/ban 7');
  assert.equal(h.app.db.get('SELECT banned FROM users WHERE id = 7').banned, 0);
  await admin.say('/ban 7');
  await user.say('/buy');
  assert.match(user.last().text, /suspended/);
});

test('admin credit, stats and user lookup', async () => {
  const admin = h.person(1);
  await admin.say('/credit 7 2.50');
  assert.equal(user.balance(), 7_500_000);
  await admin.say('/credit 7 -100');
  assert.equal(user.balance(), 7_500_000);
  await admin.say('/stats');
  assert.match(admin.last().text, /\$42\.00/);
  await admin.say('/user 7');
  assert.match(admin.last().text, /admin \$2\.50/);
});
