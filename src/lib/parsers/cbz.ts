import JSZip from 'jszip';
import type { Chapter, ParsedBook } from '../../types';
import { buildChapter } from './html';
import { finalizeParsedBook, titleFromFileName } from './util';

export const CBZ_MAX_PAGES = 200;
export const CBZ_MAX_TOTAL_BYTES = 80 * 1024 * 1024;

const IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

function imageMime(path: string): string | null {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_MIME[ext] ?? null;
}

function isIgnoredPath(path: string): boolean {
  const parts = path.replace(/\\/g, '/').split('/');
  if (parts.some((part) => part.toLowerCase() === '__macosx')) return true;
  const base = parts[parts.length - 1] || '';
  return base.startsWith('.');
}

function naturalCompare(a: string, b: string): number {
  const chunksA = a.toLowerCase().match(/\d+|\D+/g) ?? [];
  const chunksB = b.toLowerCase().match(/\d+|\D+/g) ?? [];
  const length = Math.min(chunksA.length, chunksB.length);
  for (let i = 0; i < length; i += 1) {
    const x = chunksA[i];
    const y = chunksB[i];
    if (x === y) continue;
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
      if (x.length !== y.length) return x.length - y.length;
    } else {
      return x < y ? -1 : 1;
    }
  }
  if (chunksA.length !== chunksB.length) return chunksA.length - chunksB.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(binary);
}

/** 解析 CBZ 漫画压缩包：图片按自然顺序排序，每页成为一章（image block） */
export async function parseCbzData(data: ArrayBuffer | Uint8Array, fileName = ''): Promise<ParsedBook> {
  if (!data || (data as ArrayBuffer).byteLength === 0) throw new Error('未能解析该 CBZ：文件内容为空');

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error('未能解析该 CBZ：不是有效的 CBZ 压缩包');
  }

  const images: Array<{ path: string; file: JSZip.JSZipObject }> = [];
  zip.forEach((relativePath, file) => {
    if (file.dir || isIgnoredPath(relativePath)) return;
    if (!imageMime(relativePath)) return;
    images.push({ path: relativePath, file });
  });
  if (images.length === 0) throw new Error('未能解析该 CBZ：未找到图片页面');
  images.sort((a, b) => naturalCompare(a.path, b.path));
  if (images.length > CBZ_MAX_PAGES) {
    throw new Error(`未能解析该 CBZ：图片页数超过上限（最多 ${CBZ_MAX_PAGES} 页）`);
  }

  const chapters: Chapter[] = [];
  const dataUrls: string[] = [];
  let totalBytes = 0;
  for (const image of images) {
    let bytes: Uint8Array;
    try {
      bytes = await image.file.async('uint8array');
    } catch {
      continue;
    }
    if (bytes.byteLength === 0) continue;
    totalBytes += bytes.byteLength;
    if (totalBytes > CBZ_MAX_TOTAL_BYTES) {
      throw new Error(`未能解析该 CBZ：图片总大小超过上限（最多 ${CBZ_MAX_TOTAL_BYTES / (1024 * 1024)} MB）`);
    }
    const mime = imageMime(image.path)!;
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
    dataUrls.push(dataUrl);
    const page = chapters.length + 1;
    chapters.push(
      buildChapter(chapters.length, `第 ${page} 页`, [
        { type: 'image', html: `<img src="${dataUrl}" alt="第 ${page} 页" />`, text: '', words: 0 },
      ]),
    );
  }
  if (chapters.length === 0) throw new Error('未能解析该 CBZ：未找到图片页面');

  return finalizeParsedBook({
    title: titleFromFileName(fileName) || '未命名漫画',
    author: '',
    description: `CBZ 漫画，共 ${chapters.length} 页`,
    language: 'zh',
    format: 'cbz',
    coverUrl: dataUrls[0],
    chapters,
    sourceFileName: fileName || undefined,
  });
}
