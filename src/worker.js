// Cloudflare entry point: Telegram webhook -> Worker -> one Durable Object that owns the
// SQLite database and wakes itself up with alarms.
import { DurableObject } from 'cloudflare:workers';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { MATCH_WINDOW } from './payments/deposits.js';
import { PROFILE, profile } from './profile.js';
import { durableObjectDriver } from './sqlite-do.js';

const IDLE = 10 * 60_000;
const DEPOSIT_EVERY = 15_000;

/** Derived from the bot token, so there is no extra secret to configure. */
const webhookSecret = (token) => createHash('sha256').update(`otpnow-webhook:${token}`).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class BotObject extends DurableObject {
  #lastDepositScan = 0;

  constructor(ctx, env) {
    super(ctx, env);
    this.config = loadConfig(env);
    this.app = createApp(this.config, durableObjectDriver(ctx.storage));
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY) STRICT');
  }

  /** Returns at once: a purchase may outlast Telegram's webhook timeout, which would resend it. */
  async receive(update) {
    const { db, bot } = this.app;
    if (!db.run('INSERT OR IGNORE INTO updates VALUES (?)', update.update_id)) return;
    db.run('DELETE FROM updates WHERE id < ?', update.update_id - 1000);
    await this.#wakeWithin(30_000); // picks up unfinished work if this instance dies meanwhile
    this.ctx.waitUntil(bot.dispatch(update).then(() => this.#wakeWithin(this.#interval())));
  }

  /** Point Telegram at this deployment, once per token. */
  async install(origin) {
    const { db, tg } = this.app;
    const key = `webhook:${webhookSecret(this.config.telegramToken).slice(0, 16)}`;
    if (!db.getMeta(key)) {
      await tg.call('setWebhook', {
        url: `${origin}/telegram`, secret_token: webhookSecret(this.config.telegramToken), allowed_updates: ['message', 'callback_query'],
      });
      db.setMeta(key, origin);
    }
    if (db.getMeta('profile') !== PROFILE) {
      await profile(tg);
      db.setMeta('profile', PROFILE);
    }
    await this.watchdog();
  }

  async watchdog() { await this.#wakeWithin(this.#interval()); }

  async alarm() {
    try {
      const jobs = [this.app.orders.tick()];
      if (Date.now() - this.#lastDepositScan >= DEPOSIT_EVERY - 1000) {
        this.#lastDepositScan = Date.now();
        jobs.push(this.app.deposits.tick());
      }
      if (Date.now() - Number(this.app.db.getMeta('balance_checked') ?? 0) >= IDLE - 1000) jobs.push(this.app.checkProviderBalance());
      for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.error('Alarm:', r.reason.message);
    } finally {
      await this.#wakeWithin(this.#interval());
    }
  }

  /** Poll quickly only while somebody is waiting for something. */
  #interval() {
    const { db } = this.app;
    if (db.get("SELECT 1 AS x FROM orders WHERE status IN ('buying','active') LIMIT 1")) return 4000;
    if (db.get("SELECT 1 AS x FROM deposits WHERE status = 'pending' LIMIT 1")) return DEPOSIT_EVERY;
    if (db.get("SELECT 1 AS x FROM deposits WHERE status <> 'paid' AND created_at > ? LIMIT 1", Date.now() - MATCH_WINDOW)) return 60_000;
    return IDLE;
  }

  async #wakeWithin(ms) {
    const at = Date.now() + ms;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }
}

const text = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex' } });
const bot = (env) => env.BOT.get(env.BOT.idFromName('main'));

export default {
  async fetch(request, env) {
    let config;
    try { config = loadConfig(env); } catch (error) { console.error(error.message); return text(`${error.message}\n\nSet these in Cloudflare: Worker > Settings > Variables and Secrets.`, 500); }
    const { pathname, origin } = new URL(request.url);
    if (pathname === '/telegram' && request.method === 'POST') {
      const given = request.headers.get('x-telegram-bot-api-secret-token') ?? '';
      if (!same(given, webhookSecret(config.telegramToken))) return text('Forbidden', 403);
      await bot(env).receive(await request.json());
      return text('ok');
    }
    if (pathname === '/' && request.method === 'GET') {
      try { await bot(env).install(origin); } catch (error) { console.error('Install:', error.message); return text('Telegram did not accept the setup. Check TELEGRAM_BOT_TOKEN.', 502); }
      return text('OTP Now is running.');
    }
    return text('Not found', 404);
  },
  async scheduled(_event, env) { await bot(env).watchdog(); },
};
