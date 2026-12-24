# Security

Please report vulnerabilities privately through **Security → Report a vulnerability** on GitHub, not in a public issue. Include the steps to reproduce and the impact. Never include real tokens, keys or customer data.

## For operators

- Keep secrets in `.env` only. If a token or key was ever pasted into a chat, log or commit, **revoke it**: `/revoke` in @BotFather for Telegram, account settings for SMSPool.
- The bot needs only your *public* wallet addresses. It never asks for a private key or seed phrase, and neither should anyone else.
- Back up the database: it holds customer balances. `sqlite3 bot.db ".backup copy.db"` is safe while the bot runs.
- The database contains phone numbers and received messages. Restrict access to it and delete what you do not need.
