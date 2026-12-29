// Generates PDF fixtures for QA/tests: a 4-page sample (3 text pages + 1 scanned image page), an encrypted PDF and a corrupt PDF.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'tests', 'fixtures');
fs.mkdirSync(outDir, { recursive: true });

const esc = (text) => String(text).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function buildPdf(objects, trailerExtra = '') {
  const chunks = [];
  let offset = 0;
  const push = (value) => {
    const buf = Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1');
    chunks.push(buf);
    offset += buf.length;
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(offset);
    push(`${index + 1} 0 obj\n`);
    push(body);
    push('\nendobj\n');
  });
  const xref = offset;
  let table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) table += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailerExtra}>>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

function streamObject(dict, data) {
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data, 'latin1');
  return Buffer.concat([
    Buffer.from(`<< ${dict} /Length ${payload.length} >>\nstream\n`, 'latin1'),
    payload,
    Buffer.from('\nendstream', 'latin1'),
  ]);
}

function textPageContent(pageNo, heading, lines, accent) {
  const ops = [
    '0.98 0.96 0.92 rg 0 0 595 842 re f',
    `${accent} rg 50 742 495 14 re f`,
    `BT /F1 26 Tf 0.16 0.14 0.12 rg 50 770 Td (${esc(heading)}) Tj ET`,
    `BT /F1 15 Tf 50 700 Td 22 TL`,
    ...lines.map((line) => `(${esc(line)}) Tj T*`),
    'ET',
    `${accent} rg 50 340 180 180 re f`,
    '1 1 1 rg 80 370 120 120 re f',
    `${accent} rg 95 385 90 90 re f`,
    `BT /F1 190 Tf 0.16 0.14 0.12 rg 380 80 Td (${pageNo}) Tj ET`,
    `BT /F1 12 Tf 0.45 0.42 0.38 rg 50 40 Td (The Lantern Library - PDF fixture - page ${pageNo} of 4) Tj ET`,
  ];
  return ops.join('\n');
}

const jpegPath = path.join(outDir, 'scan-page.jpg');
const jpeg = fs.existsSync(jpegPath) ? fs.readFileSync(jpegPath) : null;

const pageTexts = [
  [
    'The Lantern Library',
    'The lantern in the upper window of the Marrowby Free Library',
    'was lit only when the tide came in after dark.',
    '',
    'This PDF fixture is used by Read I.N.G QA to verify local import,',
    'canvas page rendering, page navigation, zoom and resume.',
  ],
  [
    'A Catalogue of Rain',
    '',
    'The stairwell smelled of wet wool, salt, and old paper.',
    'Every book that came back with the tide had a card here.',
  ],
  [
    'The Silent Reading Room',
    '',
    'Nell read the first line aloud, her voice unsteady:',
    'Marrowby harbor. Spring tides. For my daughter.',
  ],
];

const objects = [];
objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
objects[1] = '<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R 9 0 R] /Count 4 >>';
for (let i = 0; i < 3; i += 1) {
  objects[2 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 11 0 R >> >> /Contents ${4 + i * 2} 0 R >>`;
  const accents = ['0.72 0.33 0.18', '0.35 0.45 0.39', '0.14 0.21 0.29'];
  objects[3 + i * 2] = streamObject('', textPageContent(i + 1, pageTexts[i][0], pageTexts[i].slice(1), accents[i]));
}
// Indexes 8 (page 4) and 9 (content) correspond to object numbers 9 and 10.
objects[8] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 12 0 R >> >> /Contents 10 0 R >>';
objects[9] = streamObject('', 'q 595 0 0 842 0 0 cm /Im1 Do Q');
objects[10] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
objects[11] = jpeg
  ? streamObject('/Type /XObject /Subtype /Image /Width 800 /Height 1000 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg)
  : streamObject('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8', Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0]));

objects[12] = '<< /Title (The Lantern Library PDF Fixture) /Author (Read I.N.G QA) /Producer (Read I.N.G fixture generator) >>';
const sample = buildPdf(objects, '/Info 13 0 R ');
fs.writeFileSync(path.join(outDir, 'sample-multipage.pdf'), sample);
fs.writeFileSync(path.join(outDir, 'corrupt.pdf'), Buffer.from('%PDF-1.4\nthis file is truncated and has no valid objects or xref\n', 'latin1'));

// Encrypted fixture: minimal PDF whose trailer references a Standard security handler; PDF.js raises PasswordException.
const encObjects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  streamObject('', 'BT /F1 24 Tf 72 720 Td (Secret page) Tj ET'),
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  '<< /Filter /Standard /V 1 /R 2 /O <0102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F20> /U <A1A2A3A4A5A6A7A8A9AAABACADAEAFB0B1B2B3B4B5B6B7B8B9BABBBCBDBEBFC0> /P -4 >>',
];
const encrypted = buildPdf(encObjects, '/Encrypt 6 0 R /ID [<0102030405060708090A0B0C0D0E0F10> <0102030405060708090A0B0C0D0E0F10>] ');
fs.writeFileSync(path.join(outDir, 'encrypted.pdf'), encrypted);
console.log(`[pdf-fixture] sample-multipage.pdf ${sample.length} bytes | encrypted.pdf ${encrypted.length} bytes | scan jpeg ${jpeg ? jpeg.length : 'missing'}`);
