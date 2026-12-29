import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { Book, ReadingProgress } from '../../types';
import { useApp } from '../../store/AppContext';
import { getPdfFile } from '../../lib/db';
import { describePdfError, openPdfDocument } from '../../lib/pdf';
import { parseVolumeKeyDirection } from '../../hooks/pagingHelpers';
import { isEditableTarget } from './utils';
import '../../styles/pdf.css';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

function openErrorText(err: unknown): string {
  if (err instanceof Error && (err.name === 'Error' || !err.name)) {
    return err.message || '无法打开这份 PDF';
  }
  return describePdfError(err);
}

export interface PdfReaderViewProps {
  book: Book;
}

/** PDF 阅读器：按页在 canvas 上渲染原始页面（含扫描版），支持翻页 / 页码跳转 / 缩放 / 恢复页码。 */
export default function PdfReaderView({ book }: PdfReaderViewProps) {
  const navigate = useNavigate();
  const { progress, settings, saveProgress, touchBook } = useApp();
  const theme = settings?.reader?.theme ?? 'paper';

  const initialProgressRef = useRef<ReadingProgress | null>(progress[book.id] ?? null);

  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [rendered, setRendered] = useState<{ page: number; zoom: number } | null>(null);
  const [renderError, setRenderError] = useState('');
  const [resizeTick, setResizeTick] = useState(0);

  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderSeqRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const pageCountRef = useRef(pageCount);
  pageCountRef.current = pageCount;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const cancelActiveRender = useCallback(() => {
    const task = renderTaskRef.current;
    renderTaskRef.current = null;
    if (task) {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  // 打开本地 PDF（IndexedDB 原始字节），恢复上次页码
  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    setPhase('loading');
    setLoadError('');
    setRenderError('');
    setRendered(null);
    void touchBook(book.id).catch(() => {});

    (async () => {
      try {
        const record = await getPdfFile(book.id);
        if (cancelled) return;
        if (!record || !record.data || record.data.byteLength === 0) {
          throw new Error('未找到这份 PDF 的文件数据，请返回书库重新导入。');
        }
        doc = await openPdfDocument(record.data);
        if (cancelled) {
          await doc.destroy().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        const total = doc.numPages;
        setPageCount(total);
        const saved = initialProgressRef.current;
        const savedPage = (saved?.chapterIndex ?? 0) + 1;
        const initialPage = Math.min(total, Math.max(1, Number.isFinite(savedPage) ? Math.floor(savedPage) : 1));
        setPage(initialPage);
        setPageInput(String(initialPage));
        setPhase('ready');
      } catch (err) {
        if (!cancelled) {
          setLoadError(openErrorText(err));
          setPhase('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      renderSeqRef.current += 1;
      cancelActiveRender();
      try {
        pdfDocRef.current?.destroy();
      } catch {
        // ignore
      }
      pdfDocRef.current = null;
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [book.id, cancelActiveRender, touchBook]);

  // 容器宽度变化（窗口缩放 / 旋转）时重新渲染当前页
  useEffect(() => {
    if (phase !== 'ready') return;
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const observer = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setResizeTick((tick) => tick + 1));
    });
    observer.observe(stage);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [phase]);

  // 渲染当前页到 canvas（仅渲染当前页，不整册入库）
  useEffect(() => {
    if (phase !== 'ready') return;
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;

    const seq = ++renderSeqRef.current;
    let cancelled = false;
    let pageProxy: PDFPageProxy | null = null;
    cancelActiveRender();
    setRenderError('');

    const run = async () => {
      try {
        const pdfPage = await doc.getPage(page);
        pageProxy = pdfPage;
        if (cancelled || seq !== renderSeqRef.current) return;

        const base = pdfPage.getViewport({ scale: 1 });
        const stage = stageRef.current;
        const available = Math.max(240, (stage?.clientWidth || window.innerWidth || 900) - 36);
        const fitScale = available / base.width;
        const viewport = pdfPage.getViewport({ scale: Math.max(0.1, fitScale * zoom) });
        const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
        const cssWidth = Math.max(1, Math.floor(viewport.width));
        const cssHeight = Math.max(1, Math.floor(viewport.height));

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('当前环境不支持画布渲染');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = pdfPage.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        renderTaskRef.current = task;
        try {
          await task.promise;
        } finally {
          if (renderTaskRef.current === task) renderTaskRef.current = null;
        }
        if (cancelled || seq !== renderSeqRef.current) return;
        pdfPage.cleanup();
        pageProxy = null;
        setRendered({ page, zoom });
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException') return;
        if (!cancelled && seq === renderSeqRef.current) {
          setRenderError(`页面渲染失败：${err instanceof Error ? err.message : '未知错误'}`);
        }
      } finally {
        try {
          pageProxy?.cleanup();
        } catch {
          // ignore
        }
      }
    };
    void run();

    return () => {
      cancelled = true;
      cancelActiveRender();
    };
  }, [phase, page, pageCount, zoom, resizeTick, cancelActiveRender]);

  // 翻页后回到页首
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = 0;
    setPageInput(String(page));
  }, [page]);

  // 保存阅读进度（chapterIndex 复用为 0 起始页码），重开时恢复
  const pendingProgressRef = useRef<{ page: number; total: number } | null>(null);
  const persistProgress = useCallback(
    (pageNum: number, total: number) => {
      const now = Date.now();
      const next: ReadingProgress = {
        bookId: book.id,
        chapterIndex: pageNum - 1,
        anchorBlockId: 0,
        scrollRatio: 0,
        chapterWords: {},
        totalWordsRead: 0,
        percent: Math.min(100, (pageNum / Math.max(1, total)) * 100),
        lastReadAt: now,
      };
      if (pageNum >= total) next.finishedAt = now;
      void saveProgress(next).catch((err) => {
        console.warn('[readest] 保存 PDF 阅读进度失败', err);
      });
    },
    [book.id, saveProgress],
  );

  useEffect(() => {
    if (phase !== 'ready' || pageCount < 1) return;
    pendingProgressRef.current = { page, total: pageCount };
    const timer = window.setTimeout(() => {
      pendingProgressRef.current = null;
      persistProgress(page, pageCount);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [phase, page, pageCount, persistProgress]);

  useEffect(
    () => () => {
      const pending = pendingProgressRef.current;
      if (pending) {
        pendingProgressRef.current = null;
        persistProgress(pending.page, pending.total);
      }
    },
    [persistProgress],
  );

  const goToPage = useCallback((target: number) => {
    const total = pageCountRef.current;
    if (total < 1) return;
    const next = Math.min(total, Math.max(1, Math.floor(target)));
    if (!Number.isFinite(next)) return;
    setPage((prev) => (prev === next ? prev : next));
    setPageInput(String(next));
  }, []);

  const goPrev = useCallback(() => goToPage(pageRef.current - 1), [goToPage]);
  const goNext = useCallback(() => goToPage(pageRef.current + 1), [goToPage]);
  const commitPageInput = useCallback(() => {
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isFinite(parsed)) goToPage(parsed);
    else setPageInput(String(pageRef.current));
  }, [goToPage, pageInput]);

  const zoomOut = useCallback(() => setZoom((z) => Math.max(ZOOM_MIN, Math.round((z - ZOOM_STEP) * 100) / 100)), []);
  const zoomIn = useCallback(() => setZoom((z) => Math.min(ZOOM_MAX, Math.round((z + ZOOM_STEP) * 100) / 100)), []);
  const zoomFit = useCallback(() => setZoom(1), []);

  // 键盘：←/→、PageUp/PageDown 翻页（输入框聚焦时不拦截）
  const keyRef = useRef({ goPrev, goNext });
  keyRef.current = { goPrev, goNext };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target as HTMLElement | null)) return;
      const k = keyRef.current;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        if (!event.repeat) k.goPrev();
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        if (!event.repeat) k.goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Android 音量键翻页：沿用 readest:volume-key 事件契约
  useEffect(() => {
    const onVolumeKey = (event: Event) => {
      const direction = parseVolumeKeyDirection((event as CustomEvent<unknown>).detail);
      if (direction === 'next') goNext();
      else if (direction === 'prev') goPrev();
    };
    window.addEventListener('readest:volume-key', onVolumeKey as EventListener);
    return () => window.removeEventListener('readest:volume-key', onVolumeKey as EventListener);
  }, [goPrev, goNext]);

  const percent = pageCount > 0 ? Math.min(100, (page / pageCount) * 100) : 0;
  const ready = phase === 'ready';

  return (
    <div
      className="reader-root pdf-root"
      data-reader-theme={theme}
      data-pdf-viewer
      data-reader-root
    >
      <div className="reader-backdrop" aria-hidden="true" />

      <header className="reader-toolbar pdf-toolbar">
        <div
          className="reader-progress-track"
          role="progressbar"
          aria-label="PDF 阅读进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          <span className="reader-progress-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="reader-toolbar-inner">
          <div className="reader-toolbar-left">
            <button
              type="button"
              className="reader-tool-btn reader-tool-btn--back"
              data-toolbar-action="back"
              onClick={() => navigate('/')}
              aria-label="返回书库"
              title="返回书库"
            >
              <ArrowLeft size={20} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <div className="reader-toolbar-titles">
              <span className="reader-toolbar-book" title={book.title}>
                {book.title}
              </span>
              <span className="reader-toolbar-chapter">
                {ready ? `PDF · 第 ${page} / ${pageCount} 页` : 'PDF 文档'}
              </span>
            </div>
          </div>

          <div className="reader-toolbar-progress" title="PDF 阅读进度" aria-label={`PDF 已读 ${percent.toFixed(0)}%`}>
            <span className="reader-toolbar-progress-num">{Math.round(percent)}</span>
            <span className="reader-toolbar-progress-pct">%</span>
          </div>

          <div className="reader-toolbar-right">
            <button
              type="button"
              className="reader-tool-btn"
              data-pdf-zoom-out
              onClick={zoomOut}
              disabled={!ready || zoom <= ZOOM_MIN}
              aria-label="缩小"
              title="缩小"
            >
              <ZoomOut size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <span className="pdf-zoom-value" data-pdf-zoom-value aria-live="polite">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              className="reader-tool-btn"
              data-pdf-zoom-in
              onClick={zoomIn}
              disabled={!ready || zoom >= ZOOM_MAX}
              aria-label="放大"
              title="放大"
            >
              <ZoomIn size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="reader-tool-btn pdf-fit-btn"
              data-pdf-zoom-fit
              onClick={zoomFit}
              disabled={!ready || zoom === 1}
              aria-label="适应宽度"
              title="适应宽度"
            >
              <Maximize2 size={17} strokeWidth={1.9} aria-hidden="true" />
              <span className="pdf-fit-text">适应宽度</span>
            </button>
          </div>
        </div>
      </header>

      <div className="pdf-stage" ref={stageRef}>
        <div className="pdf-scroll" ref={scrollRef} tabIndex={-1} aria-label={`${book.title} PDF 页面`}>
          {ready ? (
            <div className="pdf-canvas-wrap">
              <canvas
                ref={canvasRef}
                className="pdf-canvas"
                data-pdf-canvas
                data-pdf-page={page}
                data-pdf-rendered-page={rendered ? rendered.page : ''}
                data-pdf-rendered-zoom={rendered ? rendered.zoom : ''}
                aria-label={`第 ${page} 页`}
              />
            </div>
          ) : null}
        </div>

        {phase === 'loading' ? (
          <div className="pdf-state" role="status" data-pdf-loading>
            <Loader2 size={24} strokeWidth={1.9} className="reader-spin" aria-hidden="true" />
            <p>正在打开 PDF…</p>
          </div>
        ) : null}

        {phase === 'error' ? (
          <div className="pdf-state pdf-state--error" role="alert" data-pdf-error>
            <p className="pdf-error-title">无法打开这份 PDF</p>
            <p className="pdf-error-text">{loadError}</p>
            <button type="button" className="reader-btn reader-btn--primary" onClick={() => navigate('/')}>
              返回书库
            </button>
          </div>
        ) : null}

        {renderError && ready ? (
          <div className="pdf-render-error" role="alert" data-pdf-render-error>
            {renderError}
          </div>
        ) : null}
      </div>

      {ready ? (
        <footer className="pdf-pager" data-pdf-pager>
          <button
            type="button"
            className="reader-btn pdf-pager-btn"
            data-pdf-prev
            onClick={goPrev}
            disabled={page <= 1}
            aria-label="上一页"
          >
            <ChevronLeft size={17} strokeWidth={2} aria-hidden="true" />
            上一页
          </button>

          <form
            className="pdf-page-jump"
            onSubmit={(event) => {
              event.preventDefault();
              commitPageInput();
              const input = document.getElementById('pdf-page-input') as HTMLInputElement | null;
              input?.blur();
            }}
          >
            <span className="pdf-page-indicator" data-pdf-page-indicator>
              第 {page} / {pageCount} 页
            </span>
            <label className="pdf-page-label" htmlFor="pdf-page-input">
              跳转
            </label>
            <input
              id="pdf-page-input"
              className="pdf-page-input"
              data-pdf-page-input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={pageInput}
              onChange={(event) => setPageInput(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              onBlur={commitPageInput}
              aria-label="输入页码并回车跳转"
            />
          </form>

          <button
            type="button"
            className="reader-btn pdf-pager-btn"
            data-pdf-next
            onClick={goNext}
            disabled={page >= pageCount}
            aria-label="下一页"
          >
            下一页
            <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
          </button>
        </footer>
      ) : null}
    </div>
  );
}
