// End-to-end test of the Cloudflare build: the real workerd runtime against the mock server.
import assert from 'node:assert/strict';
import { unstable_startWorker as startWorker } from 'wrangler';
import { bscLog, startMock, WALLET } from '../test/mock.js';

const mock = await startMock();
const { state } = mock;
const vars = {
  TELEGRAM_BOT_TOKEN: 'test', SMSPOOL_API_KEY: 'test', TELEGRAM_API_URL: mock.url, SMSPOOL_API_URL: mock.url,
  HEROSMS_API_KEY: 'hero-key', HEROSMS_API_URL: `${mock.url}/hero`,
  BSC_RPC_URLS: `${mock.url}/bsc`, USDT_BEP20_ADDRESS: WALLET.bep20, ADMIN_IDS: '1',
};
const worker = await startWorker({
  config: 'wrangler.jsonc', envFiles: [],
  bindings: Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { type: 'plain_text', value }])),
  dev: { persist: false, server: { port: 0 }, inspector: false, logLevel: 'error' },
});
const until = async (what, check, ms = 25_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (check()) return;
  throw new Error(`Timed out waiting for: ${what}\nLast message: ${state.sent.at(-1)?.text}`);
};
const last = () => state.sent.filter((m) => m.chatId === 7).at(-1);
const seen = (pattern) => until(pattern, () => pattern.test(last()?.text ?? ''));

let id = 1;
const from = { id: 7, first_name: 'Alex', language_code: 'en' };
const post = (body, secret = state.webhook?.secret_token) => worker.fetch('http://bot.test/telegram', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret ?? '' }, body: JSON.stringify(body) });
const say = (text) => post({ update_id: id++, message: { message_id: 1000 + id, from, chat: { id: 7, type: 'private' }, text } });
const tapUpdate = (label) => {
  const button = last().keyboard.flat().find((b) => b.text.includes(label));
  return { update_id: id++, callback_query: { id: 'q', from, data: button.callback_data, message: { message_id: last().id, chat: { id: 7, type: 'private' } } } };
};
const tap = (label) => post(tapUpdate(label));

let failed = false;
try {
  assert.equal((await worker.fetch('http://bot.test/')).status, 200);
  assert.match(state.webhook.url, /\/telegram$/);
  assert.equal((await post({ update_id: 99 }, 'wrong')).status, 403);
  assert.equal((await worker.fetch('http://bot.test/other')).status, 404);

  await say('/start'); await seen(/Before you start/);
  await tap('I agree'); await seen(/Balance: <b>\$0\.00/);

  // Deposit: the alarm finds the payment by itself.
  await tap('Add funds'); await seen(/Choose a network/);
  await tap('BEP20'); await seen(/Choose an amount/);
  await say('25'); await seen(/Pay with USDT/); // the typed amount relies on stored state
  await until('first scan', () => state.rpc > 0);
  const micro = Number(/<code>([\d.]+)<\/code> USDT/.exec(last().text)[1].replace('.', '').padEnd(8, '0'));
  state.head = 1010; state.logs = [bscLog(micro)];
  await seen(/received!/);

  // Purchase: a webhook delivered twice buys once, and the alarm delivers the code.
  await tap('Buy a number'); await seen(/Choose a service/);
  await tap('Telegram'); await seen(/Choose a country/);
  await tap('Indonesia'); await seen(/In stock/);
  const order = tapUpdate('Server 1 · $0.28');
  await Promise.all([post(order), post(order)]);
  await seen(/Waiting for the code/);
  assert.equal(state.purchases.size, 1);
  state.active[0].code = '48213';
  await seen(/<code>48213<\/code>/);

  // Cancel: refunded.
  await say('/buy'); await seen(/Choose a service/);
  await tap('Telegram'); await seen(/Choose a country/);
  await tap('Indonesia'); await seen(/In stock/);
  await tap('Server 2'); await seen(/Waiting for the code/);
  await tap('Cancel'); await seen(/back in your balance/);
  await say('/start'); await seen(/Balance: <b>\$24\.7/);
  console.log('Cloudflare build: all end-to-end checks passed');
} catch (error) {
  failed = true;
  console.error(error);
}
await worker.dispose();
mock.close();
process.exit(failed ? 1 : 0);
