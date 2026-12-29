/**
 * 阅读计时 / 会话 / 字数进度跟踪 hook。
 *
 * - 真实活跃计时：document 可见 + 未手动暂停 + 距最近交互 ≤ idleTimeout，每 500ms 按真实时间差累计；
 *   空闲超时自动暂停（交互自动恢复），切后台期间不计时。
 * - 会话：进入阅读器创建一条 ReadingSession，每 4s 节流持久化，暂停 / 自动暂停 / 切后台 / 切章 / 离开时 flush；
 *   activeMs < 1000 且 wordsRead = 0 的会话不落库。
 * - 字数：阅读前沿 = 视口 72% 阅读线以上已越过的源段落（[data-source-block]）的 block.wordEnd；
 *   章末触底整章算读完；增量 = max(0, 前沿 − max(历史 chapterWords[ch], 本次会话最大前沿))，
 *   仅当用户真实交互滚动后计入；恢复定位 / 跳转定位设置基线，不产生增量。
 * - 进度：约 600ms 节流持久化 ReadingProgress，切章 / 暂停 / 空闲 / 切后台 / 离开时 flush。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type {
  Book,
  Chapter,
  ReadingProgress,
  ReadingSession,
} from '../types';
import {
  BOTTOM_TOLERANCE_PX,
  PROGRESS_SAVE_THROTTLE_MS,
  READING_LINE_RATIO,
  SESSION_MIN_ACTIVE_MS,
  SESSION_SAVE_INTERVAL_MS,
  TRACKER_TICK_MS,
  applyReadingDelta,
  applyWordsToProgress,
  computeFrontier,
  computePercent,
  computeRestoreBaseline,
  computeScrollRatio,
  computeTotalWordsRead,
  computeWpm,
  createInitialProgress,
  displayPercent,
  resolveRestorePlan,
  shouldPersistSession,
  type FrontierResult,
} from './trackerHelpers';
import {
  flashSourceBlock,
  getReadingLinePx,
  getRestoreOffset,
  getToolbarBottom,
  isElementAtBottom,
  measureBlockLayouts,
  newId,
  scrollContainerToBlock,
} from '../components/reader/utils';
import type { PagedBridge } from './pagedBridge';

export interface UseReadingTrackerOptions {
  book: Book | null;
  chapterIndex: number;
  enabled: boolean;
  scrollRef: RefObject<HTMLElement | null>;
  /** 空闲自动暂停阈值（毫秒），默认 90000 */
  idleTimeoutMs: number;
  /** 会话记录的目标译文语言（启用翻译时） */
  targetLanguage?: string;
  /** 进入阅读器时已持久化的进度（用于恢复与历史最大前沿） */
  initialProgress?: ReadingProgress | null;
  /** 进入阅读器时定位的章节 */
  initialChapterIndex?: number;
  /** page 布局桥（为空或 null 时按 scroll 布局工作）；存在时前沿/恢复/跳转均由当前页驱动 */
  pagedBridge?: RefObject<PagedBridge | null> | null;
  saveProgress: (progress: ReadingProgress) => Promise<void>;
  saveSession: (session: ReadingSession) => Promise<void>;
}

export interface ReadingTrackerApi {
  /** 本次会话活跃阅读毫秒 */
  activeMs: number;
  /** 本次会话新读完字数（不含恢复 / 重读 / 跳章前内容） */
  sessionWords: number;
  /** 本次会话速度（字/分钟，四舍五入；不足 1 秒或 0 字为 0） */
  wpm: number;
  /** 本书整体进度百分比 0..100 */
  percent: number;
  /** 是否手动暂停 */
  paused: boolean;
  /** 是否因空闲自动暂停 */
  autoPaused: boolean;
  /** 当前阅读前沿块 id（最后一个读完的有文字块，书签目标） */
  frontierBlockId: number;
  /** 暂停 / 继续（自动暂停时点击视为继续） */
  togglePause(): void;
  /**
   * 跳转到指定段落并高亮闪烁：
   * - 当前章：立即滚动并返回 true；
   * - 其他章：记录待跳转目标并返回 false，由调用方切章后在本章恢复流程中完成跳转。
   */
  jumpToBlock(blockId: number, targetChapter?: number): boolean;
  /** 当前前沿块 id（书签锚点） */
  getBookmarkBlockId(): number;
  /** 立即结算并持久化进度 / 会话（best effort） */
  flush(): void;
  /**
   * 重新对齐最近一次恢复的定位（不产生字数增量）。
   * 用于译文缓存等异步内容插入导致锚点段落位置偏移后，在用户尚未交互前把锚点重新贴回工具栏下方。
   */
  reapplyRestore(): void;
  /**
   * 记录一次真实用户交互（例如 Android 音量键翻页事件）：
   * 重置空闲计时、从自动暂停恢复，并允许后续滚动按正常口径累计字数。
   */
  registerInteraction(): void;
  /**
   * 为下一次章节切换指定进入位置：
   * - edge='top'：进入该章顶部（章末按「下一页」进入下一章）；
   * - edge='bottom'：进入该章底部（章顶按「上一页」回到上一章）。
   * 定位本身不产生字数增量，下一次真实滚动才按基线计数。
   */
  prepareChapterEntry(chapterIndex: number, edge: 'top' | 'bottom'): void;
  /** 当前章的持久化进度快照（只读） */
  getProgress(): ReadingProgress | null;
  /** 重新评估当前阅读位置（分页翻页/重排后由外部调用；不触发空闲计时） */
  sync(): void;
  /** 按已持久化的进度重新定位（不产生字数增量；用于切换 scroll/page 布局后对齐位置） */
  restoreFromProgress(): void;
}

interface LastFrontierSnapshot {
  chapterIndex: number;
  blockId: number;
  wordEnd: number;
  anchorBlockId: number;
}

interface RestorePlanInternal {
  mode: 'block' | 'ratio' | 'top';
  blockId?: number;
  scrollRatio: number;
}

function measureChapter(el: HTMLElement, chapter: Chapter): { result: FrontierResult; ratio: number } {
  const layouts = measureBlockLayouts(el);
  const result = computeFrontier(chapter.blocks, layouts, {
    readingLinePx: getReadingLinePx(),
    topInsetPx: getToolbarBottom() + 4,
    atBottom: isElementAtBottom(el, BOTTOM_TOLERANCE_PX),
    chapterWordCount: chapter.wordCount,
  });
  const ratio = computeScrollRatio(el.scrollTop, el.scrollHeight, el.clientHeight);
  return { result, ratio };
}

function safeClamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function useReadingTracker(options: UseReadingTrackerOptions): ReadingTrackerApi {
  const {
    book,
    chapterIndex,
    enabled,
    scrollRef,
    initialProgress = null,
    initialChapterIndex,
    pagedBridge = null,
    saveProgress,
    saveSession,
  } = options;
  const pagedBridgeRef = pagedBridge;
  const measureCurrent = useCallback(
    (el: HTMLElement, chap: Chapter): { result: FrontierResult; ratio: number } => {
      const bridge = pagedBridgeRef?.current;
      if (bridge) {
        const measured = bridge.measure();
        return { result: measured.result, ratio: measured.ratio };
      }
      return measureChapter(el, chap);
    },
    [pagedBridgeRef],
  );

  const bookRef = useRef<Book | null>(book);
  bookRef.current = book;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const ioRef = useRef({ saveProgress, saveSession });
  ioRef.current = { saveProgress, saveSession };
  const idleTimeoutRef = useRef(90000);
  idleTimeoutRef.current =
    typeof options.idleTimeoutMs === 'number' && Number.isFinite(options.idleTimeoutMs) && options.idleTimeoutMs > 0
      ? options.idleTimeoutMs
      : 90000;
  const targetLanguageRef = useRef<string | undefined>(options.targetLanguage);
  targetLanguageRef.current = options.targetLanguage;

  // 章节与进度
  const startChapter = (() => {
    const maxIndex = book && book.chapters.length > 0 ? book.chapters.length - 1 : 0;
    const raw = initialChapterIndex ?? initialProgress?.chapterIndex ?? chapterIndex;
    return safeClamp(Math.floor(Number.isFinite(raw) ? raw : 0), 0, maxIndex);
  })();
  const chapterRef = useRef<number>(startChapter);
  const progressRef = useRef<ReadingProgress | null>(null);
  if (!progressRef.current && book) {
    const created = createInitialProgress(book, startChapter, initialProgress, Date.now());
    created.chapterIndex = startChapter;
    const total = computeTotalWordsRead(created.chapterWords);
    created.totalWordsRead = total;
    created.percent = computePercent(total, book.totalWords);
    progressRef.current = created;
  }
  const positionsRef = useRef<Record<number, { anchorBlockId: number; scrollRatio: number }>>({});
  const sessionMaxRef = useRef<Record<number, number>>({});
  const progressDirtyRef = useRef(false);
  const progressTimerRef = useRef<number | null>(null);
  const pendingJumpRef = useRef<{ blockId: number } | null>(null);
  const pendingEdgeRef = useRef<{ chapterIndex: number; edge: 'top' | 'bottom' } | null>(null);
  const lastFrontierRef = useRef<LastFrontierSnapshot | null>(null);
  const mountedRef = useRef(false);
  const hadPersistedProgressRef = useRef<boolean>(!!initialProgress);
  const restoreSeqRef = useRef(0);
  const userTouchedRestoreRef = useRef(false);
  const allowCountFromScrollRef = useRef(false);

  // 计时与会话
  const activeMsRef = useRef(0);
  const sessionWordsRef = useRef(0);
  const manualPausedRef = useRef(false);
  const autoPausedRef = useRef(false);
  const hiddenRef = useRef(false);
  const lastInteractionRef = useRef(Date.now());
  const lastInteractHandledRef = useRef(0);
  const lastTickRef = useRef(Date.now());
  /** 最近一次因用户交互自动恢复的时间（用于区分「自动恢复」与「手动暂停/继续」点击） */
  const lastAutoResumeAtRef = useRef(0);
  const sessionRef = useRef<ReadingSession | null>(null);
  const sessionDirtyRef = useRef(false);
  const lastSessionSaveRef = useRef(Date.now());

  const [ui, setUi] = useState(() => ({
    activeMs: 0,
    sessionWords: 0,
    paused: false,
    autoPaused: false,
  }));
  const [percent, setPercent] = useState<number>(() => displayPercent(progressRef.current?.percent ?? 0));
  const [frontierBlockId, setFrontierBlockId] = useState<number>(0);
  const frontierBlockIdRef = useRef(0);

  // -------------------------------------------------------------------------
  // 基础发布 / 持久化
  // -------------------------------------------------------------------------

  const publishState = useCallback(() => {
    const roundedMs = Math.round(activeMsRef.current);
    const words = sessionWordsRef.current;
    const paused = manualPausedRef.current;
    const autoPaused = autoPausedRef.current;
    setUi((prev) =>
      prev.activeMs === roundedMs &&
      prev.sessionWords === words &&
      prev.paused === paused &&
      prev.autoPaused === autoPaused
        ? prev
        : { activeMs: roundedMs, sessionWords: words, paused, autoPaused },
    );
  }, []);

  const flushSession = useCallback((force = false) => {
    const session = sessionRef.current;
    if (!session) return;
    const activeMs = Math.round(activeMsRef.current);
    const wordsRead = sessionWordsRef.current;
    session.activeMs = activeMs;
    session.wordsRead = wordsRead;
    if (!force && !sessionDirtyRef.current) return;
    if (!shouldPersistSession(activeMs, wordsRead)) return;
    const now = Date.now();
    session.endedAt = now;
    const snapshot: ReadingSession = {
      id: session.id,
      bookId: session.bookId,
      bookTitle: session.bookTitle,
      startedAt: session.startedAt,
      endedAt: now,
      activeMs,
      wordsRead,
      language: session.language,
    };
    const tz = targetLanguageRef.current;
    if (tz) snapshot.targetLanguage = tz;
    sessionDirtyRef.current = false;
    lastSessionSaveRef.current = now;
    try {
      ioRef.current.saveSession(snapshot).catch((err) => {
        console.warn('[readest] 保存阅读会话失败', err);
      });
    } catch (err) {
      console.warn('[readest] 保存阅读会话失败', err);
    }
  }, []);

  const writeProgressNow = useCallback((now: number) => {
    const current = progressRef.current;
    if (!current) return;
    const snapshot: ReadingProgress = {
      ...current,
      chapterWords: { ...current.chapterWords },
      lastReadAt: now,
    };
    current.lastReadAt = now;
    try {
      ioRef.current.saveProgress(snapshot).catch((err) => {
        console.warn('[readest] 保存阅读进度失败', err);
      });
    } catch (err) {
      console.warn('[readest] 保存阅读进度失败', err);
    }
  }, []);

  const flushProgress = useCallback(() => {
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    if (!progressDirtyRef.current) return;
    progressDirtyRef.current = false;
    writeProgressNow(Date.now());
  }, [writeProgressNow]);

  const scheduleProgressSave = useCallback(
    (delay: number = PROGRESS_SAVE_THROTTLE_MS) => {
      progressDirtyRef.current = true;
      if (progressTimerRef.current !== null) return;
      progressTimerRef.current = window.setTimeout(() => {
        progressTimerRef.current = null;
        if (progressDirtyRef.current) {
          progressDirtyRef.current = false;
          writeProgressNow(Date.now());
        }
      }, delay);
    },
    [writeProgressNow],
  );

  // -------------------------------------------------------------------------
  // 活跃计时
  // -------------------------------------------------------------------------

  /** 结算到 now 的活跃时间（不超过空闲截止点）；返回是否因此进入自动暂停 */
  const accrueActive = useCallback((now: number): boolean => {
    if (hiddenRef.current || manualPausedRef.current || autoPausedRef.current) {
      lastTickRef.current = now;
      return false;
    }
    const deadline = lastInteractionRef.current + idleTimeoutRef.current;
    const end = Math.min(now, deadline);
    if (end > lastTickRef.current) {
      activeMsRef.current += end - lastTickRef.current;
      sessionDirtyRef.current = true;
    }
    lastTickRef.current = now;
    if (now >= deadline) {
      autoPausedRef.current = true;
      return true;
    }
    return false;
  }, []);

  /** 把当前阅读位置记为本次会话基线（恢复计时 / 取消手动暂停时，暂停期间滚过的内容不计入） */
  const captureFloor = useCallback(() => {
    const el = scrollRef.current;
    const bk = bookRef.current;
    if (!el || !bk) return;
    const ch = chapterRef.current;
    const chap = bk.chapters[ch];
    if (!chap) return;
    const { result } = measureCurrent(el, chap);
    const current = sessionMaxRef.current[ch] ?? 0;
    sessionMaxRef.current[ch] = Math.min(chap.wordCount, Math.max(current, result.frontierWordEnd));
  }, [measureCurrent, scrollRef]);

  // -------------------------------------------------------------------------
  // 滚动 / 前沿评估
  // -------------------------------------------------------------------------

  const evaluateScroll = useCallback(() => {
    const el = scrollRef.current;
    const bk = bookRef.current;
    const current = progressRef.current;
    if (!el || !bk || !current) return;
    const ch = chapterRef.current;
    const chap = bk.chapters[ch];
    if (!chap) return;

    const { result, ratio } = measureCurrent(el, chap);

    positionsRef.current[ch] = { anchorBlockId: result.anchorBlockId, scrollRatio: ratio };

    const blockIdForBookmark = result.lastFinishedBlockId ?? result.anchorBlockId;
    const prevFrontier = lastFrontierRef.current;
    if (
      !prevFrontier ||
      prevFrontier.chapterIndex !== ch ||
      prevFrontier.blockId !== blockIdForBookmark ||
      prevFrontier.anchorBlockId !== result.anchorBlockId ||
      prevFrontier.wordEnd !== result.frontierWordEnd
    ) {
      lastFrontierRef.current = {
        chapterIndex: ch,
        blockId: blockIdForBookmark,
        wordEnd: result.frontierWordEnd,
        anchorBlockId: result.anchorBlockId,
      };
      if (frontierBlockIdRef.current !== blockIdForBookmark) {
        frontierBlockIdRef.current = blockIdForBookmark;
        setFrontierBlockId(blockIdForBookmark);
      }
    }

    let positionChanged = false;
    if (current.chapterIndex !== ch) {
      current.chapterIndex = ch;
      positionChanged = true;
    }
    if (current.anchorBlockId !== result.anchorBlockId) {
      current.anchorBlockId = result.anchorBlockId;
      positionChanged = true;
    }
    if (Math.abs(current.scrollRatio - ratio) > 0.0005) {
      current.scrollRatio = ratio;
      positionChanged = true;
    }

    const canCount =
      allowCountFromScrollRef.current &&
      !manualPausedRef.current &&
      !autoPausedRef.current &&
      !hiddenRef.current;

    if (canCount) {
      const history = current.chapterWords[ch] ?? 0;
      const out = applyReadingDelta({
        frontierWordEnd: result.frontierWordEnd,
        chapterWordCount: chap.wordCount,
        chapterWords: history,
        sessionMax: sessionMaxRef.current[ch] ?? 0,
      });
      sessionMaxRef.current[ch] = out.nextSessionMax;
      if (out.delta > 0) {
        const now = Date.now();
        const nextProgress = applyWordsToProgress(current, ch, out.nextChapterWords, {
          chapters: bk.chapters,
          totalWords: bk.totalWords,
          now,
        });
        nextProgress.anchorBlockId = result.anchorBlockId;
        nextProgress.scrollRatio = ratio;
        progressRef.current = nextProgress;
        progressDirtyRef.current = true;
        sessionWordsRef.current += out.delta;
        sessionDirtyRef.current = true;
        lastFrontierRef.current = {
          chapterIndex: ch,
          blockId: blockIdForBookmark,
          wordEnd: out.frontierWordEnd,
          anchorBlockId: result.anchorBlockId,
        };
        setPercent(displayPercent(nextProgress.percent));
        scheduleProgressSave();
        publishState();
        return;
      }
    }

    if (positionChanged) {
      progressDirtyRef.current = true;
      scheduleProgressSave();
    }
  }, [measureCurrent, publishState, scheduleProgressSave, scrollRef]);

  // -------------------------------------------------------------------------
  // 位置恢复 / 章节切换
  // -------------------------------------------------------------------------

  const restoreChapter = useCallback(
    (ch: number, opts: { initial: boolean; pendingJump: { blockId: number } | null }) => {
      const el = scrollRef.current;
      const bk = bookRef.current;
      const pr = progressRef.current;
      if (!el || !bk || !pr) return;
      const chap = bk.chapters[ch];
      if (!chap) return;

      const seq = ++restoreSeqRef.current;
      userTouchedRestoreRef.current = false;
      allowCountFromScrollRef.current = false;

      let plan: RestorePlanInternal;
      const jump = opts.pendingJump;
      const remembered = positionsRef.current[ch];
      const edgeRequest = pendingEdgeRef.current;
      const entryEdge = edgeRequest && edgeRequest.chapterIndex === ch ? edgeRequest.edge : null;
      if (edgeRequest && edgeRequest.chapterIndex === ch) pendingEdgeRef.current = null;

      if (jump) {
        plan = { mode: 'block', blockId: jump.blockId, scrollRatio: 0 };
      } else if (entryEdge === 'top') {
        // 整屏翻页 / 音量键：章末进入下一章顶部
        plan = { mode: 'top', scrollRatio: 0 };
      } else if (entryEdge === 'bottom') {
        // 章顶回翻：进入上一章底部（定位基线包含该位置前沿，不产生字数增量）
        plan = { mode: 'ratio', scrollRatio: 1 };
      } else if (remembered) {
        if (remembered.scrollRatio >= 0.9995) {
          // 上次停在章末 / 页底：直接回到最底部，避免锚点对齐后向上跳一大段
          plan = { mode: 'ratio', scrollRatio: 1 };
        } else if (remembered.anchorBlockId > 0) {
          plan = { mode: 'block', blockId: remembered.anchorBlockId, scrollRatio: remembered.scrollRatio };
        } else {
          plan = resolveRestorePlan({
            anchorBlockId: remembered.anchorBlockId,
            scrollRatio: remembered.scrollRatio,
            anchorFound: false,
          });
        }
      } else if (opts.initial) {
        if (pr.scrollRatio >= 0.9995) {
          plan = { mode: 'ratio', scrollRatio: 1 };
        } else {
          const anchor = pr.anchorBlockId;
          let anchorFound = false;
          if (anchor > 0) {
            anchorFound = !!el.querySelector(`[data-source-block][data-block-id="${Math.floor(anchor)}"]`);
          }
          plan = resolveRestorePlan({ anchorBlockId: anchor, scrollRatio: pr.scrollRatio, anchorFound });
          if (plan.mode === 'block') plan.blockId = anchor;
        }
      } else {
        // 用户手动切换到本次会话未访问过的章节：从顶部开始（历史 chapterWords 仍然生效）
        plan = { mode: 'top', scrollRatio: 0 };
      }

      const applyPlan = (withFlash: boolean) => {
        const container = scrollRef.current;
        const bookNow = bookRef.current;
        const progressNow = progressRef.current;
        if (!container || !bookNow || !progressNow) return;
        const chapterNow = bookNow.chapters[ch];
        if (!chapterNow) return;

        const bridge = pagedBridgeRef?.current ?? null;
        if (bridge) {
          if (plan.mode === 'block' && plan.blockId !== undefined) {
            if (!bridge.goToBlock(plan.blockId)) bridge.goToRatio(plan.scrollRatio);
          } else if (plan.mode === 'ratio') {
            bridge.goToRatio(plan.scrollRatio);
          } else {
            bridge.goToTop();
          }
        } else {
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          if (plan.mode === 'block' && plan.blockId !== undefined) {
            const found = scrollContainerToBlock(container, plan.blockId, getRestoreOffset());
            if (!found) {
              container.scrollTop = safeClamp(plan.scrollRatio * maxScroll, 0, maxScroll);
            }
          } else if (plan.mode === 'ratio') {
            container.scrollTop = safeClamp(plan.scrollRatio * maxScroll, 0, maxScroll);
          } else {
            container.scrollTop = 0;
          }
        }

        const { result, ratio } = measureCurrent(container, chapterNow);
        const atTop = bridge ? bridge.isAtTop() : container.scrollTop <= 1;
        const history = progressNow.chapterWords[ch] ?? 0;
        sessionMaxRef.current[ch] = computeRestoreBaseline({
          history,
          sessionMax: sessionMaxRef.current[ch] ?? 0,
          frontierAtRestore: result.frontierWordEnd,
          atTop,
          chapterWordCount: chapterNow.wordCount,
        });

        let changed = false;
        if (progressNow.chapterIndex !== ch) {
          progressNow.chapterIndex = ch;
          changed = true;
        }
        if (progressNow.anchorBlockId !== result.anchorBlockId) {
          progressNow.anchorBlockId = result.anchorBlockId;
          changed = true;
        }
        if (Math.abs(progressNow.scrollRatio - ratio) > 0.0005) {
          progressNow.scrollRatio = ratio;
          changed = true;
        }
        positionsRef.current[ch] = { anchorBlockId: result.anchorBlockId, scrollRatio: ratio };

        const blockIdForBookmark = result.lastFinishedBlockId ?? result.anchorBlockId;
        lastFrontierRef.current = {
          chapterIndex: ch,
          blockId: blockIdForBookmark,
          wordEnd: result.frontierWordEnd,
          anchorBlockId: result.anchorBlockId,
        };
        if (frontierBlockIdRef.current !== blockIdForBookmark) {
          frontierBlockIdRef.current = blockIdForBookmark;
          setFrontierBlockId(blockIdForBookmark);
        }

        if (changed) {
          progressDirtyRef.current = true;
          scheduleProgressSave();
        }
        if (withFlash && plan.mode === 'block' && plan.blockId !== undefined) {
          flashSourceBlock(container, plan.blockId);
        }
      };

      applyPlan(!!jump);

      const reapply = () => {
        if (restoreSeqRef.current === seq && !userTouchedRestoreRef.current) {
          applyPlan(false);
        }
      };
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          reapply();
          requestAnimationFrame(reapply);
        });
      }
      if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
        document.fonts.ready
          .then(() => {
            reapply();
          })
          .catch(() => {
            // ignore
          });
      }
    },
    [measureCurrent, pagedBridgeRef, scheduleProgressSave, scrollRef],
  );

  useLayoutEffect(() => {
    if (!enabled || !book) return;
    const ch = chapterIndex;
    const prevCh = chapterRef.current;
    const isInitial = !mountedRef.current;
    mountedRef.current = true;
    if (!isInitial && prevCh === ch) return;

    const pendingJump = pendingJumpRef.current;
    pendingJumpRef.current = null;

    if (!isInitial && prevCh !== ch) {
      // 切章前先 flush 旧章进度与会话
      flushProgress();
      flushSession(false);
    }

    chapterRef.current = ch;
    const p = progressRef.current;
    if (p) {
      // 恢复定位的基线不产生增量；首次挂载按持久化进度恢复
      restoreChapter(ch, { initial: isInitial, pendingJump });
    }
    if (isInitial && !hadPersistedProgressRef.current) {
      // 首次打开这本书：落一条初始进度（0%），书库「继续阅读」与刷新恢复都有据可依
      hadPersistedProgressRef.current = true;
      progressDirtyRef.current = true;
      scheduleProgressSave();
    }
    lastTickRef.current = Date.now();
  }, [book, chapterIndex, enabled, flushProgress, flushSession, restoreChapter, scheduleProgressSave]);

  // -------------------------------------------------------------------------
  // 交互 / 暂停 / 恢复
  // -------------------------------------------------------------------------

  const handleInteraction = useCallback(
    (
      kind: 'scroll' | 'wheel' | 'touchstart' | 'touchmove' | 'keydown' | 'pointerdown',
      fromContent = true,
    ) => {
      const now = Date.now();
      if (kind !== 'scroll' && fromContent) {
        // 内容区的真实交互：取消待执行的恢复重对齐，并允许后续滚动计数。
        // 顶栏 / 仪表 / 弹层里的点击只重置空闲计时，不影响恢复对齐。
        userTouchedRestoreRef.current = true;
        allowCountFromScrollRef.current = true;
      }
      const isDiscrete = kind === 'keydown' || kind === 'pointerdown' || kind === 'touchstart';
      if (!isDiscrete && now - lastInteractHandledRef.current < 100) return;
      lastInteractHandledRef.current = now;
      lastInteractionRef.current = now;
      if (hiddenRef.current || manualPausedRef.current) return;
      if (autoPausedRef.current) {
        // 自动暂停后的首次交互（滚动 / 按键 / 点击）直接恢复计时；
        // 不在此处重设基线：空闲期间没有滚动，恢复时触发的滚动应按暂停前的前沿正常计入。
        autoPausedRef.current = false;
        lastAutoResumeAtRef.current = now;
        lastTickRef.current = now;
        publishState();
      }
    },
    [publishState],
  );

  const togglePause = useCallback(() => {
    const now = Date.now();
    // 自动暂停后点击 HUD 暂停按钮或按 P：pointerdown / keydown 已将计时自动恢复，
    // 这里把紧随其后的 toggle 视为「继续」，而不是又手动暂停。
    if (
      !manualPausedRef.current &&
      !autoPausedRef.current &&
      now - lastAutoResumeAtRef.current < 350
    ) {
      lastInteractionRef.current = now;
      lastTickRef.current = now;
      publishState();
      return;
    }
    if (manualPausedRef.current) {
      manualPausedRef.current = false;
      autoPausedRef.current = false;
      lastInteractionRef.current = now;
      lastTickRef.current = now;
      captureFloor();
      publishState();
      return;
    }
    if (autoPausedRef.current) {
      autoPausedRef.current = false;
      lastInteractionRef.current = now;
      lastTickRef.current = now;
      publishState();
      return;
    }
    // 手动暂停：先结算到当前时刻
    if (!hiddenRef.current) {
      const deadline = lastInteractionRef.current + idleTimeoutRef.current;
      const end = Math.min(now, deadline);
      if (end > lastTickRef.current) {
        activeMsRef.current += end - lastTickRef.current;
        sessionDirtyRef.current = true;
      }
    }
    manualPausedRef.current = true;
    autoPausedRef.current = false;
    lastTickRef.current = now;
    publishState();
    flushProgress();
    flushSession(false);
  }, [captureFloor, flushProgress, flushSession, publishState]);

  const jumpToBlock = useCallback(
    (blockId: number, targetChapter?: number): boolean => {
      const el = scrollRef.current;
      const bk = bookRef.current;
      if (!el || !bk) return true;
      if (targetChapter !== undefined && targetChapter !== chapterRef.current) {
        pendingJumpRef.current = { blockId };
        return false;
      }
      const ch = chapterRef.current;
      const chap = bk.chapters[ch];
      if (!chap || !chap.blocks.some((b) => b.id === blockId)) return true;

      restoreSeqRef.current += 1;
      userTouchedRestoreRef.current = true;
      allowCountFromScrollRef.current = false;
      const bridge = pagedBridgeRef?.current ?? null;
      const found = bridge ? bridge.goToBlock(blockId) : scrollContainerToBlock(el, blockId, getRestoreOffset());
      if (found) flashSourceBlock(el, blockId);
      if (!found) return true;

      const { result, ratio } = measureCurrent(el, chap);
      const pr = progressRef.current;
      if (pr) {
        const atTop = el.scrollTop <= 1;
        sessionMaxRef.current[ch] = computeRestoreBaseline({
          history: pr.chapterWords[ch] ?? 0,
          sessionMax: sessionMaxRef.current[ch] ?? 0,
          frontierAtRestore: result.frontierWordEnd,
          atTop,
          chapterWordCount: chap.wordCount,
        });
        pr.chapterIndex = ch;
        pr.anchorBlockId = result.anchorBlockId;
        pr.scrollRatio = ratio;
        positionsRef.current[ch] = { anchorBlockId: result.anchorBlockId, scrollRatio: ratio };
        progressDirtyRef.current = true;
        scheduleProgressSave();
      }
      const blockIdForBookmark = result.lastFinishedBlockId ?? result.anchorBlockId;
      lastFrontierRef.current = {
        chapterIndex: ch,
        blockId: blockIdForBookmark,
        wordEnd: result.frontierWordEnd,
        anchorBlockId: result.anchorBlockId,
      };
      if (frontierBlockIdRef.current !== blockIdForBookmark) {
        frontierBlockIdRef.current = blockIdForBookmark;
        setFrontierBlockId(blockIdForBookmark);
      }
      return true;
    },
    [measureCurrent, pagedBridgeRef, scheduleProgressSave, scrollRef],
  );

  const getBookmarkBlockId = useCallback((): number => {
    const f = lastFrontierRef.current;
    if (f && f.chapterIndex === chapterRef.current) return f.blockId;
    const p = progressRef.current;
    if (p && p.chapterIndex === chapterRef.current && p.anchorBlockId > 0) return p.anchorBlockId;
    const bk = bookRef.current;
    const first = bk?.chapters[chapterRef.current]?.blocks[0];
    return first ? first.id : 0;
  }, []);

  const flush = useCallback(() => {
    const now = Date.now();
    if (!hiddenRef.current) accrueActive(now);
    flushProgress();
    flushSession(false);
    publishState();
  }, [accrueActive, flushProgress, flushSession, publishState]);

  const getProgress = useCallback((): ReadingProgress | null => {
    const p = progressRef.current;
    return p ? { ...p, chapterWords: { ...p.chapterWords } } : null;
  }, []);

  const registerInteraction = useCallback(() => {
    handleInteraction('keydown', true);
  }, [handleInteraction]);

  const prepareChapterEntry = useCallback((target: number, edge: 'top' | 'bottom') => {
    pendingEdgeRef.current = { chapterIndex: Math.floor(target), edge };
  }, []);

  const reapplyRestore = useCallback(() => {
    if (userTouchedRestoreRef.current) return;
    if (!progressRef.current) return;
    if (!enabledRef.current) return;
    restoreChapter(chapterRef.current, { initial: true, pendingJump: null });
  }, [restoreChapter]);

  const sync = useCallback(() => {
    evaluateScroll();
  }, [evaluateScroll]);

  const restoreFromProgress = useCallback(() => {
    if (!progressRef.current || !enabledRef.current) return;
    restoreChapter(chapterRef.current, { initial: true, pendingJump: null });
  }, [restoreChapter]);

  // -------------------------------------------------------------------------
  // 生命周期：会话 / 计时器 / 交互 / 可见性 / 卸载
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!enabled || !book) return;
    const bookId = book.id;

    if (!sessionRef.current || sessionRef.current.bookId !== bookId) {
      const now = Date.now();
      sessionRef.current = {
        id: newId(),
        bookId,
        bookTitle: book.title,
        startedAt: now,
        endedAt: now,
        activeMs: 0,
        wordsRead: 0,
        language: book.language,
      };
      activeMsRef.current = 0;
      sessionWordsRef.current = 0;
      sessionDirtyRef.current = false;
      manualPausedRef.current = false;
      autoPausedRef.current = false;
      lastSessionSaveRef.current = now;
    }

    hiddenRef.current = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const startNow = Date.now();
    lastTickRef.current = startNow;
    lastInteractionRef.current = startNow;
    lastInteractHandledRef.current = 0;
    publishState();

    const container = scrollRef.current;
    let rafId = 0;

    const scheduleScrollEval = () => {
      if (typeof requestAnimationFrame !== 'function') {
        evaluateScroll();
        return;
      }
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        evaluateScroll();
      });
    };

    const isChromeTarget = (event: Event): boolean => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return false;
      return !!target.closest(
        '[data-reader-toolbar], .reader-hud-wrap, .reader-overlay, .reader-ai-layer, [data-ai-modal]',
      );
    };
    const onScroll = () => {
      handleInteraction('scroll');
      scheduleScrollEval();
    };
    const onWheel = (event: WheelEvent) => handleInteraction('wheel', !isChromeTarget(event));
    const onTouchStart = (event: TouchEvent) => handleInteraction('touchstart', !isChromeTarget(event));
    const onTouchMove = (event: TouchEvent) => handleInteraction('touchmove', !isChromeTarget(event));
    const onKeyDown = (event: KeyboardEvent) => handleInteraction('keydown', !isChromeTarget(event));
    const onPointerDown = (event: PointerEvent) => handleInteraction('pointerdown', !isChromeTarget(event));

    container?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      const now = Date.now();
      if (document.visibilityState === 'hidden') {
        if (hiddenRef.current) return;
        accrueActive(now);
        hiddenRef.current = true;
        lastTickRef.current = now;
        flushProgress();
        flushSession(false);
        publishState();
        return;
      }
      if (!hiddenRef.current) return;
      hiddenRef.current = false;
      lastTickRef.current = now;
      // 回到前台：距上次交互已超过空闲阈值则保持 / 进入自动暂停，等待用户交互恢复
      if (!manualPausedRef.current && now - lastInteractionRef.current > idleTimeoutRef.current) {
        autoPausedRef.current = true;
      }
      publishState();
    };

    const onPageHide = () => {
      const now = Date.now();
      if (!hiddenRef.current) {
        accrueActive(now);
        hiddenRef.current = true;
      }
      lastTickRef.current = now;
      flushProgress();
      flushSession(false);
    };

    const onBeforeUnload = () => {
      flushProgress();
      flushSession(false);
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);

    const tickId = window.setInterval(() => {
      const now = Date.now();
      if (hiddenRef.current) {
        lastTickRef.current = now;
        return;
      }
      if (manualPausedRef.current || autoPausedRef.current) {
        lastTickRef.current = now;
        return;
      }
      const becameAutoPaused = accrueActive(now);
      if (becameAutoPaused) {
        publishState();
        flushProgress();
        flushSession(false);
        return;
      }
      publishState();
      if (sessionDirtyRef.current && now - lastSessionSaveRef.current >= SESSION_SAVE_INTERVAL_MS) {
        flushSession(false);
      }
    }, TRACKER_TICK_MS);

    return () => {
      container?.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.clearInterval(tickId);
      if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);

      // 离开阅读器：结算并 best-effort 保存
      const leaveNow = Date.now();
      if (!hiddenRef.current) accrueActive(leaveNow);
      flushProgress();
      flushSession(false);
    };
    // 仅在书切换 / 可用状态变化时重建会话与监听（evaluateScroll 等通过 refs 读取最新状态）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, book?.id]);

  const wpm = computeWpm(ui.sessionWords, ui.activeMs);

  return {
    activeMs: ui.activeMs,
    sessionWords: ui.sessionWords,
    wpm,
    percent,
    paused: ui.paused,
    autoPaused: ui.autoPaused,
    frontierBlockId,
    togglePause,
    jumpToBlock,
    getBookmarkBlockId,
    flush,
    reapplyRestore,
    registerInteraction,
    prepareChapterEntry,
    getProgress,
    sync,
    restoreFromProgress,
  };
}

export { SESSION_MIN_ACTIVE_MS, READING_LINE_RATIO };
