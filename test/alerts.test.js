import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { harness } from './mock.js';

let h;
afterEach(() => h.close());

test('each admin chooses their alerts; low balances are off until asked for', async () => {
  h = await harness({ ADMIN_IDS: '1,2', LOW_BALANCE_USD: '1000000' });
  const [one, two, user] = [h.person(1), h.person(2), h.person(7)];
  const alerts = (id, words) => h.state.sent.filter((m) => m.chatId === id && m.text.includes(words)).length;
  const check = async () => { await h.app.checkProviderBalance(); await sleep(20); };
  await check();
  assert.equal(alerts(1, 'balance is low'), 0);

  await one.say('/alerts');
  await one.tap('Low provider balance: OFF');
  assert.ok(one.last().keyboard.flat().some((b) => b.text.includes('Low provider balance: ON')));
  await check(); // not held back by the check nobody was told about
  assert.ok(alerts(1, 'balance is low') >= 1);
  assert.equal(alerts(2, 'balance is low'), 0);

  await one.say('/alerts');
  await one.tap('Orders to check: ON');
  h.app.bot.alertAdmins('orders', 'look at this');
  await sleep(20);
  assert.deepEqual([alerts(1, 'look at this'), alerts(2, 'look at this')], [0, 1]);

  await user.say('/start'); await user.press('accept');
  await user.press('alert:orders:0');
  assert.equal(h.app.db.getMeta('notify:orders:7'), null);
  await user.say('/alerts');
  assert.doesNotMatch(user.last().text, /Alerts/);
});
