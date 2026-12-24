import { fetchJson } from '../http.js';
import { fromUnits } from '../money.js';

export const USDT_TRC20 = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'; // 6 decimals
const OVERLAP = 10 * 60_000;
const MAX_PAGES = 10;

export class TronScanner {
  constructor({ address, url, apiKey, db }) { Object.assign(this, { address, url, apiKey, db }); }

  async skip() { this.db.setMeta('tron_ms', Date.now()); }

  /** Re-reads a ten-minute overlap in case the indexer lags; duplicates are dropped by key. */
  async scan(onTransfer) {
    let cursor = Number(this.db.getMeta('tron_ms') ?? Date.now());
    let fingerprint = null;
    const since = cursor - OVERLAP;
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = new URLSearchParams({
        only_confirmed: 'true', only_to: 'true', limit: '200', contract_address: USDT_TRC20,
        order_by: 'block_timestamp,asc', min_timestamp: String(since), ...(fingerprint && { fingerprint }),
      });
      const { status, body } = await fetchJson(`${this.url}/v1/accounts/${this.address}/transactions/trc20?${query}`,
        { headers: this.apiKey ? { 'TRON-PRO-API-KEY': this.apiKey } : {} });
      if (!body?.success || !Array.isArray(body.data)) throw new Error(`TronGrid: ${body?.error ?? `HTTP ${status}`}`);
      for (const t of body.data) {
        // Look-alike tokens also call themselves USDT: only the contract address counts.
        if (t.token_info?.address === USDT_TRC20 && t.to === this.address && t.type === 'Transfer') {
          onTransfer({
            key: `trc20:${t.transaction_id}:${t.from}:${t.value}`, network: 'trc20', txid: t.transaction_id,
            sender: t.from, amount: fromUnits(t.value, 6), at: t.block_timestamp,
          });
        }
        cursor = Math.max(cursor, t.block_timestamp);
      }
      this.db.setMeta('tron_ms', cursor);
      fingerprint = body.meta?.fingerprint;
      if (!fingerprint || body.data.length === 0) break;
    }
    return null;
  }
}
