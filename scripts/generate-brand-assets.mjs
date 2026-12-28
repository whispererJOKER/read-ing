// Generates Read I.N.G brand icon / splash / PWA assets from original inline SVG.
// Run: npm run pwa:icons   (requires local Edge + playwright-core; no network needed)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const resourcesDir = path.join(root, 'resources');
const iconsDir = path.join(root, 'public', 'icons');
fs.mkdirSync(resourcesDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PAPER = '#F3EEE4';
const INK = '#221F1A';
const TERRACOTTA = '#C35A3A';

// ---------- SVG building blocks (original artwork) ----------
const DEFS = `
  <linearGradient id="bg" x1="10%" y1="4%" x2="90%" y2="98%">
    <stop offset="0" stop-color="#D06C47"/>
    <stop offset="0.4" stop-color="#C35A3A"/>
    <stop offset="1" stop-color="#9C3E25"/>
  </linearGradient>
  <radialGradient id="glow" cx="24%" cy="16%" r="64%">
    <stop offset="0" stop-color="#FFE3C6" stop-opacity="0.30"/>
    <stop offset="0.55" stop-color="#FFE3C6" stop-opacity="0.06"/>
    <stop offset="1" stop-color="#FFE3C6" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="vignette" cx="50%" cy="48%" r="76%">
    <stop offset="0.6" stop-color="#57190A" stop-opacity="0"/>
    <stop offset="1" stop-color="#57190A" stop-opacity="0.28"/>
  </radialGradient>
  <linearGradient id="pageL" x1="0" y1="0" x2="0.9" y2="1">
    <stop offset="0" stop-color="#FFFAF1"/>
    <stop offset="1" stop-color="#F3E7D3"/>
  </linearGradient>
  <linearGradient id="pageR" x1="0" y1="0" x2="0.9" y2="1">
    <stop offset="0" stop-color="#F8EFDF"/>
    <stop offset="1" stop-color="#E5D4B8"/>
  </linearGradient>
  <linearGradient id="gold" x1="0.1" y1="0" x2="0.9" y2="1">
    <stop offset="0" stop-color="#FFE7AE"/>
    <stop offset="0.5" stop-color="#F2C367"/>
    <stop offset="1" stop-color="#D69E40"/>
  </linearGradient>
  <filter id="soft" x="-30%" y="-60%" width="160%" height="220%">
    <feGaussianBlur stdDeviation="12"/>
  </filter>
`;

function sparkle(cx, cy, r) {
  const a = r * 0.2;
  const b = r * 0.24;
  const n = (v) => Number(v.toFixed(1));
  return `M ${n(cx)} ${n(cy - r)}
    C ${n(cx + a)} ${n(cy - b)} ${n(cx + b)} ${n(cy - a)} ${n(cx + r)} ${n(cy)}
    C ${n(cx + b)} ${n(cy + a)} ${n(cx + a)} ${n(cy + b)} ${n(cx)} ${n(cy + r)}
    C ${n(cx - a)} ${n(cy + b)} ${n(cx - b)} ${n(cy + a)} ${n(cx - r)} ${n(cy)}
    C ${n(cx - b)} ${n(cy - a)} ${n(cx - a)} ${n(cy - b)} ${n(cx)} ${n(cy - r)} Z`;
}

// Mark centred around (512, 506) in a 1024 box; fits the adaptive safe zone.
const MARK = `
  <g id="readest-mark">
    <ellipse cx="512" cy="742" rx="236" ry="18" fill="#6A2212" opacity="0.34" filter="url(#soft)"/>
    <!-- left page -->
    <path d="M 504 498 C 450 450 362 428 272 450 C 262 452 256 460 256 470 L 256 666 C 256 677 264 685 275 683 C 360 669 446 690 504 735 Z"
          fill="url(#pageL)"/>
    <!-- right page -->
    <path d="M 520 498 C 574 450 662 428 752 450 C 762 452 768 460 768 470 L 768 666 C 768 677 760 685 749 683 C 664 669 578 690 520 735 Z"
          fill="url(#pageR)"/>
    <!-- spine shadow -->
    <path d="M 512 520 L 512 722" stroke="#8E3A22" stroke-opacity="0.20" stroke-width="10" stroke-linecap="round"/>
    <!-- text lines: left page -->
    <g fill="none" stroke="#B9563A" stroke-linecap="round" stroke-width="11" opacity="0.34">
      <path d="M 292 514 C 356 500 420 514 466 541"/>
      <path d="M 292 563 C 356 549 420 563 466 590"/>
      <path d="M 292 612 C 356 598 420 612 466 639"/>
    </g>
    <!-- text lines: right page -->
    <g fill="none" stroke="#9C4429" stroke-linecap="round" stroke-width="11" opacity="0.28">
      <path d="M 732 514 C 668 500 604 514 558 541"/>
      <path d="M 732 563 C 668 549 604 563 558 590"/>
      <path d="M 732 612 C 668 598 604 612 558 639"/>
    </g>
    <!-- gold sparkle (AI) + small paper star -->
    <path d="${sparkle(730, 384, 56)}" fill="url(#gold)"/>
    <path d="${sparkle(664, 300, 22)}" fill="#FFEFCB" opacity="0.95"/>
    <circle cx="790" cy="304" r="6.5" fill="#FFEFCB" opacity="0.8"/>
  </g>
`;

const BACKGROUND = `
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <rect width="1024" height="1024" fill="url(#glow)"/>
  <rect width="1024" height="1024" fill="url(#vignette)"/>
  <!-- faint editorial arc lines -->
  <g fill="none" stroke="#FFE8D2" stroke-opacity="0.07" stroke-width="3">
    <circle cx="512" cy="512" r="452"/>
    <circle cx="512" cy="512" r="392"/>
  </g>
`;

function composeSvg(markScale, { background = true } = {}) {
  // scale around (512, 514)
  const mark = `<g transform="translate(512 514) scale(${markScale}) translate(-512 -514)">${MARK}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
    <defs>${DEFS}</defs>
    ${background ? BACKGROUND : ''}
    ${mark}
  </svg>`;
}

function htmlPage(body, { width, height, bg }) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:${bg};overflow:hidden}
    svg{display:block;width:${width}px;height:${height}px}
  </style></head><body>${body}</body></html>`;
}

function svgDoc(inner, { width = 1024, height = 1024, defs = '' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${width}" height="${height}"><defs>${defs}</defs>${inner}</svg>`;
}

// favicon: rounded tile + mark
const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    ${DEFS}
    <clipPath id="tile"><rect width="1024" height="1024" rx="230"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    ${BACKGROUND}
    <g transform="translate(512 514) scale(1.12) translate(-512 -514)">${MARK}</g>
  </g>
</svg>
`;

// ---------- Splash HTML ----------
function fontDataUri(rel) {
  const file = path.join(root, 'node_modules', rel);
  return `data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}`;
}
const serifFontUri = fontDataUri('@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2');
const manropeFontUri = fontDataUri('@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2');

function splashHtml(dark) {
  const bg = dark ? '#15171A' : PAPER;
  const ink = dark ? '#F1EBE0' : INK;
  const soft = dark ? '#C9C0B1' : '#4C463D';
  const muted = dark ? '#989184' : '#7D7466';
  const line = dark ? 'rgba(241,235,224,0.16)' : 'rgba(34,31,26,0.14)';
  const accent = dark ? '#E08A63' : TERRACOTTA;
  const glow = dark
    ? 'radial-gradient(circle at 50% 40%, rgba(224,138,99,0.10) 0%, rgba(21,23,26,0) 58%)'
    : 'radial-gradient(circle at 50% 38%, rgba(255,253,249,0.9) 0%, rgba(243,238,228,0) 62%)';
  const markSvg = composeSvg(1.02, { background: true });
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    @font-face{font-family:"Instrument Serif";src:url("${serifFontUri}") format("woff2");font-weight:400;font-style:normal}
    @font-face{font-family:"Manrope";src:url("${manropeFontUri}") format("woff2");font-weight:200 800;font-style:normal}
    html,body{margin:0;padding:0;width:2732px;height:2732px;overflow:hidden;background:${bg}}
    .wrap{position:relative;width:2732px;height:2732px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${glow};color:${ink};font-family:"Manrope","Microsoft YaHei",sans-serif}
    .rings{position:absolute;inset:0}
    .badge{width:480px;height:480px;border-radius:112px;overflow:hidden;box-shadow:0 46px 90px rgba(34,20,12,0.28), 0 12px 28px rgba(34,20,12,0.16)}
    .badge svg{display:block;width:480px;height:480px}
    .word{font-family:"Instrument Serif",Georgia,serif;font-size:214px;line-height:1;letter-spacing:-1px;margin-top:92px;color:${ink};white-space:nowrap;text-align:center}
    .word .dot{color:${accent}}
    .rule{display:flex;align-items:center;gap:34px;margin-top:62px;color:${accent}}
    .rule i{display:block;width:170px;height:3px;border-radius:2px;background:${line}}
    .tag{font-family:"Noto Serif SC","Songti SC","SimSun","STSong",serif;font-weight:700;font-size:88px;letter-spacing:16px;margin-top:54px;color:${soft}}
    .sub{font-family:"Manrope","Microsoft YaHei",sans-serif;font-weight:600;font-size:40px;letter-spacing:12px;margin-top:46px;color:${muted}}
  </style></head><body><div class="wrap">
    <svg class="rings" viewBox="0 0 2732 2732" fill="none">
      <circle cx="1366" cy="1290" r="980" stroke="${line}" stroke-width="3"/>
      <circle cx="1366" cy="1290" r="1070" stroke="${line}" stroke-width="2" stroke-dasharray="4 18"/>
      <path d="M 120 2320 C 620 2050 900 2480 1366 2300 C 1830 2120 2140 2470 2612 2230" stroke="${line}" stroke-width="4" stroke-linecap="round"/>
    </svg>
    <div class="badge">${markSvg}</div>
    <div class="word">Read I<span class="dot">.</span>N<span class="dot">.</span>G</div>
    <div class="rule"><i></i><svg width="38" height="38" viewBox="-40 -40 80 80"><path d="${sparkle(0, 0, 34)}" fill="${accent}"/></svg><i></i></div>
    <div class="tag">读懂每一页</div>
    <div class="sub">AI 双语精读 · 阅读科学工作台</div>
  </div></body></html>`;
}

// ---------- Render ----------
async function render(page, html, outPath, { width, height, transparent = false }) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: outPath, omitBackground: transparent, clip: { x: 0, y: 0, width, height } });
  console.log('wrote', path.relative(root, outPath));
}

const browser = await chromium.launch({ executablePath: EDGE, headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  // Full app icon (gradient bg + mark)
  await render(page, htmlPage(composeSvg(1.14), { width: 1024, height: 1024, bg: TERRACOTTA }), path.join(resourcesDir, 'icon.png'), { width: 1024, height: 1024 });
  fs.copyFileSync(path.join(resourcesDir, 'icon.png'), path.join(resourcesDir, 'icon-only.png'));
  // Adaptive foreground: transparent, mark scaled to sit comfortably inside the circular mask
  await render(page, htmlPage(composeSvg(1.24, { background: false }), { width: 1024, height: 1024, bg: 'transparent' }), path.join(resourcesDir, 'icon-foreground.png'), { width: 1024, height: 1024, transparent: true });
  // Adaptive background: gradient only
  await render(page, htmlPage(svgDoc(BACKGROUND, { defs: DEFS }), { width: 1024, height: 1024, bg: TERRACOTTA }), path.join(resourcesDir, 'icon-background.png'), { width: 1024, height: 1024 });
  // Splashes
  await render(page, splashHtml(false), path.join(resourcesDir, 'splash.png'), { width: 2732, height: 2732, bg: PAPER });
  await render(page, splashHtml(true), path.join(resourcesDir, 'splash-dark.png'), { width: 2732, height: 2732, bg: '#15171A' });

  // PWA icons
  const fullSvg = (size, scale) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}"><defs>${DEFS}</defs>${BACKGROUND}<g transform="translate(512 514) scale(${scale}) translate(-512 -514)">${MARK}</g></svg>`;
  await render(page, htmlPage(fullSvg(192, 1.14), { width: 192, height: 192, bg: TERRACOTTA }), path.join(iconsDir, 'icon-192.png'), { width: 192, height: 192 });
  await render(page, htmlPage(fullSvg(512, 1.14), { width: 512, height: 512, bg: TERRACOTTA }), path.join(iconsDir, 'icon-512.png'), { width: 512, height: 512 });
  // Maskable: full-bleed bg, mark kept within central 80% safe circle
  await render(page, htmlPage(fullSvg(512, 1.06), { width: 512, height: 512, bg: TERRACOTTA }), path.join(iconsDir, 'maskable-512.png'), { width: 512, height: 512 });
  // Apple touch icon (opaque)
  await render(page, htmlPage(composeSvg(1.14), { width: 180, height: 180, bg: TERRACOTTA }), path.join(iconsDir, 'apple-touch-icon.png'), { width: 180, height: 180 });

  fs.writeFileSync(path.join(root, 'public', 'favicon.svg'), faviconSvg, 'utf8');
  console.log('wrote public/favicon.svg');
} finally {
  await browser.close();
}
