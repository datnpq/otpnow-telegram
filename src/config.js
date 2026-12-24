import { createHash } from 'node:crypto';
import { parseUsd } from './money.js';

// SMSPool's terms (6.7) rule out telecom, identity, financial and government services; HeroSMS bans banking.
const BLOCKED = String.raw`bank|paypal|venmo|cash ?app|zelle|\bwise\b|revolut|skrill|neteller|payoneer|stripe|coinbase|binance|kraken|bybit|okx|crypto|wallet|credit|loan|\bdana\b|\bovo\b|\bdoku\b|google ?voice|textnow|textfree|dingtone|rebtel|ring4|twilio|identity|id\.me|\bgov|\btax\b`;

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** Full base58check validation: a mistyped TRON address would lose real money. */
export function isTronAddress(address) {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return false;
  let n = 0n;
  for (const c of address) n = n * 58n + BigInt(B58.indexOf(c));
  const hex = n.toString(16);
  if (hex.length !== 50) return false;
  const bytes = Buffer.from(hex, 'hex');
  const sha = (b) => createHash('sha256').update(b).digest();
  return bytes[0] === 0x41 && sha(sha(bytes.subarray(0, 21))).subarray(0, 4).equals(bytes.subarray(21));
}

export const isEvmAddress = (address) => /^0x[0-9a-fA-F]{40}$/.test(address) && !/^0x0{40}$/.test(address);

export function loadConfig(env = process.env) {
  const errors = [];
  const text = (key, fallback = '') => String(env[key] ?? '').trim() || fallback;
  const list = (key, fallback) => text(key, fallback).split(',').map((s) => s.trim()).filter(Boolean);
  const required = (key) => text(key) || (errors.push(`${key} is required`), '');
  const money = (key, fallback) => {
    const v = parseUsd(text(key, fallback));
    if (v === null || v < 0) errors.push(`${key} must be a non-negative amount`);
    return v;
  };
  const number = (key, fallback, min) => {
    const v = Number(text(key, fallback));
    if (!Number.isFinite(v) || v < min) errors.push(`${key} must be a number >= ${min}`);
    return v;
  };

  const config = {
    telegramToken: required('TELEGRAM_BOT_TOKEN'),
    telegramUrl: text('TELEGRAM_API_URL', 'https://api.telegram.org'),
    smspoolKey: required('SMSPOOL_API_KEY'),
    smspoolUrl: text('SMSPOOL_API_URL', 'https://api.smspool.net'),
    herosmsKey: text('HEROSMS_API_KEY'),
    herosmsUrl: text('HEROSMS_API_URL', 'https://hero-sms.com/stubs/handler_api.php'),
    adminIds: list('ADMIN_IDS', '').map(Number),
    artUrl: text('ART_URL', 'https://raw.githubusercontent.com/datnpq/otpnow-telegram/main/docs/assets/bot').replace(/^none$/i, '').replace(/\/$/, ''),
    support: text('SUPPORT_USERNAME').replace(/^@/, ''),
    wallets: { bep20: text('USDT_BEP20_ADDRESS'), trc20: text('USDT_TRC20_ADDRESS') },
    bscRpcUrls: list('BSC_RPC_URLS', 'https://bsc.api.pocket.network,https://rpc-bsc.48.club,https://bsc-rpc.publicnode.com'),
    tronUrl: text('TRON_API_URL', 'https://api.trongrid.io'),
    tronKey: text('TRON_API_KEY'),
    minDeposit: money('MIN_DEPOSIT_USD', '2'),
    maxDeposit: money('MAX_DEPOSIT_USD', '1000'),
    depositTtlMs: number('DEPOSIT_TTL_MINUTES', '30', 5) * 60_000,
    markupPercent: number('PRICE_MARKUP_PERCENT', '30', 0),
    fixedFee: money('PRICE_FIXED_FEE_USD', '0.02'),
    maxActiveOrders: number('MAX_ACTIVE_ORDERS', '5', 1),
    lowBalance: money('LOW_BALANCE_USD', '5'),
    blockedServices: null,
    // Thailand punishes arranging or advertising the trade of SIM cards (technology crime decree, 2025).
    blockedCountries: list('BLOCKED_COUNTRIES', 'TH').map((c) => c.toUpperCase()),
    paused: /^(1|true|yes|on)$/i.test(text('PAUSED')),
    databasePath: text('DATABASE_PATH', './data/bot.db'),
  };

  if (config.adminIds.some((id) => !Number.isSafeInteger(id))) errors.push('ADMIN_IDS must be numeric Telegram IDs');
  if (config.wallets.bep20 && !isEvmAddress(config.wallets.bep20)) errors.push('USDT_BEP20_ADDRESS is not a valid address');
  if (config.wallets.trc20 && !isTronAddress(config.wallets.trc20)) errors.push('USDT_TRC20_ADDRESS is not a valid address');
  if (config.minDeposit < 1_000_000) errors.push('MIN_DEPOSIT_USD must be at least 1');
  try {
    config.blockedServices = new RegExp(text('BLOCKED_SERVICES', BLOCKED), 'i');
  } catch {
    errors.push('BLOCKED_SERVICES is not a valid regular expression');
  }
  if (errors.length) throw new Error(`Invalid configuration:\n  - ${errors.join('\n  - ')}`);
  return config;
}
