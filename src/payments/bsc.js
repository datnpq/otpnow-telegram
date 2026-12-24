import { fetchJson } from '../http.js';
import { fromUnits } from '../money.js';

export const USDT_BEP20 = '0x55d398326f99059ff775485246999027b3197955'; // 18 decimals
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const MAX_SPAN = 1000;
const MIN_SPAN = 10;
// Public nodes prune logs after roughly 10-20k blocks.
const KEEP_BLOCKS = 9000;
// About a minute is read again each time, in case a node behind a load balancer was lagging and
// answered "no transfers" for blocks it had not seen yet. Transfers are recorded once.
const OVERLAP = 150;

export class BscScanner {
  constructor({ address, rpcUrls, db }) {
    this.address = address.toLowerCase();
    this.topic = `0x${this.address.slice(2).padStart(64, '0')}`;
    this.rpcUrls = rpcUrls;
    this.db = db;
  }

  async #rpc(url, method, params) {
    const { status, body } = await fetchJson(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    if (body?.result != null) return body.result;
    throw new Error(body?.error?.message ?? `HTTP ${status}`);
  }

  /** Try each node in turn. One node serves a whole attempt: mixing them could pair a fresh head with a node that lacks those blocks. */
  async #withNode(fn) {
    const errors = [];
    for (const url of this.rpcUrls) {
      try { return await fn(url); } catch (error) { errors.push(`${new URL(url).host}: ${error.message}`); }
    }
    throw new Error(`BSC: ${errors.join('; ')}`);
  }

  /** Only finalized blocks are read, so a credited deposit cannot be reorganised away. */
  async #head(url) { return Number((await this.#rpc(url, 'eth_getBlockByNumber', ['finalized', false])).number); }

  /** Nobody is waiting for a payment: move the cursor without reading logs. */
  async skip() { this.db.setMeta('bsc_block', await this.#withNode((url) => this.#head(url))); }

  /** Calls onTransfer for each incoming USDT transfer (possibly more than once); the cursor only moves past handled blocks. */
  scan(onTransfer) { return this.#withNode((url) => this.#scan(url, onTransfer)); }

  async #scan(url, onTransfer) {
    const head = await this.#head(url);
    // The very first scan must store its starting point, or later ones would skip what lies between.
    if (this.db.getMeta('bsc_block') === null) this.db.setMeta('bsc_block', head);
    const cursor = Number(this.db.getMeta('bsc_block'));
    if (head <= cursor) return null;
    let from = cursor + 1 - OVERLAP;
    let gap = null;
    if (head - cursor > KEEP_BLOCKS) {
      gap = [cursor + 1, head - KEEP_BLOCKS - 1];
      from = head - KEEP_BLOCKS;
    }
    let span = MAX_SPAN;
    while (from <= head) {
      const to = Math.min(from + span - 1, head);
      let logs;
      try {
        logs = await this.#rpc(url, 'eth_getLogs', [{
          address: USDT_BEP20, topics: [TRANSFER, null, this.topic],
          fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`,
        }]);
      } catch (error) {
        if (span <= MIN_SPAN) throw error;
        span = Math.max(MIN_SPAN, Math.floor(span / 5)); // too many results: retry a smaller range
        continue;
      }
      for (const log of logs) {
        // Never trust the node's filtering when money is involved.
        if (log.removed || log.address.toLowerCase() !== USDT_BEP20 || log.topics[0] !== TRANSFER || log.topics[2]?.toLowerCase() !== this.topic) continue;
        onTransfer({
          key: `bep20:${log.transactionHash}:${Number(log.logIndex)}`, network: 'bep20', txid: log.transactionHash,
          sender: `0x${log.topics[1].slice(26)}`, amount: fromUnits(log.data, 18), at: null,
        });
      }
      if (to > cursor) this.db.setMeta('bsc_block', to);
      from = to + 1;
    }
    return gap;
  }
}
