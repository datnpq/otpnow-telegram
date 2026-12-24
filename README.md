<div align="center">

<img src="docs/assets/banner.gif" alt="OTP Now: a Telegram bot for temporary SMS numbers, topped up with USDT" width="100%">

<br><br>

[![CI](https://github.com/datnpq/otpnow-telegram/actions/workflows/ci.yml/badge.svg)](https://github.com/datnpq/otpnow-telegram/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-7c5cff.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.13-3ddc97.svg)](package.json)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-2aabee.svg)](package.json)
[![Stars](https://img.shields.io/github/stars/datnpq/otpnow-telegram?style=flat&color=f5c451)](https://github.com/datnpq/otpnow-telegram/stargazers)

**A small, readable Telegram bot that sells temporary SMS numbers and takes USDT.**<br>
Built to show how to handle real money and unreliable APIs without losing either.

**English** · [Tiếng Việt](README.vi.md)

[Demo](#-demo) · [Quick start](#-quick-start) · [How it works](#-how-it-works) · [Configuration](#%EF%B8%8F-configuration) · [Admin](#-admin) · [FAQ](#-faq)

</div>

> [!IMPORTANT]
> **For education and research.** Do not use this project for fraud, spam, fake or bulk accounts, or to verify financial, identity, telecom or government services. Whoever runs it is responsible for the law and for the providers' terms. Read the [disclaimer](DISCLAIMER.md). Not affiliated with SMSPool or Telegram.

## 🎬 Demo

<table>
<tr>
<td align="center" width="50%"><b>📱 Buy a number, get the code</b><br><br><img src="docs/assets/demo-buy.gif" alt="Choosing Telegram and Indonesia, buying a number and receiving the code" width="330"></td>
<td align="center" width="50%"><b>💳 Top up with USDT</b><br><br><img src="docs/assets/demo-topup.gif" alt="Requesting a 10 USDT deposit on BEP20 and having it credited" width="330"></td>
</tr>
<tr>
<td align="center"><b>↩️ Changed your mind? Refunded</b><br><br><img src="docs/assets/demo-refund.gif" alt="Cancelling an order and getting the balance back" width="330"></td>
<td align="center"><b>🔎 Just type to search (Vietnamese UI)</b><br><br><img src="docs/assets/demo-vi.gif" alt="Searching for a service and a country in the Vietnamese interface" width="330"></td>
</tr>
</table>

<sub>Recorded from the real bot code running against the test mock (<code>scripts/media.js</code>), then drawn in a Telegram-like style. All numbers, codes and wallets are made up.</sub>

<details>
<summary><b>📸 More screenshots</b></summary>
<br>
<p align="center">
<img src="docs/assets/screen-home.png" alt="Home screen" width="32%">
<img src="docs/assets/screen-countries.png" alt="Country list sorted by price" width="32%">
<img src="docs/assets/screen-confirm.png" alt="Price, stock and success rate" width="32%">
</p>
<p align="center">
<img src="docs/assets/screen-code.png" alt="Received code" width="32%">
<img src="docs/assets/screen-payment.png" alt="USDT payment request" width="32%">
</p>
</details>

## ✨ Features

| | |
|---|---|
| 🌍 **Whole SMSPool catalogue** | 1,400+ services, searchable, with countries sorted by price |
| 📈 **Informed choice** | Live price, stock and success rate; pick *cheapest* or *best success* |
| ⚡️ **Automatic delivery** | The code appears in the chat with a one-tap copy button |
| ↩️ **Automatic refunds** | No code, cancelled or out of stock: the balance comes back by itself |
| 💳 **USDT on BEP20 and TRC20** | Straight to your own wallet, with no payment processor |
| 🔐 **No private keys** | The server only ever knows your public addresses |
| 🛡 **Abuse controls** | Terms gate, blocked services, order limits, rate limit, bans |
| 🌐 **Two languages** | English and Vietnamese, detected automatically |
| ☁️ **Runs on Cloudflare** | One Worker and one Durable Object with built-in SQLite; no server to look after |
| 📦 **Zero runtime dependencies** | On Node it uses the built-in `fetch` and `sqlite`; no `npm install` |

## 🚀 Quick start

You need [Node.js](https://nodejs.org) 22.13+ (or Docker), a token from [@BotFather](https://t.me/BotFather) and an [SMSPool API key](https://www.smspool.net/my/settings) with some balance.

```bash
git clone https://github.com/datnpq/otpnow-telegram.git
cd otpnow-telegram
cp .env.example .env
```

Fill in `.env`, then check the connections (this buys nothing) and start:

```bash
npm run check
```

```bash
npm start
```

### ☁️ On Cloudflare, 24/7

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/datnpq/otpnow-telegram)

Or from a clone:

```bash
npm install
```

```bash
npx wrangler deploy
```

Add `TELEGRAM_BOT_TOKEN`, `SMSPOOL_API_KEY` and your wallet addresses under **Worker → Settings → Variables and Secrets**, then **open the Worker's URL once**: that connects Telegram to it. Dashboard settings survive later deployments.

The database is the SQLite storage of a Durable Object, which Cloudflare can restore to any point in the last 30 days. The bot sleeps when nobody is waiting and is designed to fit the free plan at small scale. Set `TRON_API_KEY` here: Workers share IP addresses, so anonymous TronGrid access is likely to be throttled.

### First steps

Send `/id` to your bot, put the number in `ADMIN_IDS` and restart. That's it.

<details>
<summary><b>🐳 With Docker</b></summary>

```bash
docker compose up -d --build
```

Balances live in the `data` volume, so back it up. The bot uses long polling: it needs no domain, open port or HTTPS certificate. Run **one** instance per token: either Cloudflare or your own server, not both.
</details>

## 🧠 How it works

```mermaid
flowchart LR
    U([👤 User]) <--> TG[Telegram]
    TG <-->|long polling| B[🤖 Bot]
    B <--> O[Orders]
    B <--> D[Deposits]
    O <-->|idempotent purchase| S[(SMSPool API)]
    D -->|finalized logs| BSC[(BNB Smart Chain)]
    D -->|confirmed transfers| TR[(TRON)]
    O & D --> L[(SQLite ledger)]
```

### Buying: a timeout is not a failure

If a purchase request times out, you may or may not own a number. Refunding loses money; retrying blindly buys twice. The bot treats the result as *unknown* and repeats the request with the same `Idempotency-Key`, which SMSPool answers with the original result.

```mermaid
stateDiagram-v2
    [*] --> buying: debit balance
    buying --> active: number received
    buying --> buying: unknown result, same key
    buying --> refunded: definite failure
    active --> completed: code received
    active --> refunded: cancelled or expired
    completed --> [*]
    refunded --> [*]
```

### Paying: the amount is the identity

Every request gets a unique amount, such as `9.997359` instead of `10`. When exactly that amount reaches your wallet, the bot knows whose it is.

```mermaid
sequenceDiagram
    actor U as User
    participant B as Bot
    participant C as Blockchain
    U->>B: Add 10 USDT (BEP20)
    B->>B: Reserve a unique amount: 9.997359
    B-->>U: Send exactly 9.997359 to the wallet
    U->>C: Transfer USDT
    loop every 15 seconds
        B->>C: New finalized transfers?
    end
    C-->>B: 9.997359 USDT received
    B->>B: Credit once (unique transaction key)
    B-->>U: 🎉 Balance updated
```

### Details worth stealing

- **Integers only.** Money is stored in micro-dollars, so there are no floating-point surprises.
- **One door.** Balances change only through `Database.move()`, in a transaction, with a ledger row and a unique reference. SQLite itself forbids negative balances.
- **Prices stay on the server.** Buttons carry a random, single-use quote ID, so prices cannot be forged and a double tap cannot buy twice.
- **The real USDT only.** Transfers are matched by token contract, never by symbol, and read only after finality.
- **Late is fine.** A payment sent after the timer is still credited automatically for 24 hours.
- **Nothing vanishes.** A wrong amount alerts the admin, who can assign it with one command.

## ⚙️ Configuration

Everything is set in `.env`; see [`.env.example`](.env.example) for the full list.

| Variable | Default | Purpose |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | **required** | From @BotFather |
| `SMSPOOL_API_KEY` | **required** | From your SMSPool settings |
| `ADMIN_IDS` | | Telegram IDs that get alerts and admin commands |
| `USDT_BEP20_ADDRESS` | *disabled* | Your BNB Smart Chain wallet |
| `USDT_TRC20_ADDRESS` | *disabled* | Your TRON wallet |
| `TRON_API_KEY` | | Free [TronGrid](https://www.trongrid.io) key; recommended, as anonymous access is heavily rate-limited |
| `BSC_RPC_URLS` | three public nodes | Comma-separated RPC nodes that support `eth_getLogs`, tried in order. A free private key (NodeReal, Alchemy, ...) is more dependable |
| `PRICE_MARKUP_PERCENT` | `30` | Your margin |
| `PRICE_FIXED_FEE_USD` | `0.02` | Added to every number |
| `MIN_DEPOSIT_USD` / `MAX_DEPOSIT_USD` | `2` / `1000` | Top-up limits |

> [!WARNING]
> Use a wallet **whose keys you control**. Do not paste a deposit address that another website or an exchange generated for a single payment: money sent there later may be lost.

> [!TIP]
> Public BSC nodes keep only an hour or two of history. If the bot is offline for longer while payments are open, it tells the admins which blocks to check by hand. A dedicated RPC adds redundancy.

## 🛠 Admin

| Command | What it does |
|---|---|
| `/admin` | List the commands |
| `/stats` | Users, money owed, revenue, SMSPool balance |
| `/user ID` | Balance and recent ledger entries |
| `/credit ID AMOUNT` | Adjust a balance (negative to debit) |
| `/assign TXID USER_ID` | Give an unmatched payment to its owner, once |
| `/ban ID` · `/unban ID` | Block or restore access |

Admins are also alerted about a low SMSPool balance, unmatched payments and orders that need a look.

## 🗂 Project layout

```text
src/
├── index.js        entry point on Node and Docker
├── worker.js       entry point on Cloudflare
├── app.js          wiring and background loops
├── bot.js          screens, buttons, admin commands
├── orders.js       order state machine and refunds
├── payments/       deposit matching, BSC and TRON scanners
├── smspool.js      SMSPool client
├── db.js           schema and ledger
├── sqlite-*.js     drivers for Node and Durable Objects
├── money.js        integer money
└── i18n.js         English and Vietnamese texts
test/               tests plus a mock of Telegram, SMSPool, BSC and TRON
```

```bash
npm test
```

The tests cover double taps, lost replies, races between a code and a cancellation, fake tokens, replayed blocks and more. They need no keys, network or money. `npm run test:worker` plays the main flows in Cloudflare's own runtime.

## ❓ FAQ

<details><summary><b>Why not a payment gateway?</b></summary>
It would work too. Reading the chain directly has no fees or sign-up, and it is a good exercise. The trade-off is that people must send the exact amount.</details>

<details><summary><b>Someone sent the wrong amount. Now what?</b></summary>
The bot alerts you with the transaction and a ready-made <code>/assign</code> command. Check that the person really sent it before you use it.</details>

<details><summary><b>Can I use my exchange deposit address?</b></summary>
Better not. Exchanges can change addresses or apply their own minimums, and you do not control the keys.</details>

<details><summary><b>Why a Durable Object and not D1?</b></summary>
Money needs read-then-write steps that nothing can interrupt. A Durable Object runs them in one synchronous transaction right next to its database, and its alarms replace the polling loop.</details>

<details><summary><b>Why are PayPal, banks and similar services missing?</b></summary>
SMSPool's terms do not allow numbers to be used for financial, identity, telecom or government services, so the bot hides them.</details>

## 🤝 Contributing

Ideas, fixes and translations are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems privately, as described in [SECURITY.md](SECURITY.md).

If this project taught you something, a ⭐ helps others find it.

## 📄 License

[MIT](LICENSE). Please also read the [disclaimer](DISCLAIMER.md).
