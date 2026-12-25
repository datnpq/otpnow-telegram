# Changelog

## 1.7.0

- `/alerts`: each admin turns their own notifications on or off. Low provider balance is now off by default

## 1.6.1

- Payment amounts are now slightly above the round figure (5.001234) instead of below it

## 1.6.0

- Unmatched payments come with a button for each likely payer: one tap credits them; `/unmatched` lists what is left
- Crediting a payment by hand also closes the request it was meant for
- The payment screen warns against rounding the amount

## 1.5.1

- Admins can still top up and buy while the bot is paused, to test it
- Welcome picture for the empty chat (`docs/assets/bot/welcome.gif`, set it in @BotFather)

## 1.5.0

- New look: cover pictures, coloured buttons, step numbers, a success-rate bar and a branded QR card
- Wallet screen with the latest activity, a "How it works" screen (`/help`), and recently used services first
- The confirmation screen says how much is missing when the balance is too low
- Times are shown in the reader's own language and time zone
- `ART_URL` replaces or disables the cover pictures; running deployments update their profile texts themselves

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
