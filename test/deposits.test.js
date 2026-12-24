import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { bscLog, harness, tronTransfer, WALLET } from './mock.js';

let h; let user;
beforeEach(async () => {
  h = await harness();
  user = h.person(7);
  await user.say('/start');
  await user.tap('I agree');
  await h.app.deposits.tick(); // sets both cursors
});
afterEach(() => h.close());

const latest = () => h.app.db.get('SELECT * FROM deposits ORDER BY id DESC LIMIT 1');
async function request(network, label = '$10') {
  await user.say('/topup');
  await user.tap(network);
  await user.tap(label);
  return latest();
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('BEP20 payment is credited once, with the amount that arrived', async () => {
  const d = await request('BEP20');
  assert.ok(d.amount > 10_000_000 && d.amount < 10_010_000);
  assert.ok(user.last().text.includes(WALLET.bep20));
  h.state.head = 1010;
  h.state.logs = [bscLog(d.amount)];
  await h.app.deposits.tick();
  h.app.db.setMeta('bsc_block', 1000); // replay the same blocks
  await h.app.deposits.tick();
  await settle();
  assert.equal(user.balance(), d.amount);
  assert.equal(latest().status, 'paid');
  assert.match(user.last().text, /received/);
});

test('TRC20 payment is credited through the "check now" button', async () => {
  const d = await request('TRC20');
  await user.tap('check now');
  assert.match(h.state.toast, /No payment/);
  h.state.tron = [tronTransfer(d.amount)];
  await user.tap('check now');
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);
});

test('fake tokens, other recipients, wrong amounts and dust are not credited', async () => {
  const d = await request('BEP20');
  h.state.head = 1010;
  h.state.logs = [
    bscLog(d.amount, { tx: '0x1', address: `0x${'cc'.repeat(20)}` }), bscLog(d.amount, { tx: '0x2', to: `0x${'dd'.repeat(20)}` }),
    bscLog(d.amount + 1, { tx: '0x3' }), bscLog(1, { tx: '0x4' }), bscLog(0, { tx: '0x5' }),
  ];
  const t = await request('TRC20');
  h.state.tron = [tronTransfer(t.amount, { contract: 'TFakeToken' })];
  await h.app.deposits.tick();
  await settle();
  assert.equal(user.balance(), 0);
  const alerts = h.state.sent.filter((m) => m.chatId === 1);
  assert.equal(alerts.length, 1, 'only the real USDT with a wrong amount is reported');

  const admin = h.person(1);
  await admin.say('/assign 0x3 7');
  await admin.say('/assign 0x3 7');
  assert.equal(user.balance(), d.amount + 1);
});

test('late and cancelled requests are still credited within a day, not after', async () => {
  const d = await request('BEP20');
  h.app.db.run('UPDATE deposits SET expires_at = 0');
  await h.app.deposits.tick();
  assert.equal(latest().status, 'expired');
  h.state.head = 1010; h.state.logs = [bscLog(d.amount)];
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);

  const old = await request('BEP20');
  await user.tap('Cancel');
  h.app.db.run('UPDATE deposits SET created_at = created_at - 90000000 WHERE id = ?', old.id);
  h.app.deposits.apply({ key: 'late', network: 'bep20', txid: 'late', sender: 'x', amount: old.amount, at: null });
  assert.equal(user.balance(), d.amount);
});

test('amounts are unique per network', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    h.app.db.run('INSERT INTO users (id, created_at) VALUES (?, 0)', 1000 + i);
    seen.add(h.app.deposits.create(1000 + i, 'bep20', 10_000_000).deposit.amount);
  }
  assert.equal(seen.size, 300);
});

test('the BSC scan shrinks its range when a node refuses, and reports gaps', async () => {
  const d = await request('BEP20');
  h.state.head = 1900; h.state.logLimit = 50;
  h.state.logs = [bscLog(d.amount, { block: 1777 })];
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);
  await request('BEP20');
  h.state.logLimit = Infinity; h.state.head = 50_000;
  await h.app.deposits.tick();
  await settle();
  assert.ok(h.state.sent.some((m) => m.chatId === 1 && m.text.includes('not scanned')));
});

test('typed amounts are validated', async () => {
  await user.say('/topup'); await user.tap('BEP20');
  for (const bad of ['abc', '0.5', '99999', '-5']) { await user.say(bad); assert.match(user.last().text, /between/); }
  await user.say('25,5');
  assert.ok(latest().amount > 25_500_000 && latest().amount < 25_510_000);
});

test('a deposit made before the very first scan is found', async () => {
  h.app.db.run("DELETE FROM meta WHERE key IN ('bsc_block', 'tron_ms')");
  const d = await request('BEP20');
  await h.app.deposits.tick();
  h.state.head = 1010; h.state.logs = [bscLog(d.amount)];
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);
});

test('a BEP20 transfer that a lagging node first left out is still found, once', async () => {
  const d = await request('BEP20');
  h.state.head = 1005;
  await h.app.deposits.tick(); // the node answers "no transfers" although block 1001 has one
  h.state.head = 1020; h.state.logs = [bscLog(d.amount, { block: 1001 })];
  await h.app.deposits.tick();
  h.state.head = 1030;
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);
});

test('a broken BSC node is replaced by the next one', async () => {
  const d = await request('BEP20');
  const { rpcUrls } = h.app.deposits.scanners.bep20;
  rpcUrls.unshift(rpcUrls[0].replace('/bsc', '/v1/accounts/x')); // answers, but not with a result
  h.state.head = 1010; h.state.logs = [bscLog(d.amount)];
  await h.app.deposits.tick();
  assert.equal(user.balance(), d.amount);
});

test('the payment card is a QR code picture, uploaded once and removed when it is over', async () => {
  await request('BEP20');
  const first = user.last();
  assert.equal(first.photo.type, 'image/png');
  assert.match(first.text, /fees are paid by you/);
  assert.ok(first.text.length < 1024, 'Telegram caption limit');
  await user.tap('Cancel');
  assert.match(user.last().text, /cancelled/);
  assert.equal(h.state.chat.has(first.id), false);
  await request('BEP20');
  assert.equal(user.last().photo, 'qr-file');
});

test('without the picture the payment details still arrive as text', async () => {
  h.state.photoFails = true;
  await request('TRC20');
  assert.ok(user.last().text.includes(WALLET.trc20));
  assert.equal(user.last().photo, undefined);
});

test('a rounded payment is credited by an admin with one tap, once', async () => {
  const other = h.person(8, 'en', 'Zoe');
  await other.say('/start'); await other.tap('I agree');
  await other.press('d:bep20:50');
  const d = await request('BEP20', '$5');
  assert.ok(d.amount > 5_000_000 && d.amount < 5_010_000, 'never less than what was asked for');
  assert.match(user.last().text, /Do not round it to 5\.00/);
  const card = user.last().id;
  h.state.head = 1010;
  h.state.logs = [bscLog(5_000_000, { tx: `0x${'e'.repeat(64)}` })];
  await h.app.deposits.tick(); await settle();
  assert.equal(user.balance(), 0);
  const admin = h.person(1);
  const alert = admin.last();
  assert.match(alert.text, /Unmatched payment: \$5\.00/);
  const buttons = alert.keyboard.flat().filter((b) => b.callback_data);
  assert.deepEqual(buttons.map((b) => b.text), [`✅ Alex · ${(d.amount / 1e6).toFixed(6)} · 7`.replace(/0+ ·/, (z) => z)]);
  assert.ok(buttons[0].callback_data.length <= 64);

  await user.press(buttons[0].callback_data); // not an admin
  assert.equal(user.balance(), 0);
  await admin.press(buttons[0].callback_data, alert.id);
  assert.equal(user.balance(), 5_000_000);
  assert.match(admin.last().text, /Credited <b>\$5\.00/);
  assert.equal(h.app.db.get('SELECT status FROM deposits WHERE id = ?', d.id).status, 'paid');
  assert.equal(h.state.chat.has(card), false, 'the QR code is gone');
  assert.match(user.last().text, /received/);
  await admin.press(buttons[0].callback_data, alert.id);
  assert.equal(user.balance(), 5_000_000);
  assert.match(h.state.toast, /Already credited/);
  await admin.say('/unmatched');
  assert.match(admin.last().text, /No unmatched/);
});

test('/unmatched shows open payments again', async () => {
  await request('BEP20', '$5');
  h.state.head = 1010;
  h.state.logs = [bscLog(30_000_000)];
  await h.app.deposits.tick(); await settle();
  const admin = h.person(1);
  await admin.say('/unmatched');
  assert.match(admin.last().text, /Nobody has an open request/);
  assert.equal(h.state.sent.filter((m) => m.chatId === 1).length, 2);
});
