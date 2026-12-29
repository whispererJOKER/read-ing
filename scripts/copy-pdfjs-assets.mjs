// Copies the bundled PDF.js runtime assets (legacy worker, CMaps, standard fonts) into public/pdfjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(root, 'node_modules', 'pdfjs-dist');
const outRoot = path.join(root, 'public', 'pdfjs');
const pkg = JSON.parse(fs.readFileSync(path.join(srcRoot, 'package.json'), 'utf8'));

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(from, to, files) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(src, dest, files);
    } else {
      fs.copyFileSync(src, dest);
      files.push(path.relative(outRoot, dest).replace(/\\/g, '/'));
    }
  }
}

resetDir(outRoot);
const files = [];
fs.copyFileSync(path.join(srcRoot, 'legacy', 'build', 'pdf.worker.min.mjs'), path.join(outRoot, 'pdf.worker.min.mjs'));
files.push('pdf.worker.min.mjs');
fs.copyFileSync(path.join(srcRoot, 'LICENSE'), path.join(outRoot, 'LICENSE'));
files.push('LICENSE');
copyDir(path.join(srcRoot, 'cmaps'), path.join(outRoot, 'cmaps'), files);
copyDir(path.join(srcRoot, 'standard_fonts'), path.join(outRoot, 'standard_fonts'), files);
files.sort();
fs.writeFileSync(path.join(outRoot, 'manifest.json'), `${JSON.stringify({ version: pkg.version, files }, null, 0)}\n`, 'utf8');
const total = files.reduce((sum, file) => sum + fs.statSync(path.join(outRoot, file)).size, 0);
console.log(`[pdfjs] copied ${files.length} assets (${(total / 1024 / 1024).toFixed(2)} MB) for pdfjs-dist ${pkg.version}`);
