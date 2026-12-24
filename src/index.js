import { existsSync } from 'node:fs';
import { createApp, run } from './app.js';
import { loadConfig } from './config.js';
import { profile } from './profile.js';

if (existsSync('.env')) process.loadEnvFile('.env');

try {
  const config = loadConfig();
  const app = createApp(config);
  const me = await app.tg.call('getMe');
  await profile(app.tg);

  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => controller.abort());
  console.log(`@${me.username} is running. Payments: ${app.deposits.networks.join(', ') || 'none configured'}. Admins: ${config.adminIds.length}.`);
  await run(app, controller.signal);
  app.db.close();
  console.log('Stopped.');
  process.exit(0);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
