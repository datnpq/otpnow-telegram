import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { isTronAddress, loadConfig } from '../src/config.js';
import { messages } from '../src/i18n.js';
import { fmt, fromUnits, parseUsd, sellPrice, usd } from '../src/money.js';
import { qrMatrix, qrPng } from '../src/qr.js';
import { errorType } from '../src/smspool.js';

test('money is parsed and printed exactly', () => {
  assert.equal(parseUsd('9.997359'), 9_997_359);
  assert.equal(parseUsd('0.29'), 290_000);
  assert.equal(parseUsd('-1.5'), -1_500_000);
  for (const bad of ['', 'abc', '1e9', '1,5', 'NaN', null, undefined]) assert.equal(parseUsd(bad), null);
  assert.equal(fmt(9_997_359), '9.997359');
  assert.equal(fmt(10_000_000), '10.00');
  assert.equal(usd(-500_000), '-$0.50');
  assert.equal(fromUnits('9997359000000000000', 18), 9_997_359);
  assert.equal(fromUnits('9997359', 6), 9_997_359);
  assert.equal(fromUnits(`0x${'f'.repeat(64)}`, 18), Number.MAX_SAFE_INTEGER);
});

test('selling price never rounds below cost plus markup', () => {
  assert.equal(sellPrice(200_000, 30, 20_000), 280_000);
  assert.equal(sellPrice(210_000, 30, 20_000), 300_000); // 0.293 -> 0.30
  assert.equal(sellPrice(200_000, 0, 0), 200_000);
});

test('configuration rejects dangerous mistakes', () => {
  const base = { TELEGRAM_BOT_TOKEN: 'x', SMSPOOL_API_KEY: 'y' };
  assert.equal(isTronAddress('TJRabPrwbZy45sbavfcjinPJC18kjpRTv8'), true);
  assert.equal(isTronAddress('TJRabPrwbZy45sbavfcjinPJC18kjpRTv9'), false); // one wrong character
  assert.throws(() => loadConfig({}), /TELEGRAM_BOT_TOKEN/);
  assert.throws(() => loadConfig({ ...base, USDT_BEP20_ADDRESS: '0x123' }), /BEP20/);
  assert.throws(() => loadConfig({ ...base, PRICE_MARKUP_PERCENT: '-5' }), /MARKUP/);
  const { blockedServices } = loadConfig(base);
  for (const name of ['PayPal', 'Bank of X', 'Google Voice', 'GoogleVoice', 'ID.me', 'OVO', 'Dana', 'Twilio / Sendgrid']) assert.match(name, blockedServices);
  for (const name of ['Telegram', 'Yandex Taxi', 'Google/Gmail', 'Discord', 'Danamon Shop', 'Novosti']) assert.doesNotMatch(name, blockedServices);
});

test('a provider balance error hidden inside a pool is found', () => {
  assert.equal(errorType({ type: 'PRICE_NOT_FOUND', pools: { A: { type: 'BALANCE_ERROR' }, B: { type: 'PRICE_NOT_FOUND' } } }), 'BALANCE_ERROR');
  assert.equal(errorType({ type: 'INVALID_KEY' }), 'INVALID_KEY');
});

test('both languages have the same messages', () => {
  const shape = (o) => Object.entries(o).map(([k, v]) => `${k}:${typeof v === 'object' ? shape(v) : typeof v}`).sort().join();
  assert.equal(shape(messages.en), shape(messages.vi));
});

test('QR codes are identical to a reference encoder', () => {
  // SHA-256 of the 29x29 matrix (rows of 0/1) made by the `qrcode` package: version 3, level M, mask 0.
  const hash = (text) => createHash('sha256').update(qrMatrix(text).map((r) => r.map(Number).join('')).join('')).digest('hex');
  assert.equal(hash(`0x${'ab'.repeat(20)}`), '13801cd32c0a91ec3f404a4201fa3acf160db5b8b746b179d96d3cb05989bb50');
  assert.equal(hash('TJRabPrwbZy45sbavfcjinPJC18kjpRTv8'), '6fccc924582e875e44b61e8d12a6e48ac0dbfd04f42af7a7ef720094c463ca7d');
  assert.throws(() => qrPng('x'.repeat(43)));
});
