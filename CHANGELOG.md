# Changelog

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
