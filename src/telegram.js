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
  #art;
  /** `art`: base URL of the cover pictures, or empty for none. */
  constructor(token, url, art = '') { this.#base = `${url}/bot${token}`; this.#art = art; }

  /** A cover is a link preview, so a message can gain, change or lose it with a plain text edit. */
  #cover(name) {
    return name && this.#art
      ? { url: `${this.#art}/${name}.jpg`, prefer_large_media: true, show_above_text: true }
      : { is_disabled: true };
  }

  async call(method, params = {}, { timeoutMs = 20_000, retries = 2 } = {}) {
    const { status, body } = await fetchJson(`${this.#base}/${method}`, {
      method: 'POST', timeoutMs,
      ...(params instanceof FormData ? { body: params } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(params) }),
    });
    if (body?.ok) return body.result;
    const wait = body?.parameters?.retry_after;
    if (status === 429 && wait && wait <= 30 && retries > 0) {
      await sleep(wait * 1000);
      return this.call(method, params, { timeoutMs, retries: retries - 1 });
    }
    throw new TelegramError(method, body?.error_code ?? status, body?.description ?? 'no description');
  }

  send(chatId, text, keyboard, cover) {
    return this.call('sendMessage', {
      chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: this.#cover(cover),
      ...(keyboard && { reply_markup: { inline_keyboard: keyboard } }),
    });
  }

  /** `photo` is a file_id from an earlier message, or a PNG to upload. */
  photo(chatId, photo, caption, keyboard) {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('caption', caption);
    form.set('parse_mode', 'HTML');
    form.set('reply_markup', JSON.stringify({ inline_keyboard: keyboard }));
    if (typeof photo === 'string') form.set('photo', photo);
    else form.set('photo', new Blob([photo], { type: 'image/png' }), 'qr.png');
    return this.call('sendPhoto', form);
  }

  delete(chatId, messageId) {
    return this.call('deleteMessage', { chat_id: chatId, message_id: messageId }).catch(() => {});
  }

  /** Edit a message in place; fall back to a new one when it can no longer be edited. */
  async edit(chatId, messageId, text, keyboard, cover) {
    try {
      return await this.call('editMessageText', {
        chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
        link_preview_options: this.#cover(cover), reply_markup: { inline_keyboard: keyboard ?? [] },
      });
    } catch (error) {
      if (!(error instanceof TelegramError) || error.code !== 400) throw error;
      if (/not modified/.test(error.description)) return { message_id: messageId };
      if (/no text in the message/.test(error.description)) await this.delete(chatId, messageId); // a photo: replace it
      return this.send(chatId, text, keyboard, cover);
    }
  }
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** style: 'primary' (blue), 'success' (green), 'danger' (red); older apps show the default colour. */
export const button = (text, data, style) => ({ text, callback_data: data, ...(style && { style }) });
/** Shown in the reader's own language and time zone; older apps show the fallback text. */
export const timeTag = (at, format, fallback) => `<tg-time unix="${Math.floor(at / 1000)}" format="${format}">${fallback}</tg-time>`;
export const copyButton = (text, value) => ({ text, copy_text: { text: String(value).slice(0, 256) } });
