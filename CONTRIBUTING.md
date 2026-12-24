# Contributing

Issues and pull requests are welcome.

1. Fork, then create a branch.
2. Make a focused change. There are **no runtime dependencies**, and we would like to keep it that way.
3. Run `npm test`. It uses a local mock: no keys, network or money needed.
4. If you touched `worker.js`, `db.js` or a driver, also run `npm install` and `npm run test:worker`.
5. Open a pull request that says what changed and why.

Ground rules:

- Money is an integer number of micro-dollars, never a float, and changes only through `Database.move()`.
- An unknown purchase result is retried with the same idempotency key. It is never refunded on a guess.
- User-facing text goes into `src/i18n.js` in both languages.
- Changes to orders or payments need a test for the failure case.
- We do not accept features for bulk account creation, evading bans or bypassing the blocked-service list.

`node scripts/media.js` re-records the images in `docs/assets` (needs Playwright and ffmpeg).

Be kind and constructive. Harassment is not tolerated, and maintainers may remove content or block people who ignore this.
