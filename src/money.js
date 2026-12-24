// All money is an integer number of micro-dollars (1 USD = 1_000_000), never a float.
export const USD = 1_000_000;

/** Parse a decimal string/number to micro-dollars. Returns null when it is not a plain decimal. */
export function parseUsd(value) {
  const m = /^(-?)(\d{1,9})(?:\.(\d+))?$/.exec(String(value).trim());
  if (!m) return null;
  const micro = Number(m[2]) * USD + Number((m[3] ?? '').padEnd(6, '0').slice(0, 6));
  return m[1] ? -micro : micro;
}

/** Token base units (string/BigInt) to micro-dollars, rounding down. */
export function fromUnits(raw, decimals) {
  const v = BigInt(raw);
  const micro = decimals >= 6 ? v / 10n ** BigInt(decimals - 6) : v * 10n ** BigInt(6 - decimals);
  return micro > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(micro);
}

/** Exact amount with 2 to 6 decimals: 9997359 -> "9.997359", 10000000 -> "10.00". */
export function fmt(micro) {
  const abs = Math.abs(micro);
  const frac = String(abs % USD).padStart(6, '0').replace(/0{1,4}$/, '');
  return `${micro < 0 ? '-' : ''}${Math.floor(abs / USD)}.${frac}`;
}

export const usd = (micro) => (micro < 0 ? `-$${fmt(-micro)}` : `$${fmt(micro)}`);

/** Selling price: markup plus a fixed fee, rounded UP to a whole cent. */
export function sellPrice(cost, markupPercent, fixedFee) {
  const raw = Math.ceil((cost * Math.round(100 * (100 + markupPercent))) / 10_000) + fixedFee;
  return Math.ceil(raw / 10_000) * 10_000;
}
