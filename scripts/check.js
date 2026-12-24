// Read-only connectivity check: buys nothing, sends nothing.
import { existsSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/db.js';
import { HeroSms } from '../src/herosms.js';
import { usd } from '../src/money.js';
import { BscScanner } from '../src/payments/bsc.js';
import { nodeDriver } from '../src/sqlite-node.js';
import { TronScanner } from '../src/payments/tron.js';
import { SmsPool } from '../src/smspool.js';
import { Telegram } from '../src/telegram.js';

if (existsSync('.env')) process.loadEnvFile('.env');
let config;
try { config = loadConfig(); } catch (error) { console.error(error.message); process.exit(1); }

const pool = new SmsPool(config.smspoolKey, config.smspoolUrl);
const db = new Database(nodeDriver(':memory:'));
const checks = {
  Telegram: async () => `@${(await new Telegram(config.telegramToken, config.telegramUrl).call('getMe')).username}`,
  'SMSPool key': async () => `balance ${usd(await pool.balance())}`,
  'SMSPool catalogue': async () => `${(await pool.services()).length} services`,
  HeroSMS: async () => {
    if (!config.herosmsKey) return 'disabled';
    const hero = new HeroSms(config.herosmsKey, config.herosmsUrl);
    return `balance ${usd(await hero.balance())}, ${(await hero.services()).length} services, Telegram in ${(await hero.countries('tg')).length} countries`;
  },
  Admins: async () => `${config.adminIds.length || 'NONE: set ADMIN_IDS'}`,
  BEP20: async () => {
    if (!config.wallets.bep20) return 'disabled';
    await new BscScanner({ address: config.wallets.bep20, rpcUrls: config.bscRpcUrls, db }).skip();
    return `finalized block ${db.getMeta('bsc_block')}`;
  },
  TRC20: async () => {
    if (!config.wallets.trc20) return 'disabled';
    await new TronScanner({ address: config.wallets.trc20, url: config.tronUrl, apiKey: config.tronKey, db }).scan(() => {});
    return 'reachable';
  },
};
for (const [name, check] of Object.entries(checks)) {
  try { console.log(`✅ ${name}: ${await check()}`); } catch (error) { console.log(`❌ ${name}: ${error.message}`); process.exitCode = 1; }
}
