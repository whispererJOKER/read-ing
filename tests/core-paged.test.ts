import { describe, expect, it } from 'vitest';
import {
  clampPageIndex,
  computePagedGeometry,
  computePagedPageCount,
  isReaderLayout,
  pageForRatio,
  pageIndexForBlockLeft,
  pageProgressRatio,
  resolvePageTurn,
} from '../src/lib/paged';

describe('paged · 分页几何（单列 / 双列 / 移动端）', () => {
  it('390×844 手机：单列满宽、工具栏与页码栏留白', () => {
    const g = computePagedGeometry({ viewportWidth: 390, viewportHeight: 844, contentWidth: 720 });
    expect(g).toMatchObject({
      columns: 1,
      sidePad: 20,
      gap: 0,
      spreadWidth: 350,
      columnWidth: 350,
      stepX: 350,
      toolbarHeight: 58,
      topPad: 80,
      bottomPad: 56,
      pageHeight: 708,
    });
  });

  it('1440×900 桌面：自动双列（版心 720 → 跨页 1200，列宽 572，步长 1256）', () => {
    const g = computePagedGeometry({ viewportWidth: 1440, viewportHeight: 900, contentWidth: 720 });
    expect(g).toMatchObject({
      columns: 2,
      sidePad: 40,
      gap: 56,
      spreadWidth: 1200,
      columnWidth: 572,
      stepX: 1256,
      toolbarHeight: 62,
      topPad: 84,
      bottomPad: 52,
      pageHeight: 764,
    });
  });

  it('1024×768：内宽 944 不足 1000 → 单列（不超过版心 720）', () => {
    const g = computePagedGeometry({ viewportWidth: 1024, viewportHeight: 768, contentWidth: 720 });
    expect(g).toMatchObject({ columns: 1, spreadWidth: 720, columnWidth: 720, gap: 0, stepX: 720, pageHeight: 632 });
  });

  it('宽屏双列受版心影响，且不超过可用内宽', () => {
    const narrow = computePagedGeometry({ viewportWidth: 1280, viewportHeight: 800, contentWidth: 560 });
    expect(narrow).toMatchObject({ columns: 2, spreadWidth: 1040, columnWidth: 492, stepX: 1096 });
    const wide = computePagedGeometry({ viewportWidth: 1280, viewportHeight: 800, contentWidth: 900 });
    expect(wide).toMatchObject({ columns: 2, spreadWidth: 1200, columnWidth: 572, stepX: 1256 });
    const mid = computePagedGeometry({ viewportWidth: 1100, viewportHeight: 800, contentWidth: 900 });
    // inner = 1020，双列 spread 上限 = 1020（不超过可用宽度）
    expect(mid.columns).toBe(2);
    expect(mid.spreadWidth).toBe(1020);
    expect(mid.columnWidth).toBe(Math.floor((1020 - 56) / 2));
    expect(mid.stepX).toBe(1020 + 56);
  });

  it('721px 与 720px 断点：720 及以下走紧凑边距，721 起走桌面边距', () => {
    const compact = computePagedGeometry({ viewportWidth: 720, viewportHeight: 900, contentWidth: 720 });
    expect(compact).toMatchObject({ columns: 1, sidePad: 20, spreadWidth: 680, pageHeight: 764 });
    const desktop = computePagedGeometry({ viewportWidth: 721, viewportHeight: 900, contentWidth: 720 });
    expect(desktop).toMatchObject({ columns: 1, sidePad: 40, spreadWidth: 641, topPad: 84, bottomPad: 52 });
  });

  it('非法输入回退安全默认值且尺寸始终为正', () => {
    const g = computePagedGeometry({ viewportWidth: Number.NaN, viewportHeight: -10, contentWidth: Number.NaN });
    // 宽高非法：宽度回退 390、高度按最小值钳制为 320；版心回退 720
    expect(g).toMatchObject({ viewportWidth: 390, viewportHeight: 320, columns: 1, spreadWidth: 350, pageHeight: 184 });
    const tiny = computePagedGeometry({ viewportWidth: 100, viewportHeight: 100, contentWidth: 100 });
    expect(tiny.viewportWidth).toBe(240);
    expect(tiny.columns).toBe(1);
    expect(tiny.pageHeight).toBeGreaterThanOrEqual(160);
  });
});

describe('paged · 页数 / 块→页 / 比例换算', () => {
  const mobile = computePagedGeometry({ viewportWidth: 390, viewportHeight: 844, contentWidth: 720 });
  const desktop = computePagedGeometry({ viewportWidth: 1440, viewportHeight: 900, contentWidth: 720 });

  it('computePagedPageCount：单列 scrollWidth 直接按列宽分页', () => {
    expect(computePagedPageCount(0, mobile)).toBe(1);
    expect(computePagedPageCount(100, mobile)).toBe(1);
    expect(computePagedPageCount(350, mobile)).toBe(1);
    expect(computePagedPageCount(351, mobile)).toBe(2);
    expect(computePagedPageCount(700, mobile)).toBe(2);
    expect(computePagedPageCount(701, mobile)).toBe(3);
    expect(computePagedPageCount(Number.NaN, mobile)).toBe(1);
  });

  it('computePagedPageCount：双列按溢出列数每 2 列一页（兼容 scrollWidth 含/不含末尾列间距）', () => {
    // 2 列 = 1200；3 列 = 1828（含末尾间距 1884）；4 列 = 2456（2512）；5 列 = 3084（3140）；6 列 = 3712
    expect(computePagedPageCount(0, desktop)).toBe(1);
    expect(computePagedPageCount(1200, desktop)).toBe(1);
    expect(computePagedPageCount(1256, desktop)).toBe(1); // 2 列 + 末尾间距
    expect(computePagedPageCount(1828, desktop)).toBe(2);
    expect(computePagedPageCount(1884, desktop)).toBe(2);
    expect(computePagedPageCount(2456, desktop)).toBe(2);
    expect(computePagedPageCount(2512, desktop)).toBe(2);
    expect(computePagedPageCount(3084, desktop)).toBe(3);
    expect(computePagedPageCount(3140, desktop)).toBe(3);
    expect(computePagedPageCount(3712, desktop)).toBe(3);
  });

  it('pageIndexForBlockLeft：按列起点所在页取整，非法值归首页', () => {
    expect(pageIndexForBlockLeft(0, desktop)).toBe(0);
    expect(pageIndexForBlockLeft(571, desktop)).toBe(0);
    expect(pageIndexForBlockLeft(1256, desktop)).toBe(1);
    expect(pageIndexForBlockLeft(1883, desktop)).toBe(1);
    expect(pageIndexForBlockLeft(1884, desktop)).toBe(1);
    expect(pageIndexForBlockLeft(2512, desktop)).toBe(2);
    expect(pageIndexForBlockLeft(-50, desktop)).toBe(0);
    expect(pageIndexForBlockLeft(0, mobile)).toBe(0);
    expect(pageIndexForBlockLeft(350, mobile)).toBe(1);
    expect(pageIndexForBlockLeft(1050, mobile)).toBe(3);
  });

  it('clampPageIndex / pageProgressRatio / pageForRatio 往返一致', () => {
    expect(clampPageIndex(-3, 5)).toBe(0);
    expect(clampPageIndex(9, 5)).toBe(4);
    expect(clampPageIndex(2.8, 5)).toBe(2);
    expect(clampPageIndex(3, 0)).toBe(0);
    expect(pageProgressRatio(0, 1)).toBe(0);
    expect(pageProgressRatio(0, 5)).toBe(0);
    expect(pageProgressRatio(2, 5)).toBe(0.5);
    expect(pageProgressRatio(4, 5)).toBe(1);
    expect(pageProgressRatio(99, 5)).toBe(1);
    expect(pageForRatio(0, 5)).toBe(0);
    expect(pageForRatio(0.5, 5)).toBe(2);
    expect(pageForRatio(1, 5)).toBe(4);
    expect(pageForRatio(0.9999, 5)).toBe(4);
    expect(pageForRatio(-1, 5)).toBe(0);
    expect(pageForRatio(0.5, 1)).toBe(0);
    for (const page of [0, 1, 2, 3, 4]) {
      expect(pageForRatio(pageProgressRatio(page, 5), 5)).toBe(page);
    }
  });

  it('isReaderLayout 只接受 scroll / page', () => {
    expect(isReaderLayout('scroll')).toBe(true);
    expect(isReaderLayout('page')).toBe(true);
    expect(isReaderLayout('flip')).toBe(false);
    expect(isReaderLayout(undefined)).toBe(false);
  });
});

describe('paged · 翻页决策（页内优先 / 章边界 / 边界安全）', () => {
  const base = { pageIndex: 0, pageCount: 3, chapterIndex: 0, chapterCount: 3 };

  it('页内前进 / 后退', () => {
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 0 })).toEqual({ action: 'page', targetPage: 1 });
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 1 })).toEqual({ action: 'page', targetPage: 2 });
    expect(resolvePageTurn({ ...base, direction: 'prev', pageIndex: 2 })).toEqual({ action: 'page', targetPage: 1 });
    expect(resolvePageTurn({ ...base, direction: 'prev', pageIndex: 1 })).toEqual({ action: 'page', targetPage: 0 });
  });

  it('末页下一页进入下一章首页；首页上一页回到上一章末页', () => {
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 2 })).toEqual({
      action: 'chapter',
      targetChapter: 1,
      edge: 'top',
    });
    expect(resolvePageTurn({ ...base, direction: 'prev', pageIndex: 0, chapterIndex: 1 })).toEqual({
      action: 'chapter',
      targetChapter: 0,
      edge: 'bottom',
    });
  });

  it('全书边界与非法输入安全返回 none', () => {
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 2, chapterIndex: 2 })).toEqual({
      action: 'none',
      reason: 'boundary',
    });
    expect(resolvePageTurn({ ...base, direction: 'prev', pageIndex: 0, chapterIndex: 0 })).toEqual({
      action: 'none',
      reason: 'boundary',
    });
    expect(resolvePageTurn({ ...base, direction: 'up' })).toEqual({ action: 'none', reason: 'unknown' });
    expect(resolvePageTurn({ ...base, direction: null })).toEqual({ action: 'none', reason: 'unknown' });
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 99, pageCount: 3, chapterIndex: 2 })).toEqual({
      action: 'none',
      reason: 'boundary',
    });
    expect(resolvePageTurn({ ...base, direction: 'next', pageIndex: 0, pageCount: 0, chapterCount: 0 })).toEqual({
      action: 'none',
      reason: 'boundary',
    });
  });

  it('单页章节：下一页直接进入下一章首页，上一页回到上一章末页', () => {
    expect(resolvePageTurn({ direction: 'next', pageIndex: 0, pageCount: 1, chapterIndex: 0, chapterCount: 2 })).toEqual({
      action: 'chapter',
      targetChapter: 1,
      edge: 'top',
    });
    expect(resolvePageTurn({ direction: 'prev', pageIndex: 0, pageCount: 1, chapterIndex: 1, chapterCount: 2 })).toEqual({
      action: 'chapter',
      targetChapter: 0,
      edge: 'bottom',
    });
  });
});
