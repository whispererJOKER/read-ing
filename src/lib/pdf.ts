import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { ParsedBook } from '../types';
import { detectLanguage } from './words';
import { coverStyleFromTitle, finalizeParsedBook, titleFromFileName } from './parsers/util';

/** PDF.js（Apache-2.0）封装：导入校验/元数据/封面 + 阅读器按页渲染。 */

export interface PdfImportResult {
  parsed: ParsedBook;
  data: Uint8Array;
}

/** 将 public/pdfjs 下的静态资源解析为可离线访问的 URL（兼容子路径部署与 Capacitor） */
export function pdfAssetUrl(relativePath: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '/');
  const path = `${base}${relativePath.replace(/^\/+/, '')}`;
  const origin = typeof window !== 'undefined' && window.location ? window.location.href : 'http://localhost/';
  return new URL(path, origin).href;
}

/** 将 PDF.js 导入/打开异常转为可读中文 */
export function describePdfError(err: unknown): string {
  const name = err && typeof err === 'object' ? String((err as { name?: string }).name ?? '') : '';
  if (err instanceof Error && err.message.startsWith('未能解析该 PDF')) return err.message;
  if (name === 'PasswordException') return '未能解析该 PDF：文件已加密，需要密码才能打开';
  if (name === 'InvalidPDFException') return '未能解析该 PDF：文件已损坏或不是有效的 PDF';
  if (name === 'MissingPDFException' || name === 'UnexpectedResponseException') {
    return '未能解析该 PDF：文件内容缺失或无法读取';
  }
  if (name === 'RenderingCancelledException') return '渲染已取消';
  return '未能解析该 PDF：文件已损坏或格式不受支持';
}

type PdfJsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjsPromise: Promise<PdfJsModule> | null = null;

export function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs')
      .then((mod) => {
        if (typeof window !== 'undefined' && typeof document !== 'undefined') {
          mod.GlobalWorkerOptions.workerSrc = pdfAssetUrl('pdfjs/pdf.worker.min.mjs');
        } else {
          // Node（单测）：指向本地 worker 文件，由 PDF.js 以 fake worker 方式加载
          mod.GlobalWorkerOptions.workerSrc = new URL(
            '../../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs',
            import.meta.url,
          ).href;
        }
        return mod;
      })
      .catch((err) => {
        pdfjsPromise = null;
        throw err;
      });
  }
  return pdfjsPromise;
}

/** 打开 PDF 文档（不加载外部链接/脚本：isEvalSupported=false，仅解析文档本体） */
export async function openPdfDocument(data: Uint8Array | ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const task = pdfjs.getDocument({
    // PDF.js 会把传入的缓冲区转移给 worker（原缓冲区被 detach），这里传副本以保留原始字节
    data: bytes.slice(),
    isEvalSupported: false,
    verbosity: 0,
    cMapUrl: pdfAssetUrl('pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: pdfAssetUrl('pdfjs/standard_fonts/'),
  });
  return task.promise;
}

async function readFileAsBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      // fall through to FileReader
    }
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('读取文件失败，请重试。'));
    reader.readAsArrayBuffer(file);
  });
  return new Uint8Array(buffer);
}

async function renderPdfCover(page: PDFPageProxy): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.5, 300 / baseViewport.width);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return undefined;
  }
  try {
    const task = page.render({ canvasContext: ctx, viewport });
    await task.promise;
    const url = canvas.toDataURL('image/jpeg', 0.82);
    return url.startsWith('data:image/') && url.length > 64 ? url : undefined;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 导入 PDF：校验（损坏 / 密码）、读取页数/元数据/首行语言，并渲染首页缩略封面 */
export async function parsePdfFile(file: File): Promise<PdfImportResult> {
  const data = await readFileAsBytes(file);
  if (data.byteLength === 0) throw new Error('未能解析该 PDF：文件内容为空');
  let doc: PDFDocumentProxy | null = null;
  try {
    doc = await openPdfDocument(data);
    const pageCount = doc.numPages;
    if (!Number.isFinite(pageCount) || pageCount < 1) throw new Error('未能解析该 PDF：文件中没有可阅读的页面');

    let metaTitle = '';
    let metaAuthor = '';
    try {
      const meta = await doc.getMetadata();
      const info = (meta?.info ?? {}) as unknown as Record<string, unknown>;
      if (typeof info.Title === 'string') metaTitle = info.Title.trim();
      if (typeof info.Author === 'string') metaAuthor = info.Author.trim();
    } catch {
      // 元数据可选
    }

    let language: ParsedBook['language'] = 'mixed';
    let coverUrl: string | undefined;
    let firstPage: PDFPageProxy | null = null;
    try {
      firstPage = await doc.getPage(1);
      try {
        const content = await firstPage.getTextContent();
        const text = (content.items as Array<{ str?: string }>)
          .map((item) => (typeof item.str === 'string' ? item.str : ''))
          .join(' ')
          .trim();
        if (text.length >= 8) language = detectLanguage(text);
      } catch {
        // 扫描版页面没有文本层
      }
      try {
        coverUrl = await renderPdfCover(firstPage);
      } catch {
        coverUrl = undefined;
      }
    } catch {
      // 首页不可用时不阻断导入（页数已校验）
    } finally {
      try {
        firstPage?.cleanup();
      } catch {
        // ignore
      }
    }

    const title = metaTitle || titleFromFileName(file.name || '') || '未命名文档';
    const parsed = finalizeParsedBook({
      title,
      author: metaAuthor,
      description: `PDF 文档，共 ${pageCount} 页`,
      language,
      format: 'pdf',
      coverUrl,
      chapters: [],
      pageCount,
      sourceFileName: file.name || undefined,
    });
    parsed.coverStyle = coverStyleFromTitle(title);
    return { parsed, data };
  } catch (err) {
    throw new Error(describePdfError(err));
  } finally {
    try {
      await doc?.destroy();
    } catch {
      // ignore
    }
  }
}
