import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { existsSync } from 'node:fs';
import { harness } from './mock.js';

let h; let user;
async function setup(env, lang) {
  h = await harness(env);
  user = h.person(7, lang);
  await user.say('/start');
  await user.press('accept');
}
afterEach(() => h.close());
const find = (label) => user.last().keyboard.flat().find((b) => b.text.includes(label));

test('covers exist as files, appear on main screens and disappear on lists', async () => {
  await setup();
  const id = user.last().id;
  for (const [data, name] of [['home', 'home'], ['help', 'help'], ['topup', 'wallet'], ['buy', null]]) {
    await user.press(data);
    assert.equal(user.last().id, id, 'the same message is edited');
    if (!name) { assert.equal(user.last().cover, undefined); continue; }
    assert.ok(user.last().cover.endsWith(`/${name}.jpg`), data);
  }
  for (const name of ['home', 'help', 'wallet', 'code', 'refund', 'paid', 'paused']) {
    assert.ok(existsSync(new URL(`../docs/assets/bot/${name}.jpg`, import.meta.url)), name);
  }
});

test('ART_URL=none gives plain text', async () => {
  await setup({ ART_URL: 'none' });
  assert.equal(user.last().cover, undefined);
});

test('buttons carry their meaning as a colour', async () => {
  await setup();
  user.fund(5_000_000);
  await user.press('home');
  assert.equal(find('Buy a number').style, 'primary');
  await user.press('c:907:9');
  assert.equal(find('Cheapest').style, 'success');
  await user.tap('Cheapest');
  assert.equal(find('Cancel').style, 'danger');
});

test('wallet shows the latest activity; a low balance is explained; used services come first', async () => {
  await setup();
  await user.press('c:907:9');
  assert.match(user.last().text, /You need <b>\$0\.28<\/b> more/);
  assert.ok(find('Add funds'));
  user.fund(5_000_000);
  await user.press('c:868:9');
  assert.doesNotMatch(user.last().text, /You need/);
  await user.tap('Cheapest');
  await user.say('/topup');
  assert.match(user.last().text, /📱 Number · <b>-\$0\.28<\/b>/);
  await user.press('home');
  assert.match(user.last().text, /Waiting for a code: <b>1/);
  await user.press('buy');
  assert.equal(user.last().keyboard[0][0].text, '🕘 Steam');
  assert.equal(user.last().keyboard.flat().filter((b) => b.text.includes('Steam')).length, 1);
});

for (const lang of ['en', 'vi']) test(`every screen is valid Telegram HTML within the limits (${lang})`, async () => {
  await setup({}, lang);
  user.fund(5_000_000);
  for (const data of ['home', 'help', 'buy', 's:907:0', 'c:907:9', 'orders', 'topup', 'n:trc20', 'd:trc20:10', 'd:bep20:10']) await user.press(data);
  await user.say('/terms');
  for (const { text, photo } of h.state.sent) {
    assert.ok(text.replace(/<[^>]+>/g, '').length <= (photo ? 1024 : 4096));
    const open = [];
    for (const [, close, tag] of text.matchAll(/<(\/?)([a-z-]+)[^>]*>/g)) {
      assert.ok(['b', 'i', 'code', 'blockquote', 'tg-time'].includes(tag), tag);
      if (close) assert.equal(open.pop(), tag); else open.push(tag);
    }
    assert.equal(open.length, 0);
    assert.doesNotMatch(text, /undefined|NaN|\[object/);
  }
});
