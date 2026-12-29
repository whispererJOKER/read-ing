import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportData, ParsedBook } from '../src/types';

const pdfMock = vi.hoisted(() => ({ calls: [] as string[], bytes: [37, 80, 68, 70, 45, 49, 46, 55, 1, 2, 3] }));

vi.mock('../src/lib/pdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/pdf')>();
  return {
    ...actual,
    parsePdfFile: vi.fn(async (file: File) => {
      pdfMock.calls.push(file.name);
      const parsed: ParsedBook = {
        title: 'Mocked PDF Book',
        author: 'PDF Author',
        description: 'PDF 文档，共 7 页',
        language: 'zh',
        format: 'pdf',
        chapters: [],
        totalWords: 0,
        pageCount: 7,
        sourceFileName: file.name,
      };
      return { parsed, data: new Uint8Array(pdfMock.bytes) };
    }),
  };
});

import { AppProvider, useApp, type AppContextValue } from '../src/store/AppContext';
import { DB_NAME, closeDB, getAllBooks, getPdfFile } from '../src/lib/db';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: AppContextValue | null = null;
function Probe() {
  current = useApp();
  return null;
}
function snapshot(): AppContextValue | null {
  return current;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function mountApp(): Promise<void> {
  current = null;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );
  });
  for (let i = 0; i < 200 && !snapshot()?.ready; i += 1) await flush(5);
  if (!snapshot()?.ready) throw new Error('AppProvider 未 ready');
}

async function unmountApp(): Promise<void> {
  if (!root) return;
  await act(async () => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  current = null;
}

function app(): AppContextValue {
  const value = snapshot();
  if (!value) throw new Error('AppProvider 未挂载');
  return value;
}

async function resetDatabase(): Promise<void> {
  await closeDB();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

const originalConsoleError = console.error;

beforeEach(async () => {
  pdfMock.calls.length = 0;
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === 'string' && (first.includes('not wrapped in act') || first.includes('wrapped into act'))) return;
    originalConsoleError(...args);
  };
  await resetDatabase();
});

afterEach(async () => {
  await unmountApp();
  console.error = originalConsoleError;
});

describe('AppContext · PDF 导入与持久化', () => {
  it('importBook 解析 PDF、把原始字节写入 pdfFiles 并持久化 Book 元数据', async () => {
    await mountApp();
    const file = new File([new Uint8Array([1, 2, 3])], 'mocked.pdf', { type: 'application/pdf' });
    let imported: Awaited<ReturnType<AppContextValue['importBook']>> | null = null;
    await act(async () => {
      imported = await app().importBook(file);
    });
    const book = imported!;
    expect(pdfMock.calls).toEqual(['mocked.pdf']);
    expect(book.format).toBe('pdf');
    expect(book.title).toBe('Mocked PDF Book');
    expect(book.author).toBe('PDF Author');
    expect(book.pageCount).toBe(7);
    expect(book.chapters).toEqual([]);
    expect(book.totalWords).toBe(0);
    expect(book.coverStyle).toBeGreaterThanOrEqual(0);
    expect(book.coverStyle).toBeLessThanOrEqual(7);
    expect(book.sourceFileName).toBe('mocked.pdf');
    expect(app().books[0].id).toBe(book.id);
    expect(app().books).toHaveLength(4);

    // 原始 PDF 字节独立存入 pdfFiles（不整册渲染成图片）
    const record = await getPdfFile(book.id);
    expect(record).toBeDefined();
    expect(record!.size).toBe(pdfMock.bytes.length);
    expect(Array.from(record!.data)).toEqual(pdfMock.bytes);
    expect((await getAllBooks()).map((b) => b.id)).toContain(book.id);

    // 重新挂载（模拟刷新）后仍在
    await unmountApp();
    await mountApp();
    expect(app().books.some((b) => b.id === book.id && b.pageCount === 7)).toBe(true);
    expect(Array.from((await getPdfFile(book.id))!.data)).toEqual(pdfMock.bytes);

    // 导出数据包含 PDF 元数据（pageCount），不包含 PDF 原始字节
    let blob: Blob | null = null;
    await act(async () => {
      blob = await app().exportData();
    });
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob!);
    });
    const data = JSON.parse(text) as ExportData;
    const meta = data.books.find((b) => b.id === book.id)!;
    expect(meta.format).toBe('pdf');
    expect(meta.pageCount).toBe(7);
    expect(meta.chapterCount).toBe(0);

    // 删除书籍：级联清理 pdfFiles
    await act(async () => {
      await app().deleteBook(book.id);
    });
    await flush();
    expect(app().books.some((b) => b.id === book.id)).toBe(false);
    expect(await getPdfFile(book.id)).toBeUndefined();
    expect(app().books).toHaveLength(3);
  });
});
