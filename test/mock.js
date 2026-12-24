// One HTTP server that imitates Telegram, SMSPool, a BSC node and TronGrid.
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { USDT_BEP20 } from '../src/payments/bsc.js';
import { nodeDriver } from '../src/sqlite-node.js';
import { USDT_TRC20 } from '../src/payments/tron.js';

export const WALLET = { bep20: `0x${'ab'.repeat(20)}`, trc20: 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8' };

export async function startMock() {
  const state = {
    chat: new Map(), sent: [], calls: [], nextMessage: 1,
    purchase: null, purchases: new Map(), active: [], check: {}, cancel: null, nextOrder: 1,
    price: { price: '0.20', high_price: '0.40', success_rate: 82 }, stock: 4208,
    head: 1000, logs: [], tron: [], logLimit: Infinity,
  };

  const telegram = (method, p) => {
    if (method === 'sendMessage' || method === 'editMessageText') {
      const id = p.message_id ?? state.nextMessage++;
      const message = { id, text: p.text, keyboard: p.reply_markup?.inline_keyboard ?? [], edited: method === 'editMessageText' };
      state.chat.set(id, message);
      state.sent.push({ chatId: p.chat_id, ...message });
      return { message_id: id };
    }
    if (method === 'deleteMessage') state.chat.delete(p.message_id);
    if (method === 'answerCallbackQuery') state.toast = p.text ?? null;
    if (method === 'getUpdates') return [];
    if (method === 'setWebhook') state.webhook = p;
    return true;
  };

  const smspool = (path, p, headers) => {
    switch (path) {
      case '/service/retrieve_all': return [200, [[907, 'Telegram'], [1012, 'WhatsApp'], [395, 'Google/Gmail'], [329, 'Facebook / Meta Viewpoints'], [457, 'Instagram / Threads'], [924, 'TikTok/Douyin'], [948, 'Twitter / X'], [671, 'OpenAI / ChatGPT'], [1072, 'Microsoft / Outlook'], [39, 'Amazon / Amazon Web Services'], [868, 'Steam'], [250, 'Discord'], [5000, 'PayPal'], [5001, 'Yandex Taxi']].map(([ID, name]) => ({ ID, name }))];
      case '/request/suggested_countries': return [200, [['United States', 'US', 1, '0.54'], ['Indonesia', 'ID', 9, '0.20'], ['South Africa', 'ZA', 153, '0.24'], ['United Kingdom', 'GB', 2, '0.36'], ['Vietnam', 'VN', 11, '1.44'], ['Portugal', 'PT', 8, '0.86'], ['Estonia', 'EE', 10, '0.90'], ['Kazakhstan', 'KZ', 7, '1.42'], ['Netherlands', 'NL', 3, '0.48'], ['Latvia', 'LV', 5, '0.61'], ['Sweden', 'SE', 6, '0.72'], ['Canada', 'CA', 40, '0.44'], ['Mexico', 'MX', 53, '0.52'], ['France', 'FR', 60, '1.10']].map(([name, short_name, country_id, price]) => ({ name, short_name, country_id, price, pool: 7 }))];
      case '/request/price': return [200, state.price];
      case '/sms/stock': return [200, { success: 1, amount: state.stock }];
      case '/request/balance': return [200, { balance: '42.00' }];
      case '/purchase/sms': {
        const key = headers['idempotency-key'];
        const custom = state.purchase?.(p, key);
        if (custom) return custom;
        if (!state.purchases.has(key)) {
          const id = `ORDER${state.nextOrder++}`;
          state.purchases.set(key, { success: 1, number: 6281234567890 + state.nextOrder, order_id: id, cost: p.max_price, expiration: Math.floor(Date.now() / 1000) + 1200 });
          state.active.push({ order_code: id, code: '0', full_code: '', status: 'pending' });
        }
        return [200, state.purchases.get(key)];
      }
      case '/request/active': return [200, state.active];
      case '/sms/check': return [200, state.check[p.orderid] ?? { status: 1 }];
      case '/sms/cancel': {
        if (state.cancel) return state.cancel;
        state.active = state.active.filter((o) => o.order_code !== p.orderid);
        return [200, { success: 1, action: 'refunded' }];
      }
      default: return [404, { success: 0, message: 'no route' }];
    }
  };

  const rpc = ({ method, params }) => {
    state.rpc = (state.rpc ?? 0) + 1;
    if (method === 'eth_getBlockByNumber') return { result: { number: `0x${state.head.toString(16)}` } };
    const [from, to] = [Number(params[0].fromBlock), Number(params[0].toBlock)];
    if (to - from + 1 > state.logLimit) return { error: { message: 'query exceeds max results' } };
    return { result: state.logs.filter((l) => Number(l.blockNumber) >= from && Number(l.blockNumber) <= to) };
  };

  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://mock');
    let status = 200; let body;
    if (url.pathname.startsWith('/bot')) body = { ok: true, result: telegram(url.pathname.split('/')[2], JSON.parse(raw || '{}')) };
    else if (url.pathname === '/bsc') body = rpc(JSON.parse(raw));
    else if (url.pathname.startsWith('/v1/accounts/')) body = { success: true, data: state.tron.filter((x) => x.block_timestamp >= Number(url.searchParams.get('min_timestamp'))), meta: {} };
    else {
      const params = Object.fromEntries(new URLSearchParams(raw));
      state.calls.push([url.pathname, params]);
      [status, body] = smspool(url.pathname, params, req.headers);
    }
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

const units = (micro, decimals) => (BigInt(micro) * 10n ** BigInt(decimals - 6)).toString();
export const bscLog = (amount, { tx = '0xaa', index = 0, block = 1001, to = WALLET.bep20, address = USDT_BEP20 } = {}) => ({
  address, topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', `0x${'11'.repeat(32)}`, `0x${to.slice(2).padStart(64, '0')}`],
  data: `0x${BigInt(units(amount, 18)).toString(16).padStart(64, '0')}`, transactionHash: tx, logIndex: `0x${index.toString(16)}`, blockNumber: `0x${block.toString(16)}`, removed: false,
});
export const tronTransfer = (amount, { tx = 'tt', contract = USDT_TRC20, at = Date.now() } = {}) => ({
  transaction_id: tx, token_info: { address: contract, symbol: 'USDT' }, block_timestamp: at, from: 'TSender', to: WALLET.trc20, type: 'Transfer', value: String(amount),
});

/** The real application wired to the mock, plus helpers that act like a Telegram user. */
export async function harness(env = {}) {
  const mock = await startMock();
  const app = createApp(loadConfig({
    TELEGRAM_BOT_TOKEN: 'test', SMSPOOL_API_KEY: 'test', TELEGRAM_API_URL: mock.url, SMSPOOL_API_URL: mock.url,
    BSC_RPC_URLS: `${mock.url}/bsc`, TRON_API_URL: mock.url, USDT_BEP20_ADDRESS: WALLET.bep20, USDT_TRC20_ADDRESS: WALLET.trc20,
    ADMIN_IDS: '1', ...env,
  }), nodeDriver(':memory:'));
  let update = 1;
  const person = (id, lang = 'en', name = 'Alex') => {
    const from = { id, first_name: name, language_code: lang };
    const chat = { id, type: 'private' };
    const last = () => mock.state.sent.filter((m) => m.chatId === id).at(-1);
    const press = (data, messageId = last()?.id) => app.bot.dispatch({ update_id: update++, callback_query: { id: 'q', from, data, message: { message_id: messageId, chat } } });
    return {
      id, last, press,
      say: (text) => app.bot.dispatch({ update_id: update++, message: { message_id: 100_000 + update, from, chat, text } }),
      /** Press the button on the latest message whose label contains `label`. */
      tap: (label) => {
        const b = last().keyboard.flat().find((x) => x.text.includes(label));
        if (!b) throw new Error(`No button "${label}" in: ${last().keyboard.flat().map((x) => x.text).join(' | ')}`);
        return press(b.callback_data);
      },
      balance: () => app.db.get('SELECT balance FROM users WHERE id = ?', id)?.balance,
      fund: (amount) => app.db.tx(() => app.db.move(id, amount, 'test', String(Math.random()))),
    };
  };
  return { app, state: mock.state, person, close: () => { mock.close(); app.db.close(); } };
}
