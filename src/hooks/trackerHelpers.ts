/**
 * 阅读计时与字数进度的纯函数口径（不依赖 DOM / React，便于单测）。
 *
 * 口径摘要（docs/design-spec.md 4.6 / 4.8）：
 * - 阅读前沿：视口阅读线（约 72% 视口高）以上已越过的源段落，取其 block.wordEnd；
 *   章末触底（距底部 4px 内）则整章算读完。
 * - 章节增量 = max(0, 新前沿 − 历史最大前沿)，历史最大前沿 = max(ReadingProgress.chapterWords[ch], 本次会话最大值)。
 * - 恢复定位 / 跳转定位时设置基线，不把定位前的内容算成新读完；从章节顶部开始的新章基线保持历史值（首次阅读从 0 起算）。
 * - 会话落库阈值：activeMs < 1000 且 wordsRead = 0 不落库。
 */

import type { Block, ReadingProgress } from '../types';

export const READING_LINE_RATIO = 0.72;
export const BOTTOM_TOLERANCE_PX = 4;
export const SESSION_MIN_ACTIVE_MS = 1000;
export const SESSION_SAVE_INTERVAL_MS = 4000;
export const PROGRESS_SAVE_THROTTLE_MS = 600;
export const TRACKER_TICK_MS = 500;
/** 恢复定位时，锚点段落顶部与工具栏底部的额外留白 */
export const RESTORE_OFFSET_PX = 20;
export const FINISHED_PERCENT_THRESHOLD = 99.5;

export type FrontierBlockInput = Pick<Block, 'id' | 'wordStart' | 'wordEnd'>;

export interface BlockLayoutInput {
  id: number;
  /** 相对视口顶部（getBoundingClientRect().top） */
  top: number;
  /** 相对视口顶部（getBoundingClientRect().bottom） */
  bottom: number;
}

export interface FrontierOptions {
  /** 阅读线（px，视口坐标）：bottom <= readingLinePx 的段落视为已越过 */
  readingLinePx: number;
  /** 顶部工具栏遮挡线（px，视口坐标）：anchor 取第一个 bottom > topInsetPx 的段落 */
  topInsetPx: number;
  /** 是否已滚动到章末（距底部 4px 内） */
  atBottom: boolean;
  /** 本章总字数（chapter.wordCount） */
  chapterWordCount: number;
}

export interface FrontierResult {
  /** 已读完部分的章内累计字数（block.wordEnd） */
  frontierWordEnd: number;
  /** 最后一个读完的、有文字的块（书签 / 前沿块兜底） */
  lastFinishedBlockId: number | null;
  /** 视口内首个可见块（bottom > topInset） */
  firstVisibleBlockId: number | null;
  /** 恢复锚点：顶部最接近 topInset 的可见块 → 首个可见块 → 最后读完的有文字块 → 首块 */
  anchorBlockId: number;
  atBottom: boolean;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * 根据块布局计算阅读前沿与锚点（纯函数）。
 * layouts 中缺失的块视为未测量（既不算读完，也不算可见）。
 */
export function computeFrontier(
  blocks: FrontierBlockInput[],
  layouts: BlockLayoutInput[],
  opts: FrontierOptions,
): FrontierResult {
  const readingLine = isFiniteNumber(opts.readingLinePx) ? opts.readingLinePx : 0;
  const topInset = isFiniteNumber(opts.topInsetPx) ? opts.topInsetPx : 0;
  const layoutById = new Map<number, BlockLayoutInput>();
  for (const layout of layouts) layoutById.set(layout.id, layout);

  let frontierWordEnd = 0;
  let lastFinishedBlockId: number | null = null;
  let firstVisibleBlockId: number | null = null;
  // 恢复锚点：在所有可见块（bottom > topInset）中，取顶部最接近 topInset 的块。
  // 这样恢复时把该块顶部对齐到「工具栏 + 20px」产生的位移最小（最多约半段），
  // 同时仍然满足「锚点段落位于视口顶部」的契约。
  let anchorBlockId: number | null = null;
  let anchorDistance = Number.POSITIVE_INFINITY;

  for (const block of blocks) {
    const layout = layoutById.get(block.id);
    if (!layout) continue;
    const end = isFiniteNumber(block.wordEnd) ? Math.max(0, block.wordEnd) : 0;
    const start = isFiniteNumber(block.wordStart) ? Math.max(0, block.wordStart) : 0;
    if (layout.bottom <= readingLine) {
      if (end > frontierWordEnd) frontierWordEnd = end;
      // 记录「有文字」的读完块，供书签 / 锚点兜底
      if (end > start) lastFinishedBlockId = block.id;
    }
    if (layout.bottom > topInset) {
      if (firstVisibleBlockId === null) firstVisibleBlockId = block.id;
      const distance = Math.abs(layout.top - topInset);
      if (distance < anchorDistance - 1e-6) {
        anchorDistance = distance;
        anchorBlockId = block.id;
      }
    }
  }

  const lastBlock = blocks.length > 0 ? blocks[blocks.length - 1] : null;
  const lastBlockWordEnd =
    lastBlock && isFiniteNumber(lastBlock.wordEnd) ? Math.max(0, lastBlock.wordEnd) : 0;

  if (opts.atBottom) {
    const chapterTotal = isFiniteNumber(opts.chapterWordCount) ? Math.max(0, opts.chapterWordCount) : 0;
    frontierWordEnd = Math.max(frontierWordEnd, chapterTotal, lastBlockWordEnd);
    // 触底时整章读完：最后一个有文字的块即为前沿块
    let lastTextBlock: number | null = null;
    for (const block of blocks) {
      const start = isFiniteNumber(block.wordStart) ? block.wordStart : 0;
      const end = isFiniteNumber(block.wordEnd) ? block.wordEnd : 0;
      if (end > start) lastTextBlock = block.id;
    }
    if (lastTextBlock !== null) lastFinishedBlockId = lastTextBlock;
    else if (blocks.length > 0) lastFinishedBlockId = blocks[blocks.length - 1].id;
  }

  const resolvedAnchor =
    anchorBlockId ?? firstVisibleBlockId ?? lastFinishedBlockId ?? (blocks.length > 0 ? blocks[0].id : 0);

  return {
    frontierWordEnd,
    lastFinishedBlockId,
    firstVisibleBlockId,
    anchorBlockId: resolvedAnchor,
    atBottom: !!opts.atBottom,
  };
}

export interface ReadingDeltaInput {
  frontierWordEnd: number;
  chapterWordCount: number;
  /** ReadingProgress.chapterWords[chapterIndex]（历史最大前沿） */
  chapterWords: number;
  /** 本次会话在该章达到过的最大前沿（含恢复/恢复暂停时设置的基线） */
  sessionMax: number;
}

export interface ReadingDeltaResult {
  /** 本次新增读完字数（>= 0） */
  delta: number;
  /** 写回 ReadingProgress.chapterWords[chapterIndex] 的新值（永不回退，不超过章字数） */
  nextChapterWords: number;
  /** 本次会话在该章的新最大前沿 */
  nextSessionMax: number;
  /** 钳制后的前沿 */
  frontierWordEnd: number;
}

/**
 * 计算阅读增量：
 * delta = max(0, clamp(frontier, 0, cap) − max(chapterWords, sessionMax))
 */
export function applyReadingDelta(input: ReadingDeltaInput): ReadingDeltaResult {
  const cap = isFiniteNumber(input.chapterWordCount) ? Math.max(0, input.chapterWordCount) : 0;
  const rawFrontier = isFiniteNumber(input.frontierWordEnd) ? input.frontierWordEnd : 0;
  const frontier = clampNumber(rawFrontier, 0, cap);
  const history = clampNumber(isFiniteNumber(input.chapterWords) ? input.chapterWords : 0, 0, cap);
  const sessionMax = isFiniteNumber(input.sessionMax) ? Math.max(0, input.sessionMax) : 0;
  const baseline = Math.max(history, sessionMax);
  const delta = Math.max(0, frontier - baseline);
  const nextChapterWords = Math.min(cap, Math.max(history, frontier));
  const nextSessionMax = Math.max(sessionMax, frontier);
  return { delta, nextChapterWords, nextSessionMax, frontierWordEnd: frontier };
}

export interface RestoreBaselineInput {
  /** 历史 chapterWords[ch] */
  history: number;
  /** 本次会话已有的最大值 */
  sessionMax: number;
  /** 恢复滚动定位后，以该位置即时测得的前沿 */
  frontierAtRestore: number;
  /** 恢复位置是否在章节顶部（scrollTop <= 1） */
  atTop: boolean;
  /** 可选章字数上限 */
  chapterWordCount?: number;
}

/**
 * 恢复定位后的基线（写入 sessionMax，不产生任何 wordsRead 增量）：
 * - 非顶部恢复：基线至少为恢复位置的前沿（定位前的内容不算新读完）；
 * - 顶部恢复：基线保持历史值（首次进入新章时历史为 0，用户真正滚动后第一屏照常计入）。
 */
export function computeRestoreBaseline(input: RestoreBaselineInput): number {
  const cap =
    isFiniteNumber(input.chapterWordCount) && input.chapterWordCount > 0
      ? input.chapterWordCount
      : Number.POSITIVE_INFINITY;
  const history = clampNumber(isFiniteNumber(input.history) ? input.history : 0, 0, cap);
  const sessionMax = clampNumber(isFiniteNumber(input.sessionMax) ? input.sessionMax : 0, 0, cap);
  const frontier = clampNumber(
    isFiniteNumber(input.frontierAtRestore) ? input.frontierAtRestore : 0,
    0,
    cap,
  );
  return input.atTop ? Math.max(history, sessionMax) : Math.max(history, sessionMax, frontier);
}

/** 各章已读字数之和（忽略非法值） */
export function computeTotalWordsRead(chapterWords: Record<number, number> | null | undefined): number {
  if (!chapterWords || typeof chapterWords !== 'object') return 0;
  let total = 0;
  for (const key of Object.keys(chapterWords)) {
    const value = chapterWords[Number(key)];
    if (isFiniteNumber(value) && value > 0) total += Math.floor(value);
  }
  return total;
}

/** 整体进度百分比 0..100 */
export function computePercent(totalWordsRead: number, totalWords: number): number {
  if (!isFiniteNumber(totalWordsRead) || !isFiniteNumber(totalWords)) return 0;
  if (totalWords <= 0 || totalWordsRead <= 0) return 0;
  // 先乘后除，避免 550/1000*100 = 55.00000000000001 这类浮点误差
  return Math.min(100, (totalWordsRead * 100) / totalWords);
}

export interface FinalizeCheckInput {
  percent: number;
  chapterWords: Record<number, number>;
  chapters: Array<{ wordCount: number }>;
}

/** 是否应标记 finishedAt：percent >= 99.5 或末章读完 */
export function shouldFinalizeBook(input: FinalizeCheckInput): boolean {
  if (isFiniteNumber(input.percent) && input.percent >= FINISHED_PERCENT_THRESHOLD) return true;
  const chapters = input.chapters;
  if (!Array.isArray(chapters) || chapters.length === 0) return false;
  const lastIndex = chapters.length - 1;
  const lastWordCount = chapters[lastIndex]?.wordCount ?? 0;
  const lastRead = input.chapterWords[lastIndex] ?? 0;
  return lastWordCount > 0 && lastRead >= lastWordCount;
}

/** 会话是否达到落库阈值（activeMs >= 1000 或 wordsRead > 0） */
export function shouldPersistSession(activeMs: number, wordsRead: number): boolean {
  const active = isFiniteNumber(activeMs) ? activeMs : 0;
  const words = isFiniteNumber(wordsRead) ? wordsRead : 0;
  return active >= SESSION_MIN_ACTIVE_MS || words > 0;
}

/** 本次会话阅读速度（字/分钟）；活跃不足 1 秒或字数为 0 时为 0 */
export function computeWpm(wordsRead: number, activeMs: number): number {
  if (!isFiniteNumber(wordsRead) || !isFiniteNumber(activeMs)) return 0;
  if (activeMs < SESSION_MIN_ACTIVE_MS || wordsRead <= 0) return 0;
  return Math.round(wordsRead / (activeMs / 60000));
}

/** 滚动比例 0..1 */
export function computeScrollRatio(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const maxScroll = scrollHeight - clientHeight;
  if (!isFiniteNumber(maxScroll) || maxScroll <= 0) return 0;
  if (!isFiniteNumber(scrollTop)) return 0;
  return clampNumber(scrollTop / maxScroll, 0, 1);
}

/** 规范化 chapterWords 对象（只保留有限非负整数，键为数字章节索引） */
export function normalizeChapterWords(raw: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  const entries = Object.entries(raw as Record<string, unknown>);
  for (const [key, value] of entries) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0) continue;
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(n) || n <= 0) continue;
    out[index] = Math.floor(n);
  }
  return out;
}

export interface ProgressBookLike {
  id: string;
  totalWords: number;
  chapters: Array<{ wordCount: number }>;
}

/**
 * 构造（或修补）阅读进度：
 * - 保留历史 chapterWords / finishedAt / lastReadAt；
 * - 重新计算 totalWordsRead 与 percent，确保口径一致。
 */
export function createInitialProgress(
  book: ProgressBookLike,
  chapterIndex: number,
  existing?: ReadingProgress | null,
  now: number = Date.now(),
): ReadingProgress {
  const chapterCount = book.chapters.length;
  const safeChapter = chapterCount > 0 ? clampNumber(Math.floor(chapterIndex), 0, chapterCount - 1) : 0;
  const chapterWords = normalizeChapterWords(existing?.chapterWords);
  const totalWordsRead = computeTotalWordsRead(chapterWords);
  const percent = computePercent(totalWordsRead, book.totalWords);
  const anchorRaw = existing?.anchorBlockId;
  const anchorBlockId = isFiniteNumber(anchorRaw) && anchorRaw >= 0 ? Math.floor(anchorRaw) : 0;
  const ratioRaw = existing?.scrollRatio;
  const scrollRatio = isFiniteNumber(ratioRaw) ? clampNumber(ratioRaw, 0, 1) : 0;
  const finished =
    existing?.finishedAt && isFiniteNumber(existing.finishedAt)
      ? existing.finishedAt
      : shouldFinalizeBook({ percent, chapterWords, chapters: book.chapters })
        ? now
        : undefined;

  const progress: ReadingProgress = {
    bookId: book.id,
    chapterIndex: existing && numberInRange(existing.chapterIndex, 0, Math.max(0, chapterCount - 1)) ? Math.floor(existing.chapterIndex) : safeChapter,
    anchorBlockId,
    scrollRatio,
    chapterWords,
    totalWordsRead,
    percent,
    lastReadAt: existing && isFiniteNumber(existing.lastReadAt) ? existing.lastReadAt : now,
  };
  if (finished !== undefined) progress.finishedAt = finished;
  return progress;
}

function numberInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNumber(value) && value >= min && value <= max;
}

export interface ApplyWordsContext {
  chapters: Array<{ wordCount: number }>;
  totalWords: number;
  now?: number;
}

/**
 * 把某章新的已读字数写入 ReadingProgress（纯函数，不修改入参）：
 * 更新 chapterWords / totalWordsRead / percent / chapterIndex / lastReadAt / finishedAt。
 */
export function applyWordsToProgress(
  prev: ReadingProgress,
  chapterIndex: number,
  nextChapterWords: number,
  ctx: ApplyWordsContext,
): ReadingProgress {
  const now = ctx.now ?? Date.now();
  const chapterCap = ctx.chapters[chapterIndex]?.wordCount;
  const current = prev.chapterWords[chapterIndex] ?? 0;
  const clamped =
    isFiniteNumber(chapterCap) && chapterCap > 0
      ? clampNumber(isFiniteNumber(nextChapterWords) ? nextChapterWords : 0, 0, chapterCap)
      : Math.max(0, isFiniteNumber(nextChapterWords) ? nextChapterWords : 0);
  const finalWords = Math.max(Math.max(0, current), Math.floor(clamped));
  const chapterWords: Record<number, number> = { ...prev.chapterWords, [chapterIndex]: finalWords };
  const totalWordsRead = computeTotalWordsRead(chapterWords);
  const percent = computePercent(totalWordsRead, ctx.totalWords);
  const finishedAt =
    prev.finishedAt ??
    (shouldFinalizeBook({ percent, chapterWords, chapters: ctx.chapters }) ? now : undefined);
  const next: ReadingProgress = {
    ...prev,
    chapterIndex,
    chapterWords,
    totalWordsRead,
    percent,
    lastReadAt: now,
  };
  if (finishedAt !== undefined) next.finishedAt = finishedAt;
  else delete next.finishedAt;
  return next;
}

export interface RestorePlan {
  mode: 'block' | 'ratio' | 'top';
  scrollRatio: number;
}

/**
 * 恢复定位方案：
 * - anchorBlockId > 0 且元素存在 → 按段落定位；
 * - 否则（anchor 为 0 / 缺失 / 找不到元素）→ 按 scrollRatio 兜底（为 0 则回顶部）。
 */
export function resolveRestorePlan(input: {
  anchorBlockId?: number | null;
  scrollRatio?: number | null;
  anchorFound?: boolean;
}): RestorePlan {
  const ratioRaw = input.scrollRatio;
  const scrollRatio = isFiniteNumber(ratioRaw) ? clampNumber(ratioRaw, 0, 1) : 0;
  const anchor = isFiniteNumber(input.anchorBlockId) ? input.anchorBlockId : 0;
  if (anchor > 0 && input.anchorFound) return { mode: 'block', scrollRatio };
  if (scrollRatio > 0) return { mode: 'ratio', scrollRatio };
  return { mode: 'top', scrollRatio: 0 };
}

/** 阅读进度条 / 百分比展示（避免出现 NaN / 负数 / 超过 100） */
export function displayPercent(percent: number | null | undefined): number {
  if (!isFiniteNumber(percent)) return 0;
  return clampNumber(percent, 0, 100);
}
