# Changelog

## 1.4.0

- `/balances` lists everyone who still has a balance

## 1.3.1

- Fix: Hong Kong and United Kingdom numbers of HeroSMS could escape `BLOCKED_COUNTRIES`

## 1.3.0

- Pause mode: `/pause`, `/resume` or `PAUSED=true` stop new purchases and top-ups while open ones finish
- `BLOCKED_COUNTRIES`: numbers of these countries are never sold (default: Thailand)

## 1.2.0

- HeroSMS as an optional second provider: prices of both are compared, and one being down does not affect the other
- Purchases at a provider without idempotency keys are never repeated; an unclear outcome is refunded at once
- Payment requests come with a QR code of the wallet address, generated locally
- Payment text says clearly that network and withdrawal fees are paid by the sender
- More wallet and telecom services are blocked by default
- Existing databases are upgraded automatically

## 1.1.0

- Run on Cloudflare: webhook Worker plus a Durable Object with SQLite and alarms
- Conversation state and alert throttling survive restarts
- BEP20 scans fall back across three public nodes and re-read the last minute, so a lagging node cannot hide a payment
- Fixed: a BEP20 payment could be missed when the very first scan ran with a deposit already open

## 1.0.0

- Buy SMS numbers through SMSPool: search, country list, live price, stock and success rate
- Automatic code delivery, cancellation and refunds
- USDT top-ups on BEP20 and TRC20 without private keys
- English and Vietnamese interface
- Admin commands, alerts, Docker setup and tests
