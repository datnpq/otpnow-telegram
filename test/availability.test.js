import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { bscLog, harness } from './mock.js';

let h; let user;
async function setup(env) {
  h = await harness(env);
  user = h.person(7);
  await user.say('/start');
  await user.tap('I agree');
  user.fund(5_000_000);
}
afterEach(() => h.close());
const labels = () => user.last().keyboard.flat().map((b) => b.text).join('|');

test('paused: nothing new can start, whatever was started is finished', async () => {
  await setup();
  const admin = h.person(1);
  await h.app.deposits.tick();
  await user.press('d:bep20:10');
  const deposit = h.app.db.get('SELECT * FROM deposits');
  await user.press('c:907:9'); await user.tap('Cheapest');
  await user.press('c:907:9');
  const quote = user.last().keyboard[0][0].callback_data;
  await admin.say('/pause');
  assert.match(admin.last().text, /Paused/);

  for (const data of ['buy', 's:907:0', 'c:907:9', quote, 'topup', 'n:bep20', 'd:bep20:10']) {
    await user.press(data);
    assert.match(user.last().text, /Temporarily closed/, data);
  }
  for (const text of ['/buy', '/topup', 'telegram', '25']) {
    await user.say(text);
    assert.match(user.last().text, /Temporarily closed/, text);
  }
  assert.equal(h.state.purchases.size, 1);
  assert.equal(h.app.db.get('SELECT COUNT(*) AS n FROM deposits').n, 1);

  const before = user.balance();
  h.state.active[0].code = '48213';
  await h.app.orders.tick();
  assert.match(user.last().text, /48213/);
  h.state.head = 1010; h.state.logs = [bscLog(deposit.amount)];
  await h.app.deposits.tick();
  assert.equal(user.balance(), before + deposit.amount);
  await user.say('/orders');
  assert.match(user.last().text, /latest orders/);

  await user.say('/resume'); // not an admin
  await user.press('buy');
  assert.match(user.last().text, /Temporarily closed/);
  await admin.say('/resume');
  await user.press('buy');
  assert.match(user.last().text, /Choose a service/);
});

test('PAUSED in the configuration cannot be lifted from the chat', async () => {
  await setup({ PAUSED: 'true' });
  const admin = h.person(1);
  await admin.say('/resume');
  assert.match(admin.last().text, /configuration/);
  await user.press('buy');
  assert.match(user.last().text, /Temporarily closed/);
});

test('admins can try payments and purchases while customers cannot', async () => {
  await setup({ PAUSED: 'true' });
  const admin = h.person(1);
  await admin.say('/start');
  await admin.press('accept');
  await h.app.deposits.tick();
  await admin.say('/topup'); await admin.tap('BEP20'); await admin.tap('$5');
  const { amount } = h.app.db.get('SELECT * FROM deposits WHERE user_id = 1');
  h.state.head = 1010; h.state.logs = [bscLog(amount)];
  await h.app.deposits.tick();
  assert.equal(admin.balance(), amount);
  await admin.press('c:907:9'); await admin.tap('Cheapest');
  assert.equal(h.state.purchases.size, 1);
  await user.press('d:bep20:10');
  assert.match(user.last().text, /Temporarily closed/);
});

test('Thai numbers are not sold by either provider, unless the setting is changed', async () => {
  await setup({ HEROSMS_API_KEY: 'hero-key' });
  await user.press('s:907:0');
  assert.doesNotMatch(labels(), /Thailand/);
  await user.press('c:907:199');
  assert.match(user.last().text, /not available/);
  h.app.pools.smspool.countries = async () => { throw new Error('down'); };
  await user.press('s:907:0');
  assert.match(labels(), /Indonesia/);
  assert.doesNotMatch(labels(), /Thailand/);
  h.close();
  await setup({ BLOCKED_COUNTRIES: 'us, id' });
  await user.press('s:907:0');
  assert.match(labels(), /Thailand/);
  assert.doesNotMatch(labels(), /Indonesia|United States/);
  assert.deepEqual(loadConfig({ TELEGRAM_BOT_TOKEN: 'x', SMSPOOL_API_KEY: 'y' }).blockedCountries, ['TH']);
});

test('blocked countries are recognised by name when only the second provider has them', async () => {
  await setup();
  const { Catalog } = await import('../src/catalog.js');
  const sold = ['Hong Kong', 'United Kingdom', 'Russia', 'South Korea', 'China', 'Vietnam', 'Indonesia'];
  const catalog = new Catalog({
    smspool: { countries: async () => { throw new Error('down'); } },
    herosms: { services: async () => [{ id: 'tg', name: 'Telegram' }], countries: async () => sold.map((name, id) => ({ id, name, cost: 1 })) },
  }, ['HK', 'GB', 'RU', 'KR', 'CN', 'VN']);
  assert.deepEqual((await catalog.countries({ id: 907, name: 'Telegram' })).map((c) => c.name), ['Indonesia']);
});

test('/balances lists who is owed money, for admins only', async () => {
  await setup();
  const admin = h.person(1);
  await user.say('/balances');
  assert.doesNotMatch(user.last().text, /with a balance/);
  for (let id = 100; id < 121; id++) {
    const p = h.person(id);
    await p.say('/start');
    p.fund(1_000_000);
  }
  await h.person(200).say('/start'); // no money
  await admin.say('/balances');
  assert.match(admin.last().text, /<b>22<\/b> with a balance, <b>\$26\.00<\/b>/);
  assert.match(admin.last().text, /\n\n<code>7<\/code> <b>\$5\.00<\/b>/); // largest first
  assert.match(admin.last().text, /Page 1\/2 · \/balances 2/);
  await admin.say('/balances 2');
  assert.equal(admin.last().text.match(/<code>/g).length, 2);
  assert.doesNotMatch(admin.last().text, /<code>200/);
  h.app.db.run('UPDATE users SET balance = 0');
  await admin.say('/balances');
  assert.match(admin.last().text, /Nobody/);
});
