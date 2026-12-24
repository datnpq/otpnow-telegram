// Records the images in docs/assets by driving the REAL bot against the mock server used in
// tests, then drawing the resulting chat. Needs Playwright (Chromium) and ffmpeg; neither is
// needed to run the bot.   Usage: node scripts/media.js
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bscLog, harness } from '../test/mock.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = new URL('../docs/assets/', import.meta.url).pathname;
const COVERS = join(OUT, 'bot');
mkdirSync(COVERS, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'media-'));
const browser = await chromium.launch();

const FONT = "font-family:Inter,'Noto Color Emoji',sans-serif";
const BOLT = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M13.5 2 4 13.6h6.2L9 22l10-12.4h-6.6z" fill="#fff"/></svg>';

const chatCss = `*{box-sizing:border-box;margin:0}body{${FONT};width:390px;height:100vh;background:#0e1621;color:#fff;font-size:14px;line-height:1.42;overflow:hidden;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:11px;padding:11px 14px;background:#17212b;border-bottom:1px solid #0b121a}.ava{width:38px;height:38px;border-radius:50%;padding:8px;background:linear-gradient(135deg,#2aabee,#7c5cff)}
header b{display:block;font-size:15px}header small{color:#7f91a4;font-size:12px}
main{flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:9px;padding:10px 12px;overflow:hidden;background:radial-gradient(circle at 20% 10%,#16263a,#0e1621 60%)}
.m{max-width:94%;width:350px;align-self:flex-start}.t{background:#182533;border-radius:14px 14px 6px 6px;padding:9px 12px;white-space:pre-wrap;overflow-wrap:anywhere}.m.solo .t{border-radius:14px 14px 14px 4px}
.t.pic{border-radius:14px 14px 0 0;padding:0}.t.pic img{display:block;width:100%;border-radius:14px 14px 0 0}.t.pic+.t{border-radius:0 0 6px 6px}.t.pic.qr{text-align:center;background:#3b82f6}.t.pic.qr img{width:176px;margin:auto;border-radius:0}
blockquote{border-left:3px solid #6ab3f3;background:#6ab3f31a;border-radius:5px;padding:5px 9px;margin:0}
.u{align-self:flex-end;background:#2b5278;border-radius:14px 14px 4px 14px;padding:8px 13px}
code{color:#6ab3f3;font-family:'DejaVu Sans Mono',monospace;font-size:12.5px}
.k{display:flex;gap:4px;margin-top:4px}.k span{flex:1;min-width:0;text-align:center;background:#22364a;border-radius:7px;padding:8px 5px;font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k .primary{background:#2f7fd6}.k .success{background:#2e9e5b}.k .danger{background:#c4474d}
.k span.on{background:#2aabee;box-shadow:0 0 0 3px #2aabee55}
footer{padding:9px 14px;background:#17212b;color:#7f91a4;font-size:11.5px;text-align:center}`;

const dataUrl = (bytes) => `data:image;base64,${Buffer.from(bytes).toString('base64')}`;
const picture = (m) => (m.qr ? `<div class="t pic qr"><img src="${m.qr}"></div>` : m.cover ? `<div class="t pic"><img src="${dataUrl(readFileSync(join(COVERS, m.cover.split('/').pop())))}"></div>` : '');
const drawChat = (messages, pressed) => `<style>${chatCss}</style><header><div class="ava">${BOLT}</div><div><b>OTP Now</b><small>bot</small></div></header><main>${messages.map((m, i) => (m.user
  ? `<div class="u">${m.text}</div>`
  : `<div class="m ${m.keyboard.length ? '' : 'solo'}">${picture(m)}<div class="t">${m.text.replaceAll('</blockquote>\n\n', '</blockquote>\n')}</div>${m.keyboard.map((r) => `<div class="k">${r.map((b) => `<span class="${b.style ?? ''} ${i === messages.length - 1 && pressed && b === m.keyboard.flat().find((x) => x.text.includes(pressed)) ? 'on' : ''}">${b.text}</span>`).join('')}</div>`).join('')}</div>`)).join('')}</main><footer>Demo data. Not a real number, code or wallet.</footer>`;

/** Encode [html, seconds] frames as a GIF. */
async function gif(name, frames, width, height, scale = 2) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  const list = [];
  for (const [i, [html, seconds]] of frames.entries()) {
    const file = join(tmp, `${name}-${i}.png`);
    await page.setContent(html);
    await page.screenshot({ path: file });
    list.push(`file '${file}'\nduration ${seconds}`);
    if (i === frames.length - 1) list.push(`file '${file}'`);
  }
  await page.close();
  const concat = join(tmp, `${name}.txt`);
  writeFileSync(concat, list.join('\n'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat, '-vf', 'split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-fps_mode', 'vfr', '-loop', '0', join(OUT, `${name}.gif`)]);
}
async function png(name, html, width, height, scale = 2, jpeg = false) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(html);
  await page.screenshot(jpeg ? { path: join(OUT, `${name}.jpg`), quality: 88 } : { path: join(OUT, `${name}.png`) });
  await page.close();
}

/** Play a scenario and collect one frame per visible state. */
async function record(name, lang, scenario, height = 640) {
  const h = await harness({ ADMIN_IDS: '' });
  const user = h.person(7, lang, lang === 'vi' ? 'Minh' : 'Alex');
  const frames = [];
  const visible = () => [...h.state.chat.values()].sort((a, b) => a.id - b.id);
  const snap = (seconds = 1.6, pressed) => frames.push([drawChat(visible(), pressed), seconds]);
  /** Uploaded pictures arrive as files; turn them into something a page can show. */
  const develop = async () => { for (const m of h.state.chat.values()) if (m.photo?.arrayBuffer) m.qr ??= dataUrl(await m.photo.arrayBuffer()); };
  await user.say('/start');
  await user.press('accept');
  await h.app.deposits.tick();
  await scenario({
    h, user, snap,
    tap: async (label, seconds) => { snap(0.45, label); await user.tap(label); await develop(); snap(seconds); },
    say: async (text, seconds) => { const id = h.state.nextMessage++; h.state.chat.set(id, { id, user: true, text }); snap(0.5); await user.say(text); snap(seconds); },
    still: (file) => png(file, drawChat(visible()), 390, height),
  });
  await gif(name, frames, 390, height, 1.5);
  h.close();
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- covers of the bot's main screens ----------
const COVER = {
  home: ['#2aabee', '#7c5cff', `<div class="cells">${'<i>•</i>'.repeat(5)}</div>`],
  wallet: ['#26a17b', '#2aabee', '<div class="coin">₮</div><div class="coin small">$</div>'],
  code: ['#16a34a', '#2dd4bf', `<div class="cells ok">${'<i>✓</i>'.repeat(5)}</div>`],
  paid: ['#16a34a', '#26a17b', '<div class="coin">₮</div><div class="coin small">✓</div>'],
  refund: ['#6366f1', '#2aabee', '<div class="coin">↩</div><div class="coin small">$</div>'],
  paused: ['#475569', '#6366f1', '<div class="bars"><i></i><i></i></div>'],
  help: ['#7c5cff', '#ec4899', '<div class="steps"><i>1</i><b></b><i>2</i><b></b><i>3</i><b></b><i>✓</i></div>'],
};
const cover = ([a, b, art]) => `<style>*{box-sizing:border-box;margin:0}body{${FONT};width:1200px;height:480px;overflow:hidden;position:relative;color:#fff;background:linear-gradient(120deg,#0b1220,#111c36 60%,#1a1746)}
.g{position:absolute;border-radius:50%;filter:blur(90px)}.brand{position:absolute;left:64px;top:52px;display:flex;align-items:center;gap:18px;font-size:38px;font-weight:800;letter-spacing:-1px}.logo{width:60px;height:60px;padding:12px;border-radius:17px;background:linear-gradient(135deg,#2aabee,#7c5cff)}
.art{position:absolute;inset:90px 0 0;display:flex;align-items:center;justify-content:center;gap:30px}i{font-style:normal}
.cells{display:flex;gap:20px}.cells i{width:118px;height:140px;border-radius:28px;background:#ffffff12;border:2px solid #ffffff30;display:grid;place-items:center;font-size:74px;font-weight:800;box-shadow:0 24px 60px #0007}.cells.ok i{background:linear-gradient(145deg,${a},${b});border-color:#ffffff50}
.coin{width:210px;height:210px;border-radius:50%;display:grid;place-items:center;font-size:120px;font-weight:800;background:linear-gradient(145deg,${a},${b});border:7px solid #ffffff38;box-shadow:0 24px 70px #0008}.coin.small{width:116px;height:116px;font-size:62px;margin:110px 0 0 -72px;background:#0f1a30;border-color:${b}}
.bars{display:flex;gap:34px}.bars i{width:58px;height:190px;border-radius:20px;background:linear-gradient(${a},${b});border:2px solid #ffffff40;box-shadow:0 24px 60px #0007}
.steps{display:flex;align-items:center}.steps i{width:132px;height:132px;border-radius:50%;display:grid;place-items:center;font-size:62px;font-weight:800;background:linear-gradient(145deg,${a},${b});border:4px solid #ffffff38;box-shadow:0 24px 60px #0007}.steps b{width:84px;height:8px;background:#ffffff38}</style>
<div class="g" style="width:620px;height:420px;left:290px;top:120px;background:${a};opacity:.38"></div><div class="g" style="width:460px;height:380px;right:-60px;top:-140px;background:${b};opacity:.42"></div>
<div class="brand"><div class="logo">${BOLT}</div>OTP Now</div><div class="art">${art}</div>`;
await Promise.all(Object.entries(COVER).map(([name, spec]) => png(`bot/${name}`, cover(spec), 1200, 480, 1, true)));

// ---------- animated avatar (upload it with setMyProfilePhoto) ----------
const avatar = (p) => { // p: 0..1, loops
  const wave = (1 - Math.cos(p * 2 * Math.PI)) / 2;
  const ring = (q) => `<div style="position:absolute;inset:${150 - q * 190}px;border-radius:50%;border:5px solid #fff;opacity:${0.4 * (1 - q) * Math.min(1, q * 6)}"></div>`;
  return `<style>*{margin:0}body{width:640px;height:640px;overflow:hidden;position:relative;background:linear-gradient(${135 + wave * 30}deg,#2aabee,#7c5cff)}</style>${ring(p)}${ring((p + 0.5) % 1)}
<div style="position:absolute;inset:${150 - wave * 10}px;filter:drop-shadow(0 14px 26px #0006)">${BOLT}</div>`;
};
{
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
  for (let i = 0; i < 72; i++) {
    await page.setContent(avatar(i / 72));
    await page.screenshot({ path: join(tmp, `avatar-${String(i).padStart(3, '0')}.png`) });
  }
  await page.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '24', '-i', join(tmp, 'avatar-%03d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', '-an', join(COVERS, 'avatar.mp4')]);
}

// ---------- welcome picture, shown before Start (set it in @BotFather: Edit Description Picture) ----------
const welcome = (at) => {
  const cells = Array.from({ length: 5 }, (_, i) => {
    const p = Math.min(1, Math.max(0, (at - 0.5 - i * 0.24) / 0.22));
    return `<i class="${p > 0.5 ? 'ok' : ''}" style="transform:scale(${1 + 0.12 * Math.sin(p * Math.PI)})">${p > 0.5 ? '✓' : '•'}</i>`;
  }).join('');
  return `<style>*{box-sizing:border-box;margin:0}body{${FONT};width:640px;height:360px;overflow:hidden;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;background:linear-gradient(120deg,#0b1220,#12305a 55%,#2b1f6b)}
.h{display:flex;align-items:center;gap:18px;font-size:58px;font-weight:800;letter-spacing:-2px}.logo{width:72px;height:72px;padding:14px;border-radius:21px;background:linear-gradient(135deg,#2aabee,#7c5cff)}
.c{display:flex;gap:13px}.c i{font-style:normal;width:66px;height:78px;border-radius:17px;background:#ffffff14;border:2px solid #ffffff30;display:grid;place-items:center;font-size:40px;font-weight:800}.c .ok{background:linear-gradient(145deg,#16a34a,#2dd4bf);border-color:#ffffff50}
p{font-size:21px;font-weight:600;color:#c9d6ea}</style><div class="h"><div class="logo">${BOLT}</div>OTP Now</div><div class="c">${cells}</div><p>SMS&nbsp; · &nbsp;USDT&nbsp; · &nbsp;EN / VI</p>`;
};
const welcomeFrames = [];
for (let at = 0; at < 2; at += 1 / 15) welcomeFrames.push([welcome(at), 1 / 15]);
welcomeFrames.push([welcome(9), 2.2]);
await Promise.all([gif('bot/welcome', welcomeFrames, 640, 360, 1), png('bot/welcome', welcome(9), 640, 360, 1)]);

const buying = [
  record('demo-buy', 'en', async ({ h, user, snap, tap, still }) => {
    user.fund(12_500_000); await user.press('home');
    snap(1.6); await still('screen-home');
    await tap('Buy a number', 1.4);
    await tap('Telegram', 1.8); await still('screen-countries');
    await tap('Indonesia', 1.8); await still('screen-confirm');
    await tap('Cheapest', 2.2);
    Object.assign(h.state.active[0], { code: '48213', full_code: 'Telegram code: 48213. Do not give this code to anyone.' });
    await h.app.orders.tick(); snap(3.5); await still('screen-code');
  }),
  record('demo-topup', 'en', async ({ h, snap, tap, still }) => {
    snap(1.2);
    await tap('Add funds', 1.4); await tap('BEP20', 1.4); await tap('$10', 2.8); await still('screen-payment');
    const { amount } = h.app.db.get('SELECT amount FROM deposits');
    h.state.head = 1010; h.state.logs = [bscLog(amount)];
    snap(0.45, 'I have paid');
    await h.app.deposits.tick(); await wait(50); snap(3.2);
  }, 760),
  record('demo-refund', 'en', async ({ user, snap, tap }) => {
    user.fund(12_500_000); await user.press('c:1012:9');
    snap(1.5); await tap('Best success', 2); await tap('Cancel', 2.6); await tap('Menu', 2.2);
  }),
  record('demo-vi', 'vi', async ({ user, snap, tap, say }) => {
    user.fund(12_500_000); await user.press('home');
    snap(1.4); await tap('Mua số', 1.4); await say('discord', 1.6); await tap('Discord', 1.6); await say('viet', 1.6); await tap('Vietnam', 2.6);
  }),
];

// ---------- banner ----------
const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;
const banner = (at, w = 1200, height = 400) => {
  const code = '48213';
  const done = at > 2.35;
  const cells = [...code].map((c, i) => {
    const p = ease((at - 1.1 - i * 0.22) / 0.3);
    return `<i style="opacity:${p};transform:translateY(${(1 - p) * 24}px)">${c}</i>`;
  }).map((x) => `<span>${x}</span>`).join('');
  const dots = '.'.repeat(1 + (Math.floor(at * 4) % 3));
  return `<style>*{box-sizing:border-box;margin:0}body{${FONT};width:${w}px;height:${height}px;overflow:hidden;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 74px;background:linear-gradient(115deg,#0b1220,#101d38 55%,#1a1746)}
.l{width:560px}.h{display:flex;align-items:center;gap:20px}.logo{width:76px;height:76px;padding:15px;border-radius:22px;background:linear-gradient(135deg,#2aabee,#7c5cff)}h1{font-size:68px;letter-spacing:-2.5px;font-weight:800}
p{font-size:23px;line-height:1.45;color:#b8c6dc;margin:22px 0}.c{display:flex;gap:9px}.c b{font-size:14.5px;font-weight:600;padding:8px 14px;border-radius:99px;background:#ffffff14;border:1px solid #ffffff24;white-space:nowrap}
.card{width:392px;padding:26px;border-radius:24px;background:#182533;border:1px solid ${done ? '#3ddc97' : '#ffffff1c'}}
.card small{color:#8fa3bb;font-size:15px}.n{font:600 25px 'DejaVu Sans Mono',monospace;margin:6px 0 20px}.d{display:flex;gap:9px}.d span{flex:1;height:74px;border-radius:13px;background:#0e1621;border:1px solid #ffffff1c;display:grid;place-items:center;overflow:hidden}.d i{font:700 36px Inter;color:#6ab3f3}
.s{margin-top:18px;font-size:16px;font-weight:600;color:${done ? '#3ddc97' : '#f5c451'}}</style>
<div class="l"><div class="h"><div class="logo">${BOLT}</div><h1>OTP Now</h1></div><p>A Telegram bot for temporary SMS numbers,<br>topped up with USDT.</p><div class="c"><b>Zero dependencies</b><b>BEP20 + TRC20</b><b>EN / VI</b><b>MIT</b></div></div>
<div class="card"><small>🇮🇩 Telegram</small><div class="n">+62 812 3456 7890</div><div class="d">${cells}</div><div class="s">${done ? '✅ Code received' : `⏳ Waiting for the code${dots}`}</div></div>`;
};
const bannerFrames = [];
for (let at = 0; at < 2.5; at += 1 / 12) bannerFrames.push([banner(at), 0.08]);
bannerFrames.push([banner(9), 2.6]);

await Promise.all([...buying, gif('banner', bannerFrames, 1200, 400, 1), png('social-preview', banner(9, 1280, 640), 1280, 640, 1)]);
await browser.close();
rmSync(tmp, { recursive: true });
