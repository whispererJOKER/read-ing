// 生成原创无 DRM MOBI 6 测试夹具（CC0-1.0），用于单元测试与 Edge QA。
// 内容、插图与结构均为本项目原创，不包含任何第三方书籍文本或第三方解析器代码。
// 用法：node scripts/generate-mobi-fixtures.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = path.join(root, 'tests', 'fixtures');
fs.mkdirSync(fixturesDir, { recursive: true });

// ---------------------------------------------------------------------------
// 原创 PNG 插图（纯色渐变，无外部资源）
// ---------------------------------------------------------------------------
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makePng(width, height, pixelFn) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let p = 0;
  for (let y = 0; y < height; y += 1) {
    raw[p++] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixelFn(x, y, width, height);
      raw[p++] = r;
      raw[p++] = g;
      raw[p++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// PalmDOC LZ77 压缩（压缩类型 2）
// 说明：0x00、0x01-0x08、0x09-0x7F、0x80-0xBF（长度/距离回指）、0xC0-0xFF。
// 需保留原始字节的高位字节（如 UTF-8 多字节、cp1252 重音）通过 0x01-0x08 原样复制。
// ---------------------------------------------------------------------------
function palmDocCompress(input) {
  const out = [];
  const literalRun = [];
  const flushLiterals = () => {
    let i = 0;
    while (i < literalRun.length) {
      const n = Math.min(8, literalRun.length - i);
      out.push(n);
      for (let k = 0; k < n; k += 1) out.push(literalRun[i + k]);
      i += n;
    }
    literalRun.length = 0;
  };
  const canLiteralDirect = (b) => b >= 0x09 && b <= 0x7f;
  const pushLiteral = (b) => {
    if (canLiteralDirect(b)) {
      flushLiterals();
      out.push(b);
    } else {
      literalRun.push(b);
    }
  };
  // 距离 ≤ 2047，长度 3..10
  const table = new Map();
  let i = 0;
  while (i < input.length) {
    let bestLen = 0;
    let bestDist = 0;
    if (i + 2 < input.length) {
      const key = (input[i] << 16) | (input[i + 1] << 8) | input[i + 2];
      const positions = table.get(key) || [];
      for (let k = positions.length - 1; k >= 0; k -= 1) {
        const prev = positions[k];
        const dist = i - prev;
        if (dist > 2047) break;
        if (dist <= 0) continue;
        let len = 0;
        while (len < 10 && i + len < input.length && input[prev + len] === input[i + len]) len += 1;
        if (len > bestLen) {
          bestLen = len;
          bestDist = dist;
          if (len === 10) break;
        }
      }
    }
    if (bestLen >= 3 && bestDist >= 1 && bestDist <= 2047) {
      flushLiterals();
      const code = 0x8000 | ((bestDist & 0x7ff) << 3) | (bestLen - 3);
      out.push((code >> 8) & 0xff, code & 0xff);
      const end = i + bestLen;
      for (let p = i; p < end; p += 1) {
        if (p + 2 < input.length) {
          const key = (input[p] << 16) | (input[p + 1] << 8) | input[p + 2];
          const arr = table.get(key) || [];
          arr.push(p);
          if (arr.length > 16) arr.shift();
          table.set(key, arr);
        }
      }
      i = end;
    } else {
      pushLiteral(input[i]);
      if (i + 2 < input.length) {
        const key = (input[i] << 16) | (input[i + 1] << 8) | input[i + 2];
        const arr = table.get(key) || [];
        arr.push(i);
        if (arr.length > 16) arr.shift();
        table.set(key, arr);
      }
      i += 1;
    }
  }
  flushLiterals();
  return Buffer.from(out);
}

function palmDocDecompressCheck(input, expected) {
  const out = [];
  for (let i = 0; i < input.length; i += 1) {
    const b = input[i];
    if (b === 0) out.push(0);
    else if (b <= 8) {
      for (let k = 1; k <= b; k += 1) out.push(input[i + k]);
      i += b;
    } else if (b <= 0x7f) out.push(b);
    else if (b <= 0xbf) {
      const pair = (b << 8) | input[i + 1];
      i += 1;
      const dist = (pair & 0x3fff) >> 3;
      const len = (pair & 7) + 3;
      if (dist < 1 || dist > out.length) throw new Error('fixture compressor produced invalid backref');
      for (let k = 0; k < len; k += 1) out.push(out[out.length - dist]);
    } else {
      out.push(32, b ^ 0x80);
    }
  }
  const result = Buffer.from(out);
  if (!result.equals(expected)) throw new Error('fixture compressor round-trip mismatch');
  return result;
}

// ---------------------------------------------------------------------------
// 变长整数（高位移位：最后一个字节最高位为 1）
// ---------------------------------------------------------------------------
function varLen(value) {
  const bytes = [value & 0x7f];
  let v = Math.floor(value / 128);
  while (v > 0) {
    bytes.unshift(v & 0x7f);
    v = Math.floor(v / 128);
  }
  bytes[bytes.length - 1] |= 0x80;
  return Buffer.from(bytes);
}

// ---------------------------------------------------------------------------
// NCX（INDX/TAGX/CNCX）— 仅生成标签/偏移/长度/层级（标签 1..4）
// ---------------------------------------------------------------------------
function buildNcx(entries) {
  const labels = entries.map((e) => Buffer.from(e.label, 'utf8'));
  const labelOffsets = [];
  const cncxParts = [];
  let cncxLength = 0;
  for (const label of labels) {
    labelOffsets.push(cncxLength);
    const lenBytes = varLen(label.length);
    cncxParts.push(lenBytes, label);
    cncxLength += lenBytes.length + label.length;
  }
  // TAGX: 标签 1 偏移、2 长度、3 标签索引、4 层级，末尾控制字节分隔标签
  const tagTable = [
    [1, 1, 1, 0],
    [2, 1, 2, 0],
    [3, 1, 4, 0],
    [4, 1, 8, 0],
    [0, 0, 0, 1],
  ];
  const tagx = Buffer.alloc(12 + tagTable.length * 4);
  tagx.write('TAGX', 0, 'ascii');
  tagx.writeUInt32BE(tagx.length, 4);
  tagx.writeUInt32BE(1, 8);
  tagTable.forEach((row, idx) => {
    for (let k = 0; k < 4; k += 1) tagx[12 + idx * 4 + k] = row[k];
  });

  const entryBuffers = [];
  const offsets = [];
  let cursor = 192;
  entries.forEach((entry, idx) => {
    const name = Buffer.from(idx.toString(16).padStart(2, '0'), 'ascii');
    const parts = [Buffer.from([name.length]), name, Buffer.from([0x0f])];
    parts.push(varLen(entry.offset), varLen(entry.length), varLen(labelOffsets[idx]), varLen(entry.level || 0));
    const buf = Buffer.concat(parts);
    offsets.push(cursor);
    entryBuffers.push(buf);
    cursor += buf.length;
  });
  let entryData = Buffer.concat(entryBuffers);
  if (entryData.length % 2 === 1) entryData = Buffer.concat([entryData, Buffer.alloc(1)]);
  const idxt = 192 + entryData.length;
  const subHeader = Buffer.alloc(192);
  subHeader.write('INDX', 0, 'ascii');
  subHeader.writeUInt32BE(192, 4);
  subHeader.writeUInt32BE(idxt, 20);
  subHeader.writeUInt32BE(entries.length, 24);
  subHeader.writeUInt32BE(0xffffffff, 28);
  subHeader.writeUInt32BE(0xffffffff, 32);
  const idxtBuf = Buffer.alloc(4 + offsets.length * 2 + (offsets.length % 2));
  idxtBuf.write('IDXT', 0, 'ascii');
  offsets.forEach((off, idx) => idxtBuf.writeUInt16BE(off, 4 + idx * 2));
  const subRecord = Buffer.concat([subHeader, entryData, idxtBuf]);

  const mainLen = 192;
  const main = Buffer.alloc(240);
  main.write('INDX', 0, 'ascii');
  main.writeUInt32BE(mainLen, 4);
  main.writeUInt32BE(0, 8);
  main.writeUInt32BE(232, 20);
  main.writeUInt32BE(1, 24);
  main.writeUInt32BE(65001, 28);
  main.writeUInt32BE(0xffffffff, 32);
  main.writeUInt32BE(entries.length, 36);
  main.writeUInt32BE(0, 40);
  main.writeUInt32BE(0, 44);
  main.writeUInt32BE(0, 48);
  main.writeUInt32BE(1, 52);
  tagx.copy(main, 192);

  const cncx = Buffer.concat(cncxParts);
  return { main, subRecord, cncx };
}

// ---------------------------------------------------------------------------
// EXTH 元数据
// ---------------------------------------------------------------------------
function buildExth(records) {
  const parts = [];
  for (const [type, data] of records) {
    const value = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const head = Buffer.alloc(8);
    head.writeUInt32BE(type, 0);
    head.writeUInt32BE(8 + value.length, 4);
    parts.push(head, value);
  }
  const body = Buffer.concat(parts);
  const total = 12 + body.length;
  const head = Buffer.alloc(12);
  head.write('EXTH', 0, 'ascii');
  head.writeUInt32BE(total, 4);
  head.writeUInt32BE(records.length, 8);
  return Buffer.concat([head, body]);
}

function uint32Data(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n, 0);
  return b;
}

// ---------------------------------------------------------------------------
// MOBI 6 文件组装
// ---------------------------------------------------------------------------
function buildMobi(spec) {
  const {
    name = 'Original_MOBI',
    encoding = 65001,
    compression = 2,
    locale = 0x0409,
    exth = [],
    html,
    chapters = null, // [{label, marker}] → 生成 NCX
    images = [],
    coverOffset = 0,
    version = 6,
  } = spec;
  const encoder = (text) => {
    if (typeof html !== 'string') throw new Error('html must be string');
    if (encoding === 65001) return Buffer.from(text, 'utf8');
    // windows-1252：仅覆盖样本使用的 Latin-1 与常见排印字符
    const map = {
      '—': 0x97, '’': 0x92, '‘': 0x91, '“': 0x93, '”': 0x94, '…': 0x85, '•': 0x95,
    };
    const bytes = [];
    for (const ch of text) {
      if (ch in map) bytes.push(map[ch]);
      else {
        const code = ch.codePointAt(0);
        if (code > 0xff) throw new Error(`character not encodable in cp1252 fixture: ${ch}`);
        bytes.push(code);
      }
    }
    return Buffer.from(bytes);
  };
  const raw = encoder(html);
  const recordSize = 4096;
  const textRecords = [];
  for (let off = 0; off < raw.length; off += recordSize) {
    const chunk = raw.subarray(off, off + recordSize);
    if (compression === 2) {
      const packed = palmDocCompress(chunk);
      palmDocDecompressCheck(packed, chunk);
      textRecords.push(packed);
    } else if (compression === 1) {
      textRecords.push(Buffer.from(chunk));
    } else {
      throw new Error('fixture only supports compression 1 or 2');
    }
  }
  if (textRecords.length === 0) textRecords.push(Buffer.alloc(0));

  let ncxRecords = [];
  let indxIndex = 0xffffffff;
  if (chapters && chapters.length > 0) {
    const entries = chapters.map((c) => {
      const marker = c.marker || `<h1 id="${c.id}">`;
      const charIdx = html.indexOf(marker);
      if (charIdx < 0) throw new Error(`chapter marker not found: ${marker}`);
      const offset = encoder(html.slice(0, charIdx)).length;
      return { label: c.label, offset, level: c.level || 0 };
    });
    entries.sort((a, b) => a.offset - b.offset);
    for (let i = 0; i < entries.length; i += 1) {
      const next = i + 1 < entries.length ? entries[i + 1].offset : raw.length;
      entries[i].length = next - entries[i].offset;
    }
    const ncx = buildNcx(entries);
    ncxRecords = [ncx.main, ncx.subRecord, ncx.cncx];
  }

  const firstNonBookIndex = 1 + textRecords.length;
  const firstImageIndex = firstNonBookIndex + ncxRecords.length;
  if (ncxRecords.length > 0) indxIndex = firstNonBookIndex;
  const totalRecords = 1 + textRecords.length + ncxRecords.length + images.length;

  const fullName = encoder(spec.fullName || spec.title || 'Original MOBI');
  const exthBuf = buildExth([
    ...(spec.title ? [[503, encoder(spec.title)]] : []),
    ...(spec.author ? [[100, encoder(spec.author)]] : []),
    ...(spec.description ? [[103, encoder(spec.description)]] : []),
    ...(spec.language ? [[524, encoder(spec.language)]] : []),
    ...(spec.subjects || []).map((s) => [105, encoder(s)]),
    ...(images.length > 0 && coverOffset !== null ? [[201, uint32Data(coverOffset)]] : []),
    ...exth,
  ]);
  const exthFlags = 0x40;
  const headerLen = 232;
  const exthStart = 16 + headerLen;
  const titleOffset = exthStart + exthBuf.length;
  const record0Len = titleOffset + fullName.length;
  const record0 = Buffer.alloc(record0Len);
  record0.writeUInt16BE(compression, 0);
  record0.writeUInt16BE(0, 2);
  record0.writeUInt32BE(raw.length, 4);
  record0.writeUInt16BE(textRecords.length, 8);
  record0.writeUInt16BE(recordSize, 10);
  record0.writeUInt16BE(0, 12);
  record0.writeUInt16BE(0, 14);
  record0.write('MOBI', 16, 'ascii');
  record0.writeUInt32BE(headerLen, 20);
  record0.writeUInt32BE(2, 24);
  record0.writeUInt32BE(encoding, 28);
  record0.writeUInt32BE(0x12345678, 32);
  record0.writeUInt32BE(version, 36);
  record0.writeUInt32BE(firstNonBookIndex, 0x50);
  record0.writeUInt32BE(titleOffset, 0x54);
  record0.writeUInt32BE(fullName.length, 0x58);
  record0.writeUInt32BE(locale, 0x5c);
  record0.writeUInt32BE(6, 0x68);
  record0.writeUInt32BE(images.length > 0 ? firstImageIndex : 0xffffffff, 0x6c);
  record0.writeUInt32BE(0, 0x70);
  record0.writeUInt32BE(0, 0x74);
  record0.writeUInt32BE(0, 0x78);
  record0.writeUInt32BE(0, 0x7c);
  record0.writeUInt32BE(exthFlags, 0x80);
  record0.writeUInt32BE(0xffffffff, 0xa4);
  record0.writeUInt32BE(0xffffffff, 0xa8); // DRM offset：无 DRM
  record0.writeUInt32BE(0, 0xac); // DRM count
  record0.writeUInt32BE(0, 0xb0); // DRM size
  record0.writeUInt32BE(0, 0xb4); // DRM flags
  record0.writeUInt32BE(0, 0xf0); // trailing flags：无尾部附加数据
  record0.writeUInt32BE(indxIndex, 0xf4);
  exthBuf.copy(record0, exthStart);
  fullName.copy(record0, titleOffset);

  const records = [record0, ...textRecords, ...ncxRecords, ...images];
  if (records.length !== totalRecords) throw new Error('record count mismatch');

  const headerSize = 78 + records.length * 8 + 2;
  const pdb = Buffer.alloc(78);
  Buffer.from(name, 'ascii').copy(pdb, 0, 0, 31);
  pdb.writeUInt16BE(0, 32);
  pdb.writeUInt16BE(0, 34);
  const now = 0x7a000000; // 固定时间戳，保证夹具可复现
  pdb.writeUInt32BE(now, 36);
  pdb.writeUInt32BE(now, 40);
  pdb.writeUInt32BE(now, 44);
  pdb.writeUInt32BE(0, 48);
  pdb.writeUInt32BE(0, 52);
  pdb.writeUInt32BE(0, 56);
  pdb.write('BOOK', 60, 'ascii');
  pdb.write('MOBI', 64, 'ascii');
  pdb.writeUInt32BE(1, 68);
  pdb.writeUInt32BE(0, 72);
  pdb.writeUInt16BE(records.length, 76);
  const table = Buffer.alloc(records.length * 8 + 2);
  let off = headerSize;
  records.forEach((rec, idx) => {
    table.writeUInt32BE(off, idx * 8);
    table[idx * 8 + 4] = idx % 2 === 0 ? 0x50 : 0; // attributes + unique id
    table[idx * 8 + 5] = 0;
    table[idx * 8 + 6] = 0;
    table[idx * 8 + 7] = idx & 0xff;
    off += rec.length;
  });
  const result = Buffer.concat([pdb, table, ...records]);
  return result;
}

// ---------------------------------------------------------------------------
// 夹具内容（原创）
// ---------------------------------------------------------------------------
const coverPng = makePng(16, 10, (x, y, w, h) => [
  24 + Math.round((x / (w - 1)) * 80),
  70 + Math.round((y / (h - 1)) * 90),
  120 + Math.round(((x + y) / (w + h - 2)) * 60),
]);
const inlinePng = makePng(12, 8, (x, y) => (x + y) % 2 === 0 ? [226, 168, 92] : [65, 96, 128]);
const invalidSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

const zhHtml = `<!doctype html><html><head><title>墨色灯塔</title><style>body{background:url(javascript:alert(1))}</style></head><body>
<mbp:pagebreak/>
<h1 id="ch1">第一章 潮声</h1>
<p>港口起雾的清晨，林澈把旧灯塔的钥匙放进外套口袋。The harbour was quiet, and the signal lamp was still warm.</p>
<p>她记得父亲说过：<i>“灯不是为了照亮海，而是为了让归来的人认得岸。”</i> 这句话被刻在<strong>潮汐表</strong>的扉页上。</p>
<blockquote>潮水退去以后，礁石上留下了一行小字：阅读是缓慢的靠岸。</blockquote>
<ul><li>第一盏灯：铜制灯座</li><li>第二盏灯：玻璃透镜</li></ul>
<figure><img recindex="00002" alt="原创插图：灯塔与海面" /><figcaption>原创插图：夜色中的灯塔</figcaption></figure>
<p>安全边界测试：<script>window.__mobiPwned = 'script'</script><img src="https://example.invalid/tracker.png" alt="远程图片"><img src="x" onerror="window.__mobiPwned='onerror'" alt="事件图片"><a href="javascript:alert(1)">危险链接</a><span onclick="window.__mobiPwned='click'">可点击文字</span>仍然正常显示。</p>
<mbp:pagebreak/>
<h1 id="ch2">第二章 灯芯</h1>
<p>傍晚，灯塔重新亮起。她在登记簿上写下日期，并把那枚生锈的钥匙挂在门后。The lantern turned slowly, casting a long amber line across the water.</p>
<p>“明天涨潮之前，我们再去一次防波堤。”她说。窗外传来汽笛声，像一封迟到的信。</p>
<img recindex="00003" alt="损坏的第三方图片记录" />
<p>本章插图记录不是受支持的位图格式，应当被安全忽略，而不是执行或显示为可执行内容。</p>
<p><a href="https://example.invalid/reading-notes">外部阅读笔记链接（不会自动访问）</a></p>
</body></html>`;

const zhMobi = buildMobi({
  name: 'Ink_Lighthouse',
  fullName: '墨色灯塔：MOBI 原创样本',
  title: '墨色灯塔：MOBI 原创样本',
  author: '林澈',
  description: '原创无 DRM MOBI 6 样本（PalmDOC 压缩、UTF-8、NCX 目录、封面与内嵌插图）。',
  language: 'zh',
  subjects: ['原创测试样本', 'MOBI 6'],
  encoding: 65001,
  compression: 2,
  locale: 0x0804,
  html: zhHtml,
  chapters: [
    { id: 'ch1', label: '第一章 潮声' },
    { id: 'ch2', label: '第二章 灯芯' },
  ],
  images: [coverPng, inlinePng, invalidSvg],
  coverOffset: 0,
});

const frHtml = `<!doctype html><html><head><title>Café by the Harbour</title></head><body>
<h1>Chapitre I — Le café</h1>
<p>Renée ouvre le café à sept heures. La mer est calme et le phare brille encore.</p>
<p>Elle note : « Un livre, une tasse, et le jour commence. »</p>
<h1>Chapitre II — La mer</h1>
<p>À midi, le vent tourne. Les pêcheurs rentrent au port avec des paniers pleins.</p>
<p>Renée ferme le livre et regarde l’horizon.</p>
</body></html>`;

const frMobi = buildMobi({
  name: 'Cafe_Harbour',
  fullName: 'Café by the Harbour',
  title: 'Café by the Harbour',
  author: 'Renée Aubert',
  description: 'Original public-domain-style fixture encoded in Windows-1252, with accented metadata and text.',
  language: 'fr',
  encoding: 1252,
  compression: 2,
  locale: 0x040c,
  html: frHtml,
  chapters: null,
  images: [],
});

const rawHtml = `<!doctype html><html><head><title>Plain Signal</title></head><body>
<h1>First Light</h1>
<p>This original fixture uses uncompressed PalmDOC text records. It checks the simplest valid path.</p>
<h1>Second Light</h1>
<p>The second chapter confirms that headings can still be used as chapters without an NCX index.</p>
</body></html>`;
const rawMobi = buildMobi({
  name: 'Plain_Signal',
  fullName: 'Plain Signal',
  title: 'Plain Signal',
  author: 'Read I.N.G Fixtures',
  description: 'Original uncompressed MOBI 6 fixture.',
  language: 'en',
  encoding: 65001,
  compression: 1,
  html: rawHtml,
  chapters: null,
  images: [],
});

// KF8 头（version 8）拒绝夹具：仅用于验证明确拒绝，不是可读 KF8 样本
const kf8Reject = buildMobi({
  name: 'KF8_Reject',
  fullName: 'KF8 rejection fixture',
  title: 'KF8 rejection fixture',
  author: 'Read I.N.G Fixtures',
  description: 'Header version 8 fixture used to verify explicit KF8/AZW3 rejection.',
  language: 'en',
  encoding: 65001,
  compression: 2,
  version: 8,
  html: rawHtml,
  chapters: null,
  images: [],
});

const outputs = [
  ['sample-original-zh.mobi', zhMobi],
  ['sample-original-cp1252.mobi', frMobi],
  ['sample-original-raw.mobi', rawMobi],
  ['sample-kf8-reject.azw3', kf8Reject],
];
const manifest = [];
for (const [file, bytes] of outputs) {
  const full = path.join(fixturesDir, file);
  fs.writeFileSync(full, bytes);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  manifest.push({ file, bytes: bytes.length, sha256 });
  console.log(`${file}: ${bytes.length} bytes, sha256 ${sha256}`);
}
fs.writeFileSync(
  path.join(fixturesDir, 'mobi-fixtures.json'),
  `${JSON.stringify({ license: 'CC0-1.0', origin: 'Original content and structure generated by scripts/generate-mobi-fixtures.mjs', files: manifest }, null, 2)}\n`,
);
