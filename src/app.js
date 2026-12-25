import { setTimeout as sleep } from 'node:timers/promises';
import { Bot } from './bot.js';
import { Catalog } from './catalog.js';
import { Database } from './db.js';
import { HeroSms } from './herosms.js';
import { usd } from './money.js';
import { Orders } from './orders.js';
import { BscScanner } from './payments/bsc.js';
import { Deposits } from './payments/deposits.js';
import { TronScanner } from './payments/tron.js';
import { SmsPool } from './smspool.js';
import { Telegram } from './telegram.js';

export function createApp(config, driver) {
  const db = new Database(driver);
  const tg = new Telegram(config.telegramToken, config.telegramUrl, config.artUrl);
  const pools = {
    smspool: new SmsPool(config.smspoolKey, config.smspoolUrl),
    ...(config.herosmsKey && { herosms: new HeroSms(config.herosmsKey, config.herosmsUrl) }),
  };
  const bot = new Bot({ tg, db, pools, catalog: new Catalog(pools, config.blockedCountries), config });
  const alertAdmins = (...args) => bot.alertAdmins(...args);
  const scanners = {
    ...(config.wallets.bep20 && { bep20: new BscScanner({ address: config.wallets.bep20, rpcUrls: config.bscRpcUrls, db }) }),
    ...(config.wallets.trc20 && { trc20: new TronScanner({ address: config.wallets.trc20, url: config.tronUrl, apiKey: config.tronKey, db }) }),
  };
  const orders = new Orders({ db, pools, config, alertAdmins, notify: (...args) => bot.notifyOrder(...args) });
  const deposits = new Deposits({ db, config, scanners, alertAdmins, notify: (...args) => bot.notifyDeposit(...args), unmatched: (transfer) => bot.notifyUnmatched(transfer) });
  bot.attach({ orders, deposits });

  async function checkProviderBalance() {
    db.setMeta('balance_checked', Date.now());
    await Promise.all(Object.entries(pools).map(async ([id, pool]) => {
      try {
        const balance = await pool.balance();
        if (balance < config.lowBalance) alertAdmins('balance', `🏦 ${pool.name} balance is low: ${usd(balance)}. Top it up or purchases will fail.`, `low-balance:${id}`);
      } catch (error) {
        if (error.definite) alertAdmins('provider', `⚠️ ${pool.name} rejects our requests: ${error.message}`, `rejected:${id}`);
        else console.error(`${pool.name} balance:`, error.message);
      }
    }));
  }
  return { db, tg, pools, bot, orders, deposits, checkProviderBalance };
}

/** Run every loop until the signal aborts. A failing round is logged and retried, never fatal. */
export async function run(app, signal, { orderMs = 4000, depositMs = 15_000 } = {}) {
  const pause = (ms) => sleep(ms, undefined, { signal }).catch(() => {});
  const loop = async (name, ms, fn) => {
    while (!signal.aborted) {
      try { await fn(); } catch (error) { console.error(`${name}:`, error.message); }
      await pause(ms);
    }
  };
  const pending = new Set();
  const updates = async () => {
    let offset = 0;
    while (!signal.aborted) {
      try {
        const batch = await app.tg.call('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, { timeoutMs: 40_000 });
        if (signal.aborted) break; // unconfirmed updates are delivered again after a restart
        for (const update of batch) {
          offset = update.update_id + 1;
          const job = app.bot.dispatch(update).finally(() => pending.delete(job));
          pending.add(job);
        }
      } catch (error) {
        console.error('getUpdates:', error.message);
        await pause(3000);
      }
    }
  };
  const background = [
    loop('Orders', orderMs, () => app.orders.tick()),
    loop('Deposits', depositMs, () => app.deposits.tick()),
    loop('Balance', 600_000, () => app.checkProviderBalance()),
  ];
  // Long polling may still hold for up to 25 s; do not make shutdown wait for it.
  await Promise.race([updates(), new Promise((r) => signal.addEventListener('abort', r, { once: true }))]);
  await Promise.allSettled([...background, ...pending]);
}
