import type { ReaderLayout } from '../types';

/**
 * 文本阅读分页（左右翻页）纯函数：几何、页数、块→页映射、翻页决策。
 * 与 DOM 多栏测量解耦，便于单测；实际排版见 src/hooks/usePagedReader.ts。
 */

export const PAGED_COLUMN_GAP = 56;
export const PAGED_DESKTOP_SIDE_PAD = 40;
export const PAGED_COMPACT_SIDE_PAD = 20;
export const PAGED_COMPACT_MAX_WIDTH = 720;
export const PAGED_DOUBLE_COLUMN_MIN_INNER = 1000;
export const PAGED_TOOLBAR_DESKTOP = 62;
export const PAGED_TOOLBAR_COMPACT = 58;
export const PAGED_TOP_GAP = 22;
export const PAGED_BOTTOM_DESKTOP = 52;
export const PAGED_BOTTOM_COMPACT = 56;

export interface PagedGeometryInput {
  viewportWidth: number;
  viewportHeight: number;
  contentWidth: number;
}

export interface PagedGeometry {
  viewportWidth: number;
  viewportHeight: number;
  columns: 1 | 2;
  sidePad: number;
  topPad: number;
  bottomPad: number;
  toolbarHeight: number;
  /** 单页横向可见区域宽度（双列时为两列 + 列间距） */
  spreadWidth: number;
  columnWidth: number;
  gap: number;
  pageHeight: number;
  /** 翻一页时内容轨道的横向位移；也是横向一页对应的多栏外溢步长 */
  stepX: number;
}

function finiteOr(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function isReaderLayout(value: unknown): value is ReaderLayout {
  return value === 'scroll' || value === 'page';
}

/** 按实际容器尺寸与版心偏好计算单/双列与分页几何 */
export function computePagedGeometry(input: PagedGeometryInput): PagedGeometry {
  const viewportWidth = Math.max(240, Math.round(finiteOr(input.viewportWidth, 390)));
  const viewportHeight = Math.max(320, Math.round(finiteOr(input.viewportHeight, 844)));
  const contentWidth = Math.max(320, Math.round(finiteOr(input.contentWidth, 720)));
  const compact = viewportWidth <= PAGED_COMPACT_MAX_WIDTH;
  const sidePad = compact ? PAGED_COMPACT_SIDE_PAD : PAGED_DESKTOP_SIDE_PAD;
  const inner = Math.max(200, viewportWidth - sidePad * 2);
  const columns: 1 | 2 = inner >= PAGED_DOUBLE_COLUMN_MIN_INNER ? 2 : 1;
  const gap = columns === 2 ? PAGED_COLUMN_GAP : 0;
  const spreadWidth =
    columns === 2 ? Math.min(inner, Math.max(PAGED_DOUBLE_COLUMN_MIN_INNER, contentWidth + 480)) : Math.min(inner, contentWidth);
  const columnWidth = columns === 2 ? Math.floor((spreadWidth - gap) / 2) : spreadWidth;
  const stepX = columns === 2 ? spreadWidth + gap : spreadWidth;
  const toolbarHeight = compact ? PAGED_TOOLBAR_COMPACT : PAGED_TOOLBAR_DESKTOP;
  const topPad = toolbarHeight + PAGED_TOP_GAP;
  const bottomPad = compact ? PAGED_BOTTOM_COMPACT : PAGED_BOTTOM_DESKTOP;
  const pageHeight = Math.max(160, viewportHeight - topPad - bottomPad);
  return {
    viewportWidth,
    viewportHeight,
    columns,
    sidePad,
    topPad,
    bottomPad,
    toolbarHeight,
    spreadWidth,
    columnWidth,
    gap,
    pageHeight,
    stepX,
  };
}

/**
 * 多栏容器 scrollWidth → 页数（始终 ≥ 1）。
 * 单列：按 ceil(scrollWidth / columnWidth)；双列：先按 (colW + gap) 步长四舍五入得到溢出列总数，
 * 再按每页 columns 列向上取整（Chromium 多栏的 scrollWidth 可能含/不含末尾列间距，四舍五入对两者一致）。
 */
export function computePagedPageCount(
  scrollWidth: number,
  geometry: Pick<PagedGeometry, 'gap' | 'columnWidth' | 'columns'>,
): number {
  const width = Math.max(0, finiteOr(scrollWidth, 0));
  const colW = Math.max(1, finiteOr(geometry.columnWidth, 1));
  const gap = Math.max(0, finiteOr(geometry.gap, 0));
  const perPage = geometry.columns === 2 ? 2 : 1;
  if (perPage === 1) return Math.max(1, Math.ceil(width / colW - 1e-6));
  const columns = Math.max(1, Math.round((width + gap) / (colW + gap)));
  return Math.max(1, Math.ceil(columns / 2));
}

/** 块在未平移多栏流中的 left 偏移 → 所在页索引（从 0 起） */
export function pageIndexForBlockLeft(leftInFlow: number, geometry: Pick<PagedGeometry, 'stepX'>): number {
  const step = Math.max(1, finiteOr(geometry.stepX, 1));
  const left = Math.max(0, finiteOr(leftInFlow, 0));
  return Math.max(0, Math.floor((left + 1) / step));
}

export function clampPageIndex(pageIndex: number, pageCount: number): number {
  const pages = Math.max(1, Math.floor(finiteOr(pageCount, 1)));
  const raw = Math.floor(finiteOr(pageIndex, 0));
  return Math.max(0, Math.min(pages - 1, raw));
}

/** 页索引 → 0..1 进度比例（单页恒为 0，与现有 scrollRatio 契约一致） */
export function pageProgressRatio(pageIndex: number, pageCount: number): number {
  const pages = Math.max(1, Math.floor(finiteOr(pageCount, 1)));
  const page = clampPageIndex(pageIndex, pages);
  if (pages <= 1) return 0;
  return page / (pages - 1);
}

/** 0..1 比例 → 页索引（四舍五入到最近页；1 为末页，0 为首页） */
export function pageForRatio(ratio: number, pageCount: number): number {
  const pages = Math.max(1, Math.floor(finiteOr(pageCount, 1)));
  const r = Math.max(0, Math.min(1, finiteOr(ratio, 0)));
  return clampPageIndex(Math.round(r * (pages - 1)), pages);
}

export type PagedTurnPlan =
  | { action: 'page'; targetPage: number }
  | { action: 'chapter'; targetChapter: number; edge: 'top' | 'bottom' }
  | { action: 'none'; reason: 'boundary' | 'unknown' };

export interface PagedTurnInput {
  direction: unknown;
  pageIndex: number;
  pageCount: number;
  chapterIndex: number;
  chapterCount: number;
}

/** 左右翻页决策：页内翻页优先；末页下一页 → 下一章首页；首页上一页 → 上一章末页 */
export function resolvePageTurn(input: PagedTurnInput): PagedTurnPlan {
  if (input.direction !== 'next' && input.direction !== 'prev') return { action: 'none', reason: 'unknown' };
  const chapters = Math.max(0, Math.floor(finiteOr(input.chapterCount, 0)));
  const chapterIndex = chapters > 0 ? Math.max(0, Math.min(chapters - 1, Math.floor(finiteOr(input.chapterIndex, 0)))) : 0;
  const pages = Math.max(1, Math.floor(finiteOr(input.pageCount, 1)));
  const page = clampPageIndex(input.pageIndex, pages);
  if (input.direction === 'next') {
    if (page < pages - 1) return { action: 'page', targetPage: page + 1 };
    if (chapters > 0 && chapterIndex < chapters - 1) {
      return { action: 'chapter', targetChapter: chapterIndex + 1, edge: 'top' };
    }
    return { action: 'none', reason: 'boundary' };
  }
  if (page > 0) return { action: 'page', targetPage: page - 1 };
  if (chapterIndex > 0) return { action: 'chapter', targetChapter: chapterIndex - 1, edge: 'bottom' };
  return { action: 'none', reason: 'boundary' };
}
