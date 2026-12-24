// A wallet address as a QR code PNG, without dependencies and without sending it to a QR website.
// Fixed format: version 3 (29x29), error correction M, byte mode: up to 42 characters, which is
// exactly a BEP20 address. https://en.wikipedia.org/wiki/QR_code
import { deflateSync } from 'node:zlib';

const SIZE = 29;
const DATA = 44;
const CHECK = 26;
const FORMAT = 0b101010000010010; // level M, mask 0

const multiply = (a, b) => { // GF(256)
  let r = 0;
  for (let i = 7; i >= 0; i--) r = (r << 1) ^ ((r >> 7) * 0x11d) ^ (((b >> i) & 1) * a);
  return r;
};

function codewords(text) {
  const bytes = [...Buffer.from(text)];
  if (bytes.length > 42) throw new Error('Too long for this QR code');
  const bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 0x11 : 0xec);
  // Reed-Solomon: generator polynomial, then the remainder of the division.
  const generator = [...Array(CHECK - 1).fill(0), 1];
  for (let i = 0, root = 1; i < CHECK; i++, root = multiply(root, 2)) {
    for (let j = 0; j < CHECK; j++) generator[j] = multiply(generator[j], root) ^ (generator[j + 1] ?? 0);
  }
  const check = Array(CHECK).fill(0);
  for (const b of data) {
    const factor = b ^ check.shift();
    check.push(0);
    for (let j = 0; j < CHECK; j++) check[j] ^= multiply(generator[j], factor);
  }
  return [...data, ...check];
}

/** Rows of booleans, true = dark. */
export function qrMatrix(text) {
  const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (m[cy + dy]?.[cx + dx] !== undefined) m[cy + dy][cx + dx] = ring !== 2 && ring !== 4;
    }
  };
  finder(3, 3); finder(SIZE - 4, 3); finder(3, SIZE - 4);
  for (let y = 20; y <= 24; y++) for (let x = 20; x <= 24; x++) m[y][x] = Math.max(Math.abs(x - 22), Math.abs(y - 22)) !== 1;
  for (let i = 8; i < SIZE - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  const format = (i) => ((FORMAT >> i) & 1) === 1;
  for (let i = 0; i < 15; i++) {
    m[i < 6 ? i : i < 8 ? i + 1 : SIZE - 15 + i][8] = format(i);
    m[8][i < 8 ? SIZE - 1 - i : i < 9 ? 7 : 14 - i] = format(i);
  }
  m[SIZE - 8][8] = true;

  const bits = codewords(text).flatMap((c) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (c >> i) & 1));
  let next = 0;
  let up = true;
  for (let right = SIZE - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5; // the vertical timing pattern
    for (let i = 0; i < SIZE; i++) {
      const y = up ? SIZE - 1 - i : i;
      for (const x of [right, right - 1]) if (m[y][x] === null) m[y][x] = ((bits[next++] ?? 0) ^ ((x + y) % 2 === 0 ? 1 : 0)) === 1;
    }
  }
  return m;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  let crc = ~0;
  for (const b of body) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(~crc >>> 0, body.length + 4);
  return out;
}

const PALETTE = [[0x3b, 0x82, 0xf6], [255, 255, 255], [0x0b, 0x12, 0x20]]; // brand blue, white, near-black

/** The code on a white rounded card with a coloured frame. The quiet zone keeps the standard 4 modules. */
export function qrPng(text, { scale = 16, margin = 4, frame = 2 } = {}) {
  const m = qrMatrix(text);
  const width = (SIZE + 2 * (margin + frame)) * scale;
  const radius = 2.5 * scale;
  const [from, to] = [frame * scale, width - frame * scale];
  const inCard = (x, y) => {
    if (x < from || y < from || x >= to || y >= to) return false;
    const dx = Math.max(from + radius - x, x - (to - 1 - radius), 0);
    const dy = Math.max(from + radius - y, y - (to - 1 - radius), 0);
    return dx * dx + dy * dy <= radius * radius;
  };
  const pixels = Buffer.alloc((width + 1) * width); // each row starts with 0: no filter
  for (let y = 0; y < width; y++) {
    const row = m[Math.floor(y / scale) - margin - frame];
    for (let x = 0; x < width; x++) {
      pixels[y * (width + 1) + 1 + x] = row?.[Math.floor(x / scale) - margin - frame] ? 2 : inCard(x, y) ? 1 : 0;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(width, 4);
  header.set([8, 3, 0, 0, 0], 8); // 8-bit palette
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('PLTE', Buffer.from(PALETTE.flat())),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}
