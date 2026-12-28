import JSZip from 'jszip';
import type { BookLanguage, Chapter, ParsedBook } from '../../types';
import { stripHtml } from '../words';
import { buildChapter, extractBlocksFromElement, normalizeWhitespace, type RawBlock } from './html';
import { finalizeParsedBook, titleFromFileName } from './util';

/**
 * EPUB 解析（无 DRM、以重排小说 / 非虚构为主）：
 * 1. JSZip 解包，优先通过 META-INF/container.xml 定位 OPF；
 * 2. 读取 metadata（title / creator / description / language / cover）；
 * 3. 按 spine 顺序遍历 XHTML，抽取块级内容为 Block（p / h1–h6 / li / blockquote / pre / hr / img 等）；
 * 4. 正文与封面图片内联为 data URL；HTML 经 DOMPurify 白名单净化；
 * 5. 目录优先 EPUB3 nav，其次 EPUB2 NCX，用于章节标题；
 * 6. 空章节跳过；无有效章节时抛出中文错误。
 */

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

interface ManifestItem {
  id: string;
  href: string;
  /** 相对 OPF 解析后的 zip 内路径 */
  path: string;
  mediaType: string;
  properties: string;
}

interface TocEntry {
  /** zip 内路径（不含 #fragment） */
  path: string;
  title: string;
}

function epubError(detail: string): Error {
  return new Error(`未能解析该 EPUB：${detail}`);
}

function dirName(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

/** 规范化 zip 内路径：去 query / fragment、URL 解码、折叠 . 与 .. */
function normalizeZipPath(path: string): string {
  let raw = String(path || '').split('#')[0].split('?')[0].replace(/\\/g, '/');
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // 保留原始路径
  }
  const parts: string[] = [];
  for (const segment of raw.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

/** 相对 baseFile 所在目录解析 href，得到 zip 内路径 */
function resolveZipPath(baseFile: string, href: string): string {
  const cleanHref = String(href || '').split('#')[0].split('?')[0];
  if (!cleanHref) return normalizeZipPath(baseFile);
  let decoded = cleanHref;
  try {
    decoded = decodeURIComponent(cleanHref);
  } catch {
    // 保留原始
  }
  if (decoded.startsWith('/')) return normalizeZipPath(decoded);
  const baseDir = dirName(normalizeZipPath(baseFile));
  return normalizeZipPath(baseDir ? `${baseDir}/${decoded}` : decoded);
}

class ZipReader {
  private readonly files = new Map<string, JSZip.JSZipObject>();
  private readonly lowerIndex = new Map<string, string>();

  constructor(zip: JSZip) {
    zip.forEach((relativePath, file) => {
      if (file.dir) return;
      const norm = normalizeZipPath(relativePath);
      if (!norm || this.files.has(norm)) return;
      this.files.set(norm, file);
      const lower = norm.toLowerCase();
      if (!this.lowerIndex.has(lower)) this.lowerIndex.set(lower, norm);
    });
  }

  resolve(path: string): string | null {
    const norm = normalizeZipPath(path);
    if (!norm) return null;
    if (this.files.has(norm)) return norm;
    return this.lowerIndex.get(norm.toLowerCase()) ?? null;
  }

  get(path: string): JSZip.JSZipObject | null {
    const key = this.resolve(path);
    return key ? (this.files.get(key) ?? null) : null;
  }

  async text(path: string): Promise<string | null> {
    const file = this.get(path);
    if (!file) return null;
    try {
      return await file.async('string');
    } catch {
      return null;
    }
  }

  async bytes(path: string): Promise<Uint8Array | null> {
    const file = this.get(path);
    if (!file) return null;
    try {
      return await file.async('uint8array');
    } catch {
      return null;
    }
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

function isImagePath(path: string): boolean {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return ext in IMAGE_MIME_BY_EXT;
}

function mimeFromPath(path: string, hint?: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  if (IMAGE_MIME_BY_EXT[ext]) return IMAGE_MIME_BY_EXT[ext];
  if (hint && hint.toLowerCase().startsWith('image/')) return hint.split(';')[0].trim();
  return 'image/jpeg';
}

async function imageToDataUrl(reader: ZipReader, path: string, mimeHint?: string): Promise<string | null> {
  const resolved = reader.resolve(path);
  if (!resolved) return null;
  const bytes = await reader.bytes(resolved);
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const mime = mimeFromPath(resolved, mimeHint);
  try {
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  } catch {
    return null;
  }
}

function parseXml(text: string, label: string): Document {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(text, 'application/xml');
  } catch {
    throw epubError(`${label}格式错误`);
  }
  const rootName = doc.documentElement?.nodeName?.toLowerCase() ?? '';
  const parserError =
    rootName === 'parsererror' ||
    doc.getElementsByTagName('parsererror').length > 0 ||
    doc.getElementsByTagNameNS('*', 'parsererror').length > 0;
  if (parserError || !doc.documentElement) throw epubError(`${label}格式错误`);
  return doc;
}

function byLocalName(parent: Document | Element, localName: string): Element[] {
  return Array.from(parent.getElementsByTagNameNS('*', localName));
}

function firstText(parent: Document | Element, localName: string): string {
  for (const el of byLocalName(parent, localName)) {
    const text = normalizeWhitespace(el.textContent || '');
    if (text) return text;
  }
  return '';
}

function hasToken(list: string, token: string): boolean {
  return list.split(/\s+/).includes(token);
}

function mapLanguageTag(tag: string): BookLanguage | undefined {
  const t = (tag || '').trim().toLowerCase();
  if (!t) return undefined;
  if (t.startsWith('zh') || t === 'zho' || t === 'chi' || t.includes('chinese')) return 'zh';
  if (t.startsWith('en') || t === 'eng' || t.includes('english')) return 'en';
  return undefined;
}

// ---------------------------------------------------------------------------
// 目录（nav / NCX）
// ---------------------------------------------------------------------------

function extractNavToc(html: string, navPath: string): TocEntry[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const navs = Array.from(doc.querySelectorAll('nav'));
  if (navs.length === 0) return [];
  const tocNav =
    navs.find((nav) => {
      const type = (nav.getAttribute('epub:type') || nav.getAttribute('type') || '').toLowerCase();
      const role = (nav.getAttribute('role') || '').toLowerCase();
      return type.split(/\s+/).includes('toc') || role === 'doc-toc';
    }) ?? navs[0];

  const entries: TocEntry[] = [];
  for (const anchor of Array.from(tocNav.querySelectorAll('a[href]'))) {
    const href = (anchor.getAttribute('href') || '').trim();
    const title = normalizeWhitespace(anchor.textContent || '');
    if (!href || !title) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue; // 外链
    const path = resolveZipPath(navPath, href);
    if (!path) continue;
    entries.push({ path, title });
  }
  return entries;
}

function extractNcxToc(ncxXml: string, ncxPath: string): TocEntry[] {
  const doc = parseXml(ncxXml, '目录（NCX）');
  const entries: TocEntry[] = [];
  for (const point of byLocalName(doc, 'navPoint')) {
    const label = firstText(point, 'text');
    const content = byLocalName(point, 'content')[0];
    const src = content?.getAttribute('src') || '';
    if (!label || !src) continue;
    const path = resolveZipPath(ncxPath, src);
    if (path) entries.push({ path, title: label });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// 封面
// ---------------------------------------------------------------------------

async function coverFromPage(reader: ZipReader, pagePath: string): Promise<string | null> {
  const html = await reader.text(pagePath);
  if (!html) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const img = doc.querySelector('img');
  let src = (img?.getAttribute('src') || '').trim();
  if (!src) {
    const imageEl = doc.querySelector('image');
    if (imageEl) {
      src = (
        imageEl.getAttribute('href') ||
        imageEl.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
        imageEl.getAttribute('xlink:href') ||
        ''
      ).trim();
    }
  }
  if (!src) return null;
  if (/^data:image\//i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) return null;
  return imageToDataUrl(reader, resolveZipPath(pagePath, src));
}

async function extractCover(
  opfDoc: Document,
  manifest: Map<string, ManifestItem>,
  opfPath: string,
  reader: ZipReader,
): Promise<string | undefined> {
  const ordered: ManifestItem[] = [];
  const seen = new Set<string>();
  const add = (item: ManifestItem | undefined): void => {
    if (!item) return;
    const key = `${item.path}|${item.mediaType}`;
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(item);
  };

  // 1) EPUB3：manifest item 带 properties="cover-image"
  for (const item of manifest.values()) {
    if (hasToken(item.properties, 'cover-image')) add(item);
  }
  // 2) EPUB2：<meta name="cover" content="manifest-id">
  for (const meta of byLocalName(opfDoc, 'meta')) {
    if ((meta.getAttribute('name') || '').trim().toLowerCase() === 'cover') {
      const id = (meta.getAttribute('content') || '').trim();
      if (id) add(manifest.get(id));
    }
  }
  // 3) manifest 中 id 或 href 含 cover 的图片
  for (const item of manifest.values()) {
    if (/cover/i.test(item.id) || /cover/i.test(item.href)) {
      if (item.mediaType.toLowerCase().startsWith('image/') || isImagePath(item.path)) add(item);
    }
  }
  // 4) guide <reference type="cover">
  for (const ref of byLocalName(opfDoc, 'reference')) {
    if ((ref.getAttribute('type') || '').trim().toLowerCase() === 'cover') {
      const href = (ref.getAttribute('href') || '').trim();
      if (href) {
        add({
          id: '__guide_cover__',
          href,
          path: resolveZipPath(opfPath, href),
          mediaType: '',
          properties: '',
        });
      }
    }
  }

  for (const item of ordered) {
    const resolved = reader.resolve(item.path);
    if (!resolved) continue;
    const isImage = item.mediaType.toLowerCase().startsWith('image/') || isImagePath(resolved);
    if (isImage) {
      const url = await imageToDataUrl(reader, resolved, item.mediaType);
      if (url) return url;
      continue;
    }
    if (/\.(x?html?|htm)$/i.test(resolved) || item.mediaType.toLowerCase().includes('html')) {
      const url = await coverFromPage(reader, resolved);
      if (url) return url;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// 正文章节
// ---------------------------------------------------------------------------

async function inlineChapterImages(doc: Document, chapterPath: string, reader: ZipReader): Promise<void> {
  const images = Array.from(doc.querySelectorAll('img'));
  for (const img of images) {
    const rawSrc = (img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
    if (!rawSrc) {
      img.remove();
      continue;
    }
    if (/^data:image\//i.test(rawSrc)) {
      img.removeAttribute('srcset');
      img.removeAttribute('data-src');
      continue;
    }
    if (/^https?:\/\//i.test(rawSrc)) {
      img.removeAttribute('srcset');
      img.removeAttribute('data-src');
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(rawSrc)) {
      // cid: / javascript: 等非图片协议
      img.remove();
      continue;
    }
    const targetPath = resolveZipPath(chapterPath, rawSrc);
    const dataUrl = await imageToDataUrl(reader, targetPath);
    if (dataUrl) {
      img.setAttribute('src', dataUrl);
      img.removeAttribute('srcset');
      img.removeAttribute('data-src');
      img.removeAttribute('loading');
      img.removeAttribute('style');
    } else {
      img.remove();
    }
  }
}

async function extractChapterBlocks(html: string, chapterPath: string, reader: ZipReader): Promise<RawBlock[]> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (!doc.body) return [];
  doc.body
    .querySelectorAll('script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,nav')
    .forEach((el) => el.remove());
  await inlineChapterImages(doc, chapterPath, reader);
  return extractBlocksFromElement(doc.body);
}

function compactTitle(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[.,:;!?，。：；！？、·•\-—_"'“”‘’()（）\[\]【】《》〈〉]/g, '');
}

function titlesMatch(a: string, b: string): boolean {
  const ca = compactTitle(a);
  const cb = compactTitle(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  if (ca.length >= 3 && cb.length >= 3 && (ca.startsWith(cb) || cb.startsWith(ca))) return true;
  return false;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

/** 解析 EPUB 二进制数据（便于测试；parseEpub(file) 负责读取 File） */
export async function parseEpubData(data: ArrayBuffer | Uint8Array, fileName = ''): Promise<ParsedBook> {
  if (!data || (data as ArrayBuffer).byteLength === 0) {
    throw epubError('文件内容为空');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw epubError('文件不是有效的 EPUB 压缩包');
  }
  const reader = new ZipReader(zip);

  // 1. container.xml → OPF
  const containerXml = await reader.text('META-INF/container.xml');
  if (!containerXml) throw epubError('缺少 META-INF/container.xml');
  const containerDoc = parseXml(containerXml, '容器描述（container.xml）');
  const rootfile = byLocalName(containerDoc, 'rootfile').find((el) => {
    const type = (el.getAttribute('media-type') || '').toLowerCase();
    return !type || type === 'application/oebps-package+xml';
  }) ?? byLocalName(containerDoc, 'rootfile')[0];
  const opfHref = rootfile?.getAttribute('full-path') || '';
  if (!opfHref) throw epubError('container.xml 中未找到 OPF 路径');
  const opfPath = reader.resolve(opfHref);
  if (!opfPath) throw epubError('未找到内容清单（OPF）');
  const opfXml = await reader.text(opfPath);
  if (!opfXml) throw epubError('内容清单（OPF）为空');
  const opfDoc = parseXml(opfXml, '内容清单（OPF）');

  // 2. metadata
  const metadata = byLocalName(opfDoc, 'metadata')[0] ?? opfDoc.documentElement;
  const metaTitle = firstText(metadata, 'title');
  const creators = byLocalName(metadata, 'creator')
    .map((el) => normalizeWhitespace(el.textContent || ''))
    .filter((name, index, arr) => name && arr.indexOf(name) === index);
  const author = creators.join(', ');
  const rawDescription = byLocalName(metadata, 'description')
    .map((el) => stripHtml(el.textContent || ''))
    .find((text) => text.length > 0) ?? '';
  const description = rawDescription.length > 300 ? `${rawDescription.slice(0, 300)}…` : rawDescription;
  const metaLanguage = mapLanguageTag(firstText(metadata, 'language'));

  // 3. manifest
  const manifest = new Map<string, ManifestItem>();
  for (const el of byLocalName(opfDoc, 'item')) {
    const id = (el.getAttribute('id') || '').trim();
    const href = (el.getAttribute('href') || '').trim();
    if (!id || !href) continue;
    manifest.set(id, {
      id,
      href,
      path: resolveZipPath(opfPath, href),
      mediaType: (el.getAttribute('media-type') || '').trim(),
      properties: (el.getAttribute('properties') || '').trim(),
    });
  }
  if (manifest.size === 0) throw epubError('内容清单（OPF）中没有可用的资源');

  // 4. spine
  const spineEl = byLocalName(opfDoc, 'spine')[0];
  if (!spineEl) throw epubError('未找到正文内容');
  const spineItems: ManifestItem[] = [];
  for (const ref of byLocalName(spineEl, 'itemref')) {
    const idref = (ref.getAttribute('idref') || '').trim();
    const linear = (ref.getAttribute('linear') || 'yes').trim().toLowerCase();
    if (!idref) continue;
    const item = manifest.get(idref);
    if (!item) continue;
    if (linear === 'no') continue;
    const mt = item.mediaType.toLowerCase();
    const isDoc =
      mt === 'application/xhtml+xml' ||
      mt === 'text/html' ||
      mt === 'application/xml' ||
      mt === 'text/xml' ||
      mt === 'text/x-oeb1-document' ||
      mt === '' ||
      /\.(x?html?|htm)$/i.test(item.path);
    if (isDoc && !mt.startsWith('image/')) spineItems.push(item);
  }
  if (spineItems.length === 0) throw epubError('未找到正文内容');

  // 5. 目录：优先 EPUB3 nav，其次 EPUB2 NCX
  let toc: TocEntry[] = [];
  const navItem = Array.from(manifest.values()).find((item) => hasToken(item.properties, 'nav'));
  if (navItem) {
    const navPath = reader.resolve(navItem.path);
    if (navPath) {
      const navHtml = await reader.text(navPath);
      if (navHtml) {
        try {
          toc = extractNavToc(navHtml, navPath);
        } catch {
          toc = [];
        }
      }
    }
  }
  if (toc.length === 0) {
    const tocId = (spineEl.getAttribute('toc') || '').trim();
    const ncxItem =
      (tocId ? manifest.get(tocId) : undefined) ??
      Array.from(manifest.values()).find((item) => /dtbncx/i.test(item.mediaType) || /\.ncx$/i.test(item.path));
    if (ncxItem) {
      const ncxPath = reader.resolve(ncxItem.path);
      if (ncxPath) {
        const ncxXml = await reader.text(ncxPath);
        if (ncxXml) {
          try {
            toc = extractNcxToc(ncxXml, ncxPath);
          } catch {
            toc = [];
          }
        }
      }
    }
  }
  const tocTitleByPath = new Map<string, string>();
  for (const entry of toc) {
    const key = entry.path.toLowerCase();
    if (!tocTitleByPath.has(key)) tocTitleByPath.set(key, entry.title);
  }

  // 6. 封面
  const coverUrl = await extractCover(opfDoc, manifest, opfPath, reader);

  // 7. 逐章抽取
  const chapters: Chapter[] = [];
  for (const item of spineItems) {
    const resolved = reader.resolve(item.path);
    if (!resolved) continue;
    const html = await reader.text(resolved);
    if (!html || !html.trim()) continue;

    let rawBlocks: RawBlock[];
    try {
      rawBlocks = await extractChapterBlocks(html, resolved, reader);
    } catch {
      continue;
    }
    if (rawBlocks.length === 0) continue;

    const tocTitle = tocTitleByPath.get(resolved.toLowerCase()) ?? tocTitleByPath.get(item.path.toLowerCase());

    // 章首标题处理：去掉与章标题重复的首个 heading；无目录标题时用首个 heading 作为章标题
    let title = tocTitle?.trim() || '';
    if (rawBlocks[0]?.type === 'heading') {
      const first = rawBlocks[0];
      if (!title) {
        title = first.text;
        rawBlocks.shift();
      } else if (titlesMatch(first.text, title)) {
        rawBlocks.shift();
      }
    }
    if (rawBlocks.length === 0) continue; // 只有标题没有正文的空章节跳过
    if (!title) title = `第 ${chapters.length + 1} 章`;

    chapters.push(buildChapter(chapters.length, title, rawBlocks));
  }

  if (chapters.length === 0) throw epubError('未找到正文内容');

  const title = metaTitle || titleFromFileName(fileName) || '未命名文档';
  return finalizeParsedBook({
    title,
    author,
    description,
    language: metaLanguage,
    format: 'epub',
    coverUrl,
    chapters,
    sourceFileName: fileName || undefined,
  });
}
