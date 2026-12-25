import { t } from './i18n.js';
import { fmt, parseUsd, sellPrice, usd } from './money.js';
import { qrPng } from './qr.js';
import { button, copyButton, esc, timeTag } from './telegram.js';

export const NETWORKS = { bep20: 'BNB Smart Chain (BEP20)', trc20: 'TRON (TRC20)' };
// SMSPool service ids shown on the first screen
const POPULAR = [907, 1012, 395, 329, 457, 924, 948, 671, 1072, 39, 868, 1371];
const ICONS = { 907: '✈️', 1012: '🟢', 395: '🔎', 329: '📘', 457: '📸', 924: '🎵', 948: '𝕏', 671: '🤖', 1072: '🪟', 39: '🛒', 868: '🎮', 1371: '✳️' };
const PAGE = 12;
const meter = (percent) => '▰'.repeat(Math.round(percent / 10)).padEnd(10, '▱');

const flag = (iso) => (/^[A-Z]{2}(_|$)/.test(iso) ? String.fromCodePoint(...[...iso.slice(0, 2)].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '🌐');
const short = (s, n = 28) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const rows = (items, width) => Array.from({ length: Math.ceil(items.length / width) }, (_, i) => items.slice(i * width, (i + 1) * width));
const minutesLeft = (ts) => Math.max(0, Math.ceil((ts - Date.now()) / 60_000));
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Kinds of messages for admins. */
const ALERTS = { balance: 'Low provider balance', provider: 'Provider errors', orders: 'Orders to check', payments: 'Unmatched payments' };

export class Bot {
  #queues = new Map(); // user id -> promise: one user's updates run in order
  #rate = new Map();

  constructor({ tg, db, pools, catalog, config }) { Object.assign(this, { tg, db, pools, catalog, config }); }
  /** Orders and Deposits need the bot's notifiers, so they are attached afterwards. */
  attach({ orders, deposits }) { Object.assign(this, { orders, deposits }); }

  // ---------- updates ----------

  dispatch(update) {
    const from = (update.message ?? update.callback_query)?.from;
    const chat = (update.message ?? update.callback_query?.message)?.chat;
    if (!from || from.is_bot || chat?.type !== 'private') return Promise.resolve();
    const run = (this.#queues.get(from.id) ?? Promise.resolve()).then(() => this.#handle(update, from)).catch((e) => console.error('Update failed:', e.message));
    this.#queues.set(from.id, run);
    return run.finally(() => { if (this.#queues.get(from.id) === run) this.#queues.delete(from.id); });
  }

  async #handle(update, from) {
    const query = update.callback_query;
    const ctx = { user: this.#user(from), messageId: query?.message?.message_id ?? null, toast: null };
    try {
      if (this.#tooFast(from.id)) ctx.toast = t(ctx.user).slow;
      else if (ctx.user.banned) await this.#show(ctx, t(ctx.user).banned);
      else if (query) await this.#callback(ctx, query.data ?? '');
      else if (update.message.text) await this.#text(ctx, update.message);
    } catch (error) {
      console.error('Handler:', error.message);
      if (query) ctx.toast = t(ctx.user).error;
      else await this.tg.send(from.id, t(ctx.user).error).catch(() => {});
    }
    if (query) await this.tg.call('answerCallbackQuery', { callback_query_id: query.id, ...(ctx.toast && { text: ctx.toast.replace(/<[^>]+>/g, '').slice(0, 200), show_alert: ctx.alert ?? false }) }).catch(() => {});
  }

  #user(from) {
    this.db.run(`INSERT INTO users (id, username, name, lang, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET username = excluded.username, name = excluded.name`,
      from.id, from.username ?? null, from.first_name ?? '', from.language_code?.startsWith('vi') ? 'vi' : 'en', Date.now());
    return this.#load(from.id);
  }
  /** What the user's next text message means. Stored, because the process may be restarted any time. */
  #expect(ctx, input) { this.db.run('UPDATE users SET input = ? WHERE id = ?', input && JSON.stringify(input), ctx.user.id); }
  #load(id) { return this.db.get('SELECT * FROM users WHERE id = ?', id); }

  #tooFast(id) {
    const now = Date.now();
    if (this.#rate.size > 10_000) this.#rate.clear();
    const recent = (this.#rate.get(id) ?? []).filter((at) => now - at < 10_000);
    recent.push(now);
    this.#rate.set(id, recent.slice(-30));
    return recent.length > 25;
  }

  async #show(ctx, text, keyboard, cover) {
    const sent = ctx.messageId
      ? await this.tg.edit(ctx.user.id, ctx.messageId, text, keyboard, cover)
      : await this.tg.send(ctx.user.id, text, keyboard, cover);
    ctx.messageId = sent.message_id ?? ctx.messageId;
  }

  async #text(ctx, message) {
    const text = message.text.trim();
    if (text.startsWith('/')) return this.#command(ctx, text, message);
    if (!ctx.user.terms_at) return this.#terms(ctx);
    if (this.#closedFor(ctx.user)) return this.#closed(ctx);
    const input = JSON.parse(ctx.user.input ?? 'null');
    if (input?.kind === 'amount') return this.#deposit(ctx, input.network, parseUsd(text.replace(',', '.').replace('$', '')));
    if (input?.kind === 'country') return this.#countries(ctx, input.serviceId, 0, text);
    return this.#search(ctx, text);
  }

  /** No new purchases or payments. Open orders, refunds and payments already requested carry on. */
  get #paused() { return this.config.paused || this.db.getMeta('paused') === '1'; }
  /** Admins can still try everything while the bot is closed to customers. */
  #closedFor(user) { return this.#paused && !this.config.adminIds.includes(user.id); }
  #closed(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    return this.#show(ctx, m.paused(usd(ctx.user.balance)), [[button(m.orders, 'orders')], [button(m.menu, 'home')]], 'paused');
  }

  async #command(ctx, text, message) {
    const [command, ...args] = text.split(/\s+/);
    const name = command.slice(1).split('@')[0].toLowerCase();
    if (name === 'id') return this.#show(ctx, `<code>${ctx.user.id}</code>`);
    if (this.config.adminIds.includes(ctx.user.id) && await this.#admin(ctx, name, args, message)) return undefined;
    if (!ctx.user.terms_at || name === 'terms') return this.#terms(ctx);
    if (this.#closedFor(ctx.user) && ['buy', 'topup'].includes(name)) return this.#closed(ctx);
    return { buy: () => this.#services(ctx), topup: () => this.#networks(ctx), help: () => this.#help(ctx), orders: () => this.#orders(ctx) }[name]?.() ?? this.#home(ctx);
  }

  async #callback(ctx, data) {
    const [action, a, b] = data.split(':');
    if (action === 'lang') {
      this.db.run('UPDATE users SET lang = ? WHERE id = ?', ctx.user.lang === 'vi' ? 'en' : 'vi', ctx.user.id);
      ctx.user = this.#load(ctx.user.id);
      return ctx.user.terms_at ? this.#home(ctx) : this.#terms(ctx);
    }
    if (action === 'accept') {
      this.db.run('UPDATE users SET terms_at = ? WHERE id = ? AND terms_at IS NULL', Date.now(), ctx.user.id);
      return this.#home(ctx);
    }
    if (action === 'give' && this.config.adminIds.includes(ctx.user.id)) return this.#give(ctx, Number(a), Number(b));
    if (action === 'alert' && Object.hasOwn(ALERTS, a) && this.config.adminIds.includes(ctx.user.id)) {
      this.db.setMeta(`notify:${a}:${ctx.user.id}`, b === '1' ? '1' : '0');
      return this.#alerts(ctx);
    }
    if (!ctx.user.terms_at) return this.#terms(ctx);
    if (this.#closedFor(ctx.user) && ['buy', 's', 'c', 'q', 'topup', 'n', 'd'].includes(action)) return this.#closed(ctx);
    switch (action) {
      case 'buy': return this.#services(ctx);
      case 's': return this.#countries(ctx, Number(a), Number(b) || 0);
      case 'c': return this.#confirm(ctx, Number(a), Number(b));
      case 'q': return this.#purchase(ctx, a);
      case 'orders': return this.#orders(ctx);
      case 'o': return this.#order(ctx, a);
      case 'x': return this.#cancelOrder(ctx, a);
      case 'topup': return this.#networks(ctx);
      case 'n': return this.#amounts(ctx, a);
      case 'd': return this.#deposit(ctx, a, parseUsd(b));
      case 'check': return this.#checkDeposit(ctx, Number(a));
      case 'dx': return this.#cancelDeposit(ctx, Number(a));
      case 'help': return this.#help(ctx);
      case 'noop': return undefined;
      default: return this.#home(ctx);
    }
  }

  // ---------- screens ----------

  #terms(ctx) {
    const m = t(ctx.user);
    return this.#show(ctx, m.terms, [ctx.user.terms_at ? [button(m.menu, 'home')] : [button(m.accept, 'accept', 'success')], [button(m.language, 'lang')]]);
  }

  #home(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    const { n: waiting } = this.db.get("SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status IN ('buying','active')", ctx.user.id);
    return this.#show(ctx, m.home({ name: esc(ctx.user.name), balance: usd(ctx.user.balance), waiting, paused: this.#paused }), [
      [button(m.buy, 'buy', 'primary')],
      [button(m.topup, 'topup'), button(m.orders, 'orders')],
      [button(m.howTo, 'help'), button(m.language, 'lang')],
      ...(this.config.support ? [[this.#support(m)]] : []),
    ], 'home');
  }
  #support(m) { return { text: m.support, url: `https://t.me/${this.config.support}` }; }

  #help(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    return this.#show(ctx, m.help({ minutes: this.config.depositTtlMs / 60_000 }), [
      ...(this.config.support ? [[this.#support(m)]] : []), [button(m.menu, 'home')],
    ], 'help');
  }

  #allowed(service) { return service && !this.config.blockedServices?.test(service.name); }
  async #service(id) {
    const service = (await this.catalog.services()).find((s) => s.id === id);
    return this.#allowed(service) ? service : null;
  }
  #serviceButtons(services, icon) {
    return rows(services.map((s) => button(`${icon ?? ICONS[s.id] ?? '🔹'} ${short(s.name.split(' / ')[0], 22)}`, `s:${s.id}:0`)), 2);
  }

  async #services(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    const all = await this.catalog.services();
    const pick = (ids) => ids.map((id) => all.find((s) => s.id === id)).filter((s) => this.#allowed(s));
    const used = this.db.all('SELECT service_id AS id FROM orders WHERE user_id = ? GROUP BY service_id ORDER BY MAX(created_at) DESC LIMIT 2', ctx.user.id).map((o) => o.id);
    const popular = pick(POPULAR.filter((id) => !used.includes(id)));
    return this.#show(ctx, m.pickService, [...this.#serviceButtons(pick(used), '🕘'), ...this.#serviceButtons(popular), [button(m.menu, 'home')]]);
  }

  async #search(ctx, text) {
    const m = t(ctx.user);
    const q = norm(text).slice(0, 40);
    const rank = (s) => (norm(s.name) === q ? 0 : norm(s.name).startsWith(q) ? 1 : 2);
    const found = (await this.catalog.services()).filter((s) => this.#allowed(s) && norm(s.name).includes(q)).sort((a, b) => rank(a) - rank(b)).slice(0, 16);
    const nav = [button(m.back, 'buy'), button(m.menu, 'home')];
    if (!found.length) return this.#show(ctx, m.noResults(esc(q)), [nav]);
    return this.#show(ctx, m.results(esc(q)), [...this.#serviceButtons(found), nav]);
  }

  #sell(cost) { return sellPrice(cost, this.config.markupPercent, this.config.fixedFee); }

  async #countries(ctx, serviceId, page, filter = '') {
    const m = t(ctx.user);
    const service = await this.#service(serviceId);
    const nav = [button(m.back, 'buy'), button(m.menu, 'home')];
    if (!service) return this.#show(ctx, m.noCountries, [nav]);
    const all = await this.catalog.countries(service);
    if (!all.length) return this.#show(ctx, m.noCountries, [nav]);
    this.#expect(ctx, { kind: 'country', serviceId });
    const q = norm(filter);
    const list = q ? all.filter((c) => norm(c.name).includes(q) || norm(c.iso) === q).slice(0, PAGE) : all;
    // No such country: the user is more likely looking for another service.
    if (!list.length) return this.#search(ctx, filter);
    const pages = Math.ceil(list.length / PAGE);
    const p = Math.min(Math.max(0, page), pages - 1);
    const items = list.slice(p * PAGE, (p + 1) * PAGE).map((c) => button(`${flag(c.iso)} ${usd(this.#sell(c.cost))} · ${short(c.name, 18)}`, `c:${serviceId}:${c.id}`));
    const pager = pages > 1 ? [[button(p > 0 ? '◀️' : '·', p > 0 ? `s:${serviceId}:${p - 1}` : 'noop'), button(`${p + 1}/${pages}`, 'noop'), button(p < pages - 1 ? '▶️' : '·', p < pages - 1 ? `s:${serviceId}:${p + 1}` : 'noop')]] : [];
    return this.#show(ctx, m.pickCountry(esc(service.name)), [...rows(items, 2), ...pager, nav]);
  }

  async #confirm(ctx, serviceId, countryId) {
    const m = t(ctx.user);
    const service = await this.#service(serviceId);
    const country = service && (await this.catalog.countries(service)).find((c) => c.id === countryId);
    const offers = country ? await this.catalog.offers(country) : [];
    const nav = [button(m.back, `s:${serviceId}:0`), button(m.menu, 'home')];
    if (!offers.length) return this.#show(ctx, m.noCountries, [nav]);
    const single = offers.length === 1 ? offers[0] : null;
    const options = offers.flatMap((offer) => [
      { offer, tier: 'cheap', cost: offer.low },
      ...(offer.high > offer.low ? [{ offer, tier: 'best', cost: offer.high }] : []),
    ]).sort((x, y) => x.cost - y.cost);
    const buttons = options.map(({ offer, tier, cost }) => {
      const quote = this.orders.quote(ctx.user.id, service, country, offer, tier, cost);
      const price = usd(quote.price);
      const label = !single ? m.server(offer.server, price, tier === 'best')
        : tier === 'best' ? m.best(price) : options.length > 1 ? m.cheap(price) : m.only(price);
      return [button(label, `q:${quote.id}`, tier === 'best' ? 'primary' : 'success')];
    });
    const missing = this.#sell(options[0].cost) - ctx.user.balance;
    const stock = offers.reduce((sum, o) => (sum === null || o.stock === null ? null : sum + o.stock), 0);
    return this.#show(ctx, m.confirm({
      service: esc(service.name), country: `${flag(country.iso)} ${esc(country.name)}`, success: single?.successRate ?? null, bar: meter(single?.successRate ?? 0),
      stock: stock?.toLocaleString('en-US') ?? null, balance: usd(ctx.user.balance),
      missing: missing > 0 ? usd(missing) : null,
    }), [...buttons, ...(missing > 0 ? [[button(m.topup, 'topup', 'primary')]] : []), nav]);
  }

  async #purchase(ctx, quoteId) {
    const m = t(ctx.user);
    const pending = this.orders.buy(ctx.user.id, quoteId, ctx.messageId);
    // The debit is synchronous, so a double tap already sees a consumed quote here.
    const placed = this.orders.get(quoteId, ctx.user.id);
    if (placed?.status === 'buying') await this.#show(ctx, m.buying).catch(() => {});
    const result = await pending;
    if (result.error) {
      ctx.alert = true;
      if (result.error === 'balance') {
        ctx.toast = m.poor(usd(result.price));
        return this.#networks(ctx);
      }
      ctx.toast = result.error === 'limit' ? m.limit(this.config.maxActiveOrders) : m.expiredQuote;
      return undefined;
    }
    if (result.reason) {
      return this.#show(ctx, m.failed[result.reason], [[button(m.again, `s:${result.order.service_id}:0`)], [button(m.menu, 'home')]]);
    }
    if (result.order.status === 'buying') return this.#show(ctx, m.buyingLong, [[button(m.orders, 'orders')]]);
    const card = this.#orderCard(ctx.user, result.order);
    await this.#show(ctx, card.text, card.keyboard, card.cover);
    this.db.run('UPDATE orders SET message_id = ? WHERE id = ?', ctx.messageId, quoteId);
    return undefined;
  }

  #orderCard(user, o) {
    const m = t(user);
    const text = m.order[o.status]({
      service: esc(o.service), country: esc(o.country), phone: esc(o.phone), code: esc(o.code), sms: esc(o.sms),
      price: usd(o.price), left: this.#left(user, o.expires_at ?? Date.now()),
    });
    const keyboard = [];
    if (o.status === 'completed') keyboard.push([copyButton(m.copyCode(o.code), o.code), copyButton(m.copyPhone, o.phone)]);
    if (o.status === 'active') keyboard.push([copyButton(m.copyPhone, o.phone)], [button(m.refresh, `o:${o.id}`), button(m.cancel, `x:${o.id}`, 'danger')]);
    else if (o.status !== 'buying') keyboard.push([button(m.again, `c:${o.service_id}:${o.country_id}`, 'primary')]);
    keyboard.push([button(m.orders, 'orders'), button(m.menu, 'home')]);
    return { text, keyboard, cover: { completed: 'code', refunded: 'refund' }[o.status] };
  }

  #left(user, at) { return timeTag(at, 'r', t(user).inMinutes(minutesLeft(at))); }

  #orders(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    const list = this.orders.recent(ctx.user.id);
    if (!list.length) return this.#show(ctx, m.noOrders, [[button(m.buy, 'buy', 'primary')], [button(m.menu, 'home')]]);
    const icon = { buying: '⏳', active: '📲', completed: '✅', refunded: '↩️' };
    return this.#show(ctx, m.ordersTitle, [
      ...list.map((o) => [button(`${icon[o.status]} ${short(o.service.split(' / ')[0], 18)} · ${o.phone ?? short(o.country, 14)} · ${usd(o.price)}`, `o:${o.id}`)]),
      [button(m.menu, 'home')],
    ]);
  }

  #order(ctx, id) {
    const order = this.orders.get(id, ctx.user.id);
    if (!order) return this.#orders(ctx);
    const card = this.#orderCard(ctx.user, order);
    return this.#show(ctx, card.text, card.keyboard, card.cover);
  }

  async #cancelOrder(ctx, id) {
    const m = t(ctx.user);
    const order = this.orders.get(id, ctx.user.id);
    if (!order) return this.#orders(ctx);
    const result = await this.orders.cancel(order);
    if (result === 'early') { ctx.toast = m.tooEarly; ctx.alert = true; return undefined; }
    if (result === 'closed') ctx.toast = m.closed;
    return this.#order(ctx, id);
  }

  #networks(ctx) {
    const m = t(ctx.user);
    this.#expect(ctx, null);
    const networks = this.deposits.networks;
    if (!networks.length) return this.#show(ctx, m.noNetworks, [[button(m.menu, 'home')]]);
    const log = this.db.all('SELECT * FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 5', ctx.user.id).map((l) => {
      const day = new Date(l.created_at).toISOString().slice(5, 10);
      return `${timeTag(l.created_at, 'd', day)} · ${m.ledger[l.kind] ?? l.kind} · <b>${l.delta > 0 ? '+' : ''}${usd(l.delta)}</b>`;
    }).join('\n');
    return this.#show(ctx, m.pickNetwork(usd(ctx.user.balance), log), [
      ...networks.map((n) => [button(`${n === 'bep20' ? '🟡' : '🔴'} USDT · ${NETWORKS[n]}`, `n:${n}`)]), [button(m.menu, 'home')],
    ], 'wallet');
  }

  #amounts(ctx, network) {
    const m = t(ctx.user);
    if (!this.deposits.networks.includes(network)) return this.#networks(ctx);
    this.#expect(ctx, { kind: 'amount', network });
    const presets = [5, 10, 20, 50, 100, 200].filter((v) => v * 1e6 >= this.config.minDeposit && v * 1e6 <= this.config.maxDeposit);
    return this.#show(ctx, m.pickAmount(NETWORKS[network], usd(this.config.minDeposit), usd(this.config.maxDeposit)),
      [...rows(presets.map((v) => button(`$${v}`, `d:${network}:${v}`)), 3), [button(m.back, 'topup')]]);
  }

  async #deposit(ctx, network, amount) {
    const m = t(ctx.user);
    if (!this.deposits.networks.includes(network)) return this.#networks(ctx);
    if (amount === null || amount < this.config.minDeposit || amount > this.config.maxDeposit) {
      return this.#show(ctx, m.badAmount(usd(this.config.minDeposit), usd(this.config.maxDeposit)), [[button(m.back, 'topup')]]);
    }
    this.#expect(ctx, null);
    const { deposit, error } = this.deposits.create(ctx.user.id, network, amount);
    if (error) return this.#show(ctx, m.tooManyDeposits, [[button(m.menu, 'home')]]);
    const address = this.config.wallets[network];
    const text = m.deposit({ network: NETWORKS[network], amount: fmt(deposit.amount), round: fmt(Math.floor(deposit.amount / 10_000) * 10_000), address, left: this.#left(ctx.user, deposit.expires_at) });
    const keyboard = [
      [copyButton(m.copyAmount, fmt(deposit.amount)), copyButton(m.copyAddress, address)],
      [button(m.paid, `check:${deposit.id}`, 'success')], [button(m.cancelDeposit, `dx:${deposit.id}`, 'danger')],
    ];
    try {
      const sent = await this.#sendQr(ctx.user.id, address, text, keyboard);
      if (ctx.messageId) await this.tg.delete(ctx.user.id, ctx.messageId);
      ctx.messageId = sent.message_id;
    } catch (error) {
      console.error('QR code:', error.message);
      await this.#show(ctx, text, keyboard); // the address as text is enough to pay
    }
    this.db.run('UPDATE deposits SET message_id = ? WHERE id = ?', ctx.messageId, deposit.id);
    return undefined;
  }

  /**
   * The code holds the bare address, which every wallet and exchange can scan. Payment links with
   * an amount (EIP-681) are ignored or misread by many of them.
   */
  async #sendQr(userId, address, text, keyboard) {
    const key = `qr2:${address}`;
    const known = this.db.getMeta(key); // Telegram keeps the picture, so it is uploaded only once
    if (known) {
      try { return await this.tg.photo(userId, known, text, keyboard); } catch (error) { if (error.code !== 400) throw error; }
    }
    const sent = await this.tg.photo(userId, qrPng(address), text, keyboard);
    if (sent.photo?.length) this.db.setMeta(key, sent.photo.at(-1).file_id);
    return sent;
  }

  async #checkDeposit(ctx, id) {
    const m = t(ctx.user);
    const deposit = this.deposits.get(id, ctx.user.id);
    if (!deposit) return this.#home(ctx);
    if (deposit.status !== 'paid') await this.deposits.scan(deposit.network);
    // A match has already rewritten this message through notifyDeposit().
    if (this.deposits.get(id, ctx.user.id).status !== 'paid') { ctx.toast = m.notYet; ctx.alert = true; }
    return undefined;
  }

  #cancelDeposit(ctx, id) {
    const m = t(ctx.user);
    return this.deposits.cancel(id, ctx.user.id) ? this.#show(ctx, m.depositCancelled, [[button(m.topup, 'topup')], [button(m.menu, 'home')]]) : this.#home(ctx);
  }

  // ---------- notifications from the background loops ----------

  async notifyOrder(event, order, reason) {
    const user = this.#load(order.user_id);
    const m = t(user);
    const card = reason ? { text: m.failed[reason], keyboard: [[button(m.menu, 'home')]] } : this.#orderCard(user, order);
    try {
      if (order.message_id) await this.tg.edit(user.id, order.message_id, card.text, card.keyboard, card.cover);
      else await this.tg.send(user.id, card.text, card.keyboard, card.cover);
      // Edits are silent, so a code also gets its own message.
      if (event === 'code') await this.tg.send(user.id, m.codeArrived(esc(order.service), esc(order.code)), [[copyButton(m.copyCode(order.code), order.code)]]);
    } catch (error) { console.error('Notify:', error.message); }
  }

  async notifyDeposit(event, deposit) {
    const user = this.#load(deposit.user_id);
    const m = t(user);
    const done = [[button(m.buy, 'buy', 'primary')], [button(m.menu, 'home')]];
    try {
      if (event === 'expired') {
        if (deposit.message_id) await this.tg.edit(user.id, deposit.message_id, m.depositExpired(fmt(deposit.amount)), [[button(m.topup, 'topup')], [button(m.menu, 'home')]]);
        return;
      }
      if (deposit.message_id) await this.tg.delete(user.id, deposit.message_id);
      await this.tg.send(user.id, m.depositPaid(usd(deposit.amount), usd(user.balance)), done, 'paid');
    } catch (error) { console.error('Notify:', error.message); }
  }

  /** Each admin chooses their own alerts; low balances are off until asked for. */
  #wants(adminId, kind) { return (this.db.getMeta(`notify:${kind}:${adminId}`) ?? (kind === 'balance' ? '0' : '1')) === '1'; }

  /** With a key, the same alert is sent at most once an hour. */
  alertAdmins(kind, text, key) {
    console.warn(text);
    const admins = this.config.adminIds.filter((id) => this.#wants(id, kind));
    if (!admins.length) return;
    if (key) {
      if (Date.now() - Number(this.db.getMeta(`alert:${key}`) ?? 0) < 3_600_000) return;
      this.db.setMeta(`alert:${key}`, Date.now());
    }
    for (const id of admins) this.tg.send(id, esc(text)).catch((e) => console.error('Alert:', e.message));
  }

  // ---------- admin ----------

  #unmatchedCard(transfer) {
    const { id, network, amount, sender, txid } = transfer;
    const found = this.deposits.candidates(transfer);
    const scan = network === 'bep20' ? 'https://bscscan.com/tx/' : 'https://tronscan.org/#/transaction/';
    return {
      text: `💸 <b>Unmatched payment: ${usd(amount)}</b>\n${NETWORKS[network]}\n\nFrom <code>${esc(sender)}</code>\nTx <code>${esc(txid)}</code>\n\n${found.length
        ? 'These people have an open request close to this amount. <b>Check who really paid</b>, then tap to credit:'
        : 'Nobody has an open request close to this amount.'}\n\n<blockquote>Someone else? /assign ${esc(txid)} USER_ID</blockquote>`,
      keyboard: [
        ...found.map((d) => [button(`✅ ${short(d.username ? `@${d.username}` : d.name || '?', 20)} · ${fmt(d.amount)} · ${d.user_id}`, `give:${id}:${d.user_id}`, 'success')]),
        [{ text: '🔎 View transaction', url: scan + txid }],
      ],
    };
  }

  notifyUnmatched(transfer) {
    console.warn(`Unmatched ${transfer.network} transfer ${transfer.txid}: ${usd(transfer.amount)}`);
    const { text, keyboard } = this.#unmatchedCard(transfer);
    for (const id of this.config.adminIds.filter((admin) => this.#wants(admin, 'payments'))) this.tg.send(id, text, keyboard).catch((e) => console.error('Alert:', e.message));
  }

  #alerts(ctx) {
    return this.#show(ctx, '🔔 <b>Alerts</b>\n\nTap to turn on or off. This only changes the messages <b>you</b> get.\n\n<blockquote>/stats shows provider balances and /unmatched shows open payments, even when their alerts are off.</blockquote>',
      Object.entries(ALERTS).map(([kind, label]) => {
        const on = this.#wants(ctx.user.id, kind);
        return [button(`${on ? '🔔' : '🔕'} ${label}: ${on ? 'ON' : 'OFF'}`, `alert:${kind}:${on ? 0 : 1}`, on ? 'success' : undefined)];
      }));
  }

  async #give(ctx, transferId, userId) {
    const result = await this.#assign(transferId, userId);
    if (!result) { ctx.toast = 'Already credited.'; ctx.alert = true; return undefined; }
    return this.#show(ctx, `✅ Credited <b>${usd(result.amount)}</b> to <code>${userId}</code> ${esc(result.user.name)}.\n\nWrong person? /credit ${userId} -${fmt(result.amount)}`);
  }

  async #assign(ref, userId) {
    const result = this.deposits.assign(ref, userId);
    if (!result) return null;
    const user = this.#load(userId);
    await this.notifyDeposit('paid', { user_id: userId, amount: result.amount, message_id: result.deposit?.message_id });
    return { ...result, user };
  }

  async #admin(ctx, name, args, message) {
    const reply = (text) => this.#show(ctx, text).then(() => true);
    const target = Number(args[0]);
    switch (name) {
      case 'admin':
        return reply('🛠 <b>Admin</b>\n/stats\n/balances [PAGE] (who still has money here)\n/user ID\n/credit ID AMOUNT (negative to debit)\n/unmatched (payments without an owner)\n/assign TXID USER_ID\n/ban ID · /unban ID\n/alerts (choose your notifications)\n/pause · /resume');
      case 'stats': {
        const users = this.db.get('SELECT COUNT(*) AS n, COALESCE(SUM(balance), 0) AS owed FROM users');
        const sold = this.db.get("SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS revenue, COALESCE(SUM(cost), 0) AS cost FROM orders WHERE status = 'completed'");
        const open = this.db.get("SELECT COUNT(*) AS n FROM orders WHERE status IN ('buying','active')");
        const paid = this.db.get("SELECT COALESCE(SUM(delta), 0) AS total FROM ledger WHERE kind = 'deposit'");
        const balances = await Promise.all(Object.values(this.pools).map(async (p) => `🏦 ${p.name} balance: <b>${await p.balance().then(usd, () => 'unreachable')}</b>`));
        return reply(`📊 <b>Stats</b>${this.#paused ? ' · ⏸ PAUSED' : ''}\n\n👥 Users: <b>${users.n}</b>\n💰 Owed to users: <b>${usd(users.owed)}</b>\n💳 Deposits: <b>${usd(paid.total)}</b>\n✅ Completed: <b>${sold.n}</b> · ⏳ Open: <b>${open.n}</b>\n📈 Revenue ${usd(sold.revenue)} − cost ${usd(sold.cost)} = <b>${usd(sold.revenue - sold.cost)}</b>\n\n${balances.join('\n')}`);
      }
      case 'balances': {
        const { n, owed } = this.db.get('SELECT COUNT(*) AS n, COALESCE(SUM(balance), 0) AS owed FROM users WHERE balance > 0');
        if (!n) return reply('Nobody has a balance.');
        const size = 20;
        const pages = Math.ceil(n / size);
        const page = Math.min(Math.max(Math.trunc(target) || 1, 1), pages);
        const rows = this.db.all('SELECT * FROM users WHERE balance > 0 ORDER BY balance DESC, id LIMIT ? OFFSET ?', size, (page - 1) * size);
        return reply(`💰 <b>${n}</b> with a balance, <b>${usd(owed)}</b> in total\n\n${rows.map((u) => `<code>${u.id}</code> <b>${usd(u.balance)}</b> ${esc(u.name)}${u.username ? ` @${esc(u.username)}` : ''}${u.banned ? ' ⛔️' : ''}`).join('\n')}${
          pages > 1 ? `\n\nPage ${page}/${pages}${page < pages ? ` · /balances ${page + 1}` : ''}` : ''}`);
      }
      case 'user': {
        const u = this.#load(target || 0);
        if (!u) return reply('User not found.');
        const log = this.db.all('SELECT * FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT 8', u.id);
        return reply(`👤 <code>${u.id}</code> ${esc(u.name)} ${u.username ? `@${esc(u.username)}` : ''}${u.banned ? ' ⛔️' : ''}\n💰 ${usd(u.balance)}\n\n${log.map((l) => `${new Date(l.created_at).toISOString().slice(0, 16)} ${l.kind} ${usd(l.delta)}`).join('\n')}`);
      }
      case 'credit': {
        const amount = parseUsd(args[1] ?? '');
        const user = this.#load(target || 0);
        if (!user || !amount) return reply('Usage: /credit ID AMOUNT');
        if (user.balance + amount < 0) return reply(`Balance is only ${usd(user.balance)}.`);
        const balance = this.db.tx(() => this.db.move(user.id, amount, 'admin', `${ctx.user.id}:${message.message_id}`));
        await this.tg.send(user.id, t(user).creditNotice(usd(amount), usd(balance))).catch(() => {});
        return reply(`Done. New balance: ${usd(balance)}`);
      }
      case 'assign': {
        const result = await this.#assign(String(args[0] ?? ''), Number(args[1]) || 0);
        return reply(result ? `Credited ${usd(result.amount)}.` : 'No unassigned transfer with that txid, or unknown user.');
      }
      case 'alerts': return this.#alerts(ctx).then(() => true);
      case 'unmatched': {
        const list = this.deposits.waiting();
        if (!list.length) return reply('No unmatched payments.');
        for (const transfer of list) {
          const { text, keyboard } = this.#unmatchedCard(transfer);
          await this.tg.send(ctx.user.id, text, keyboard);
        }
        return true;
      }
      case 'pause': case 'resume':
        this.db.setMeta('paused', name === 'pause' ? 1 : 0);
        return reply(this.#paused
          ? `⏸ Paused: no new purchases or payments.${name === 'resume' ? ' PAUSED is set in the configuration, remove it there.' : ' /resume to reopen.'}`
          : '▶️ Open again.');
      case 'ban': case 'unban':
        if (this.config.adminIds.includes(target)) return reply('Admins cannot be banned.');
        return reply(this.db.run('UPDATE users SET banned = ? WHERE id = ?', name === 'ban' ? 1 : 0, target || 0) ? 'Done.' : 'User not found.');
      default: return false;
    }
  }
}
