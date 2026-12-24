import { fetchJson, sleep } from './http.js';

export class TelegramError extends Error {
  constructor(method, code, description) {
    super(`Telegram ${method}: ${code} ${description}`);
    this.code = code;
    this.description = description;
  }
}

export class Telegram {
  #base;
  constructor(token, url) { this.#base = `${url}/bot${token}`; }

  async call(method, params = {}, { timeoutMs = 20_000, retries = 2 } = {}) {
    const { status, body } = await fetchJson(`${this.#base}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), timeoutMs,
    });
    if (body?.ok) return body.result;
    const wait = body?.parameters?.retry_after;
    if (status === 429 && wait && wait <= 30 && retries > 0) {
      await sleep(wait * 1000);
      return this.call(method, params, { timeoutMs, retries: retries - 1 });
    }
    throw new TelegramError(method, body?.error_code ?? status, body?.description ?? 'no description');
  }

  send(chatId, text, keyboard) {
    return this.call('sendMessage', {
      chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      ...(keyboard && { reply_markup: { inline_keyboard: keyboard } }),
    });
  }

  /** Edit a message in place; fall back to a new one when it can no longer be edited. */
  async edit(chatId, messageId, text, keyboard) {
    try {
      return await this.call('editMessageText', {
        chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
        link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: keyboard ?? [] },
      });
    } catch (error) {
      if (!(error instanceof TelegramError) || error.code !== 400) throw error;
      if (/not modified/.test(error.description)) return { message_id: messageId };
      return this.send(chatId, text, keyboard);
    }
  }
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const button = (text, data) => ({ text, callback_data: data });
export const copyButton = (text, value) => ({ text, copy_text: { text: String(value).slice(0, 256) } });
