import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Chapter, ReaderPreferences } from '../types';
import {
  clampPageIndex,
  computePagedGeometry,
  computePagedPageCount,
  pageForRatio,
  pageIndexForBlockLeft,
  type PagedGeometry,
} from '../lib/paged';
import { computeFrontier, type BlockLayoutInput } from './trackerHelpers';
import { getToolbarBottom } from '../components/reader/utils';
import type { PagedBridge, PagedMeasure } from './pagedBridge';

export interface UsePagedReaderOptions {
  enabled: boolean;
  chapterKey: string;
  chapter: Chapter;
  prefs: ReaderPreferences;
  scrollRef: RefObject<HTMLElement | null>;
  flowRef: RefObject<HTMLElement | null>;
}

export interface PagedReaderApi {
  geometry: PagedGeometry;
  pageIndex: number;
  pageCount: number;
  /** 每次重排/重新测量递增，供追踪器同步位置 */
  revision: number;
  bridgeRef: RefObject<PagedBridge | null>;
  pageIndexRef: RefObject<number>;
  pageCountRef: RefObject<number>;
  goToPage(index: number): boolean;
  goToBlock(blockId: number): boolean;
  visibleBlockIds(): number[];
}

interface BlockFragment {
  top: number;
  bottom: number;
}

function blockFragmentsOnPage(node: HTMLElement, flowRect: DOMRect, geometry: PagedGeometry, pageIndex: number): BlockFragment | null {
  const pageStart = pageIndex * geometry.stepX;
  const pageEnd = pageStart + geometry.spreadWidth;
  const rects = typeof node.getClientRects === 'function' ? Array.from(node.getClientRects()) : [node.getBoundingClientRect()];
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  let found = false;
  for (const rect of rects) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    const x0 = rect.left - flowRect.left;
    const x1 = x0 + rect.width;
    if (x1 <= pageStart + 0.5 || x0 >= pageEnd - 0.5) continue;
    if (!found) {
      top = rect.top;
      bottom = rect.bottom;
      found = true;
    } else {
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    }
  }
  return found ? { top, bottom } : null;
}

/**
 * 文本阅读左右翻页布局引擎：
 * - 以实际容器宽高与版心偏好计算单/双列与分页几何，DOM 使用 CSS 多栏横向溢出列；
 * - 通过 PagedBridge 为阅读追踪器提供当前页阅读前沿、锚点与跳转；
 * - 监听容器尺寸、字体加载、内容变化与偏好变化重新分页，并保持锚点段落所在页。
 */
export function usePagedReader(options: UsePagedReaderOptions): PagedReaderApi {
  const { enabled, chapterKey, chapter, prefs, scrollRef, flowRef } = options;
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const geometry = useMemo(
    () => computePagedGeometry({ viewportWidth: viewport.width, viewportHeight: viewport.height, contentWidth: prefs.contentWidth }),
    [viewport.width, viewport.height, prefs.contentWidth],
  );
  const geometryRef = useRef(geometry);
  geometryRef.current = geometry;
  const chapterRef = useRef(chapter);
  chapterRef.current = chapter;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [revision, setRevision] = useState(0);
  const pageIndexRef = useRef(0);
  const pageCountRef = useRef(1);
  const anchorRef = useRef(0);
  const holdAnchorRef = useRef(0);
  const chapterKeyRef = useRef<string>('');
  const bridgeRef = useRef<PagedBridge | null>(null);
  const [reflowTick, setReflowTick] = useState(0);

  const measurePages = useCallback((): number => {
    const flow = flowRef.current;
    if (!flow) return 1;
    return computePagedPageCount(flow.scrollWidth, geometryRef.current);
  }, [flowRef]);

  const syncPageCount = useCallback((pages: number): number => {
    const safe = Math.max(1, Math.floor(pages));
    pageCountRef.current = safe;
    setPageCount((prev) => (prev === safe ? prev : safe));
    const clamped = clampPageIndex(pageIndexRef.current, safe);
    if (clamped !== pageIndexRef.current) {
      pageIndexRef.current = clamped;
      setPageIndex(clamped);
    }
    return safe;
  }, []);

  const goToPage = useCallback((index: number): boolean => {
    const safe = Math.max(1, pageCountRef.current);
    const next = clampPageIndex(index, safe);
    const changed = next !== pageIndexRef.current;
    pageIndexRef.current = next;
    setPageIndex((prev) => (prev === next ? prev : next));
    return changed;
  }, []);

  const goToBlock = useCallback(
    (blockId: number): boolean => {
      const flow = flowRef.current;
      if (!flow) return false;
      const g = geometryRef.current;
      const pages = syncPageCount(computePagedPageCount(flow.scrollWidth, g));
      const el = flow.querySelector<HTMLElement>(`[data-source-block][data-block-id="${Math.floor(blockId)}"]`);
      if (!el) return false;
      const flowRect = flow.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const left = Math.max(0, rect.left - flowRect.left);
      const page = clampPageIndex(pageIndexForBlockLeft(left, g), pages);
      goToPage(page);
      return true;
    },
    [flowRef, goToPage, syncPageCount],
  );

  const goToTop = useCallback(() => {
    const pages = syncPageCount(measurePages());
    goToPage(0);
    void pages;
  }, [goToPage, measurePages, syncPageCount]);

  const goToBottom = useCallback(() => {
    const pages = syncPageCount(measurePages());
    goToPage(pages - 1);
  }, [goToPage, measurePages, syncPageCount]);

  const goToRatio = useCallback(
    (ratio: number) => {
      const pages = syncPageCount(measurePages());
      goToPage(pageForRatio(ratio, pages));
    },
    [goToPage, measurePages, syncPageCount],
  );

  const measureNow = useCallback((): PagedMeasure => {
    const flow = flowRef.current;
    const g = geometryRef.current;
    const chap = chapterRef.current;
    if (!flow || !chap) {
      return {
        result: { frontierWordEnd: 0, lastFinishedBlockId: null, firstVisibleBlockId: null, anchorBlockId: 0, atBottom: false },
        ratio: 0,
        pageIndex: 0,
        pageCount: 1,
      };
    }
    const pages = syncPageCount(computePagedPageCount(flow.scrollWidth, g));
    const p = clampPageIndex(pageIndexRef.current, pages);
    pageIndexRef.current = p;
    const flowRect = flow.getBoundingClientRect();
    const layouts: BlockLayoutInput[] = [];
    const nodes = flow.querySelectorAll<HTMLElement>('[data-source-block][data-block-id]');
    let firstOnPageId: number | null = null;
    let firstStartingOnPageId: number | null = null;
    for (const node of Array.from(nodes)) {
      const id = Number(node.dataset.blockId);
      if (!Number.isFinite(id)) continue;
      const frag = blockFragmentsOnPage(node, flowRect, g, p);
      if (!frag) continue;
      layouts.push({ id, top: frag.top, bottom: frag.bottom });
      if (firstOnPageId === null || id < firstOnPageId) firstOnPageId = id;
      const startLeft = Math.max(0, node.getBoundingClientRect().left - flowRect.left);
      if (pageIndexForBlockLeft(startLeft, g) === p && (firstStartingOnPageId === null || id < firstStartingOnPageId)) {
        firstStartingOnPageId = id;
      }
    }
    const atBottom = p >= pages - 1;
    // 分页模式下：当前页可见的段落全部计入已读完（翻到该页即视为读完该页），阅读线取足够大。
    const computed = computeFrontier(chap.blocks, layouts, {
      readingLinePx: g.topPad + g.pageHeight + 10000,
      topInsetPx: getToolbarBottom() + 4,
      atBottom,
      chapterWordCount: chap.wordCount,
    });
    // 双列时两列顶部齐平，锚点必须是当前页阅读顺序上的第一个块（而非顶部最近的右列块），
    // 优先取“起始位置就在本页”的首块，使 goToBlock(anchor) 稳定回到本页。
    const anchorId = firstStartingOnPageId ?? firstOnPageId ?? computed.anchorBlockId;
    const result = {
      ...computed,
      anchorBlockId: anchorId,
      firstVisibleBlockId: firstOnPageId ?? computed.firstVisibleBlockId,
    };
    if (holdAnchorRef.current > 0) {
      anchorRef.current = holdAnchorRef.current;
      holdAnchorRef.current = 0;
    } else if (result.anchorBlockId > 0) {
      anchorRef.current = result.anchorBlockId;
    }
    return {
      result,
      ratio: pages <= 1 ? 0 : p / (pages - 1),
      pageIndex: p,
      pageCount: pages,
    };
  }, [flowRef, syncPageCount]);

  const visibleBlockIds = useCallback((): number[] => {
    const flow = flowRef.current;
    if (!flow) return [];
    const g = geometryRef.current;
    const pages = syncPageCount(computePagedPageCount(flow.scrollWidth, g));
    const p = clampPageIndex(pageIndexRef.current, pages);
    const flowRect = flow.getBoundingClientRect();
    const ids: number[] = [];
    const nodes = flow.querySelectorAll<HTMLElement>('[data-source-block][data-block-id]');
    for (const node of Array.from(nodes)) {
      const id = Number(node.dataset.blockId);
      if (!Number.isFinite(id)) continue;
      if (blockFragmentsOnPage(node, flowRect, g, p)) ids.push(id);
    }
    return ids.sort((a, b) => a - b);
  }, [flowRef, syncPageCount]);

  // 稳定的桥对象：方法通过 refs 读取最新布局与章节；enabled 为 false 时不暴露
  bridgeRef.current = enabled
    ? {
        measure: measureNow,
        goToBlock,
        goToTop,
        goToBottom,
        goToRatio,
        isAtTop: () => pageIndexRef.current <= 0,
        visibleBlockIds,
      }
    : null;

  // 视口尺寸：ResizeObserver + window resize
  useEffect(() => {
    if (!enabled) return;
    const el = scrollRef.current;
    const update = () => {
      const width = el?.clientWidth || window.innerWidth;
      const height = el?.clientHeight || window.innerHeight;
      setViewport((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    update();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && el) {
      observer = new ResizeObserver(update);
      observer.observe(el);
    }
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [enabled, scrollRef]);

  // 字体加载、内容变化（译文/笔记/图片/选区标记）、图片解码完成 → 触发重排测量
  useEffect(() => {
    if (!enabled) return;
    const flow = flowRef.current;
    if (!flow) return;
    let cancelled = false;
    let timer: number | null = null;
    const schedule = () => {
      if (cancelled) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        if (!cancelled) setReflowTick((n) => n + 1);
      }, 60);
    };
    const scheduleSoon = () => {
      if (cancelled) return;
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        if (!cancelled) setReflowTick((n) => n + 1);
      }, 60);
    };
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(scheduleSoon);
      observer.observe(flow, { childList: true, subtree: true, characterData: true });
    }
    const onAssetLoad = () => schedule();
    flow.addEventListener('load', onAssetLoad, true);
    flow.addEventListener('error', onAssetLoad, true);
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    const onFontsDone = () => schedule();
    if (fonts) {
      try {
        fonts.addEventListener('loadingdone', onFontsDone);
        void fonts.ready.then(onFontsDone).catch(() => {});
      } catch {
        // ignore
      }
    }
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      observer?.disconnect();
      flow.removeEventListener('load', onAssetLoad, true);
      flow.removeEventListener('error', onAssetLoad, true);
      if (fonts) {
        try {
          fonts.removeEventListener('loadingdone', onFontsDone);
        } catch {
          // ignore
        }
      }
    };
  }, [enabled, flowRef]);

  const typographyKey = [
    prefs.fontSize,
    prefs.fontFamily,
    prefs.fontWeight,
    prefs.lineHeight,
    prefs.letterSpacing,
    prefs.paragraphSpacing,
    prefs.firstLineIndent,
    prefs.textAlign,
    prefs.contentWidth,
    prefs.showTranslations,
  ].join('|');

  // 每次 DOM 提交后：计算页数与页索引（章切换交给追踪器恢复；同章重排保持锚点段落所在页）
  useLayoutEffect(() => {
    if (!enabled) return;
    const flow = flowRef.current;
    if (!flow) return;
    const g = geometryRef.current;
    const pages = computePagedPageCount(flow.scrollWidth, g);
    const keyChanged = chapterKeyRef.current !== chapterKey;
    chapterKeyRef.current = chapterKey;
    pageCountRef.current = pages;
    setPageCount((prev) => (prev === pages ? prev : pages));
    if (keyChanged) {
      const clamped = clampPageIndex(pageIndexRef.current, pages);
      pageIndexRef.current = clamped;
      setPageIndex((prev) => (prev === clamped ? prev : clamped));
      anchorRef.current = 0;
      holdAnchorRef.current = 0;
      setRevision((n) => n + 1);
      return;
    }
    const anchor = anchorRef.current;
    let target = pageIndexRef.current;
    if (anchor > 0) {
      const el = flow.querySelector<HTMLElement>(`[data-source-block][data-block-id="${Math.floor(anchor)}"]`);
      if (el) {
        const flowRect = flow.getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        target = pageIndexForBlockLeft(Math.max(0, rect.left - flowRect.left), g);
        holdAnchorRef.current = anchor;
      }
    }
    const next = clampPageIndex(target, pages);
    pageIndexRef.current = next;
    setPageIndex((prev) => (prev === next ? prev : next));
    setRevision((n) => n + 1);
  }, [
    enabled,
    chapterKey,
    typographyKey,
    geometry.spreadWidth,
    geometry.columnWidth,
    geometry.gap,
    geometry.pageHeight,
    geometry.topPad,
    geometry.stepX,
    reflowTick,
    flowRef,
  ]);

  return {
    geometry,
    pageIndex,
    pageCount,
    revision,
    bridgeRef,
    pageIndexRef,
    pageCountRef,
    goToPage,
    goToBlock,
    visibleBlockIds,
  };
}
