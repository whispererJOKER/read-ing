import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LibrarySearchPanel from '../src/components/LibrarySearchPanel';
import type { Book } from '../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeBook(id: string, title: string, texts: string[], language: Book['language'] = 'zh'): Book {
  const blocks = texts.map((text, index) => ({
    id: index + 1,
    type: 'paragraph' as const,
    html: `<p>${text}</p>`,
    text,
    words: text.length,
    wordStart: 0,
    wordEnd: text.length,
  }));
  return {
    id,
    title,
    author: '测试作者',
    description: '',
    format: 'txt',
    language,
    coverStyle: 0,
    chapters: [{ id: `${id}-c0`, title: '第一章', blocks, wordCount: texts.join('').length }],
    totalWords: texts.join('').length,
    addedAt: 1,
    lastOpenedAt: 1,
    builtin: false,
  };
}

const BOOKS = [
  makeBook('a', '微光集', ['注意力像一束光，落在哪里，哪里才显出细节。']),
  makeBook('b', 'Lantern', ['The lantern library kept every page.'], 'en'),
];

interface Mounted {
  root: Root;
  container: HTMLDivElement;
}

let mounted: Mounted | null = null;

async function mount(query: string, searchCommit = 0): Promise<Mounted> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter>
        <LibrarySearchPanel books={BOOKS} query={query} searchCommit={searchCommit} />
      </MemoryRouter>,
    );
  });
  mounted = { root, container };
  return mounted;
}

async function rerender(target: Mounted, query: string, searchCommit = 0): Promise<void> {
  await act(async () => {
    target.root.render(
      <MemoryRouter>
        <LibrarySearchPanel books={BOOKS} query={query} searchCommit={searchCommit} />
      </MemoryRouter>,
    );
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 1200): Promise<void> {
  const started = Date.now();
  while (!predicate() && Date.now() - started < timeoutMs) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function results(target: Mounted): number {
  return target.container.querySelectorAll('[data-testid="library-search-result"]').length;
}

function loading(target: Mounted): boolean {
  return Boolean(target.container.querySelector('[data-testid="library-search-loading"]'));
}

describe('LibrarySearchPanel · IME 立即搜索与旧查询取消', () => {
  beforeEach(() => {
    mounted = null;
    document.body.innerHTML = '';
  });

  afterEach(async () => {
    if (mounted) {
      await act(async () => mounted?.root.unmount());
      mounted.container.remove();
      mounted = null;
    }
    document.body.innerHTML = '';
  });

  it('searchCommit 自增（IME 候选上屏）时跳过 140ms 防抖，立即展示最终关键词结果', async () => {
    const view = await mount('shu', 0);
    await waitFor(() => Boolean(view.container.querySelector('[data-testid="library-search-empty"]')) || results(view) > 0);
    expect(results(view)).toBe(0);

    const started = Date.now();
    await rerender(view, '光', 1);
    await waitFor(() => results(view) === 1, 120);
    const elapsed = Date.now() - started;
    expect(results(view)).toBe(1);
    expect(elapsed).toBeLessThan(130);
    expect(view.container.querySelector('.lib-ft-head .lib-ft-title')?.textContent).toContain('光');
    expect(view.container.querySelector('.lib-ft-result-snippet mark.lib-search-mark')?.textContent).toBe('光');
  });

  it('关键词变化立即中止旧查询并隐藏旧结果，直到新结果返回', async () => {
    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    const view = await mount('光');
    await waitFor(() => results(view) === 1);
    expect(results(view)).toBe(1);
    const callsBefore = abortSpy.mock.calls.length;

    await rerender(view, 'lantern');
    expect(abortSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(results(view)).toBe(0);
    expect(loading(view)).toBe(true);
    expect(view.container.querySelector('[data-testid="library-search-summary"]')).toBeNull();

    await waitFor(() => results(view) === 1);
    expect(view.container.querySelector('.lib-ft-head .lib-ft-title')?.textContent).toContain('lantern');
    expect(view.container.querySelector('.lib-ft-group-title')?.textContent).toBe('Lantern');
    abortSpy.mockRestore();
  });

  it('清空关键词后卸载/清空结果并中止待执行或进行中的查询', async () => {
    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    const view = await mount('');
    expect(view.container.querySelector('[data-testid="library-search-intro"]')).not.toBeNull();

    await rerender(view, '光');
    expect(loading(view)).toBe(true);
    const callsBefore = abortSpy.mock.calls.length;
    await rerender(view, '');
    expect(abortSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(view.container.querySelector('[data-testid="library-search-intro"]')).not.toBeNull();
    expect(results(view)).toBe(0);
    abortSpy.mockRestore();
  });
});
