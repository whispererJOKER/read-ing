/**
 * 整屏翻页（音量键 / Page 翻页）的纯决策函数，不依赖 DOM 与 React。
 *
 * 规则：
 * - next：距章末 4px 内且有下一章 → 进入下一章顶部；否则向下滚动一屏（默认 0.85 视口高）；
 *   最后一章章末 → 无操作（边界安全）；
 * - prev：在章顶附近（4px 内）且有上一章 → 进入上一章底部（自然回翻，可在上一章继续向上翻）；
 *   第一章章顶 → 无操作；否则向上滚动一屏；
 * - 非法 direction → 无操作。
 */

import { clampNumber } from './trackerHelpers';

export const PAGE_TURN_RATIO = 0.85;
export const CHAPTER_EDGE_TOLERANCE_PX = 4;

export type PageTurnDirection = 'next' | 'prev';
export type ChapterEdge = 'top' | 'bottom';

export type PageTurnPlan =
  | { action: 'scroll'; direction: PageTurnDirection; fraction: number }
  | { action: 'chapter'; direction: PageTurnDirection; targetChapter: number; edge: ChapterEdge }
  | { action: 'none'; reason: 'boundary' | 'unknown' };

export interface PageTurnInput {
  /** 事件 detail.direction（任意未知值都安全忽略） */
  direction: unknown;
  /** 当前滚动位置（scrollTop） */
  scrollTop: number;
  /** 最大可滚动距离 = scrollHeight - clientHeight（可为 0） */
  maxScroll: number;
  /** 当前章节索引（从 0 开始） */
  chapterIndex: number;
  /** 总章节数 */
  chapterCount: number;
  /** 整屏滚动比例，默认 0.85（与键盘 Space 一致） */
  stepRatio?: number;
  /** 章末 / 章顶判定容差，默认 4px */
  edgeTolerancePx?: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 计算一次翻页动作（纯函数）：
 * - scroll：调用方按 fraction × 视口高度滚动；
 * - chapter：调用方切到 targetChapter 并定位到 edge（top / bottom）；
 * - none：边界或非法输入，调用方不滚动、不切章、不报错。
 */
export function planPageTurn(input: PageTurnInput): PageTurnPlan {
  const direction = input.direction;
  if (direction !== 'next' && direction !== 'prev') {
    return { action: 'none', reason: 'unknown' };
  }

  const count = isFiniteNumber(input.chapterCount) ? Math.max(0, Math.floor(input.chapterCount)) : 0;
  const rawIndex = isFiniteNumber(input.chapterIndex) ? Math.floor(input.chapterIndex) : 0;
  const chapterIndex = count > 0 ? clampNumber(rawIndex, 0, count - 1) : 0;
  const rawTop = isFiniteNumber(input.scrollTop) ? input.scrollTop : 0;
  const maxScroll = isFiniteNumber(input.maxScroll) ? Math.max(0, input.maxScroll) : 0;
  const scrollTop = clampNumber(rawTop, 0, Math.max(0, maxScroll));
  const tolerance = isFiniteNumber(input.edgeTolerancePx)
    ? Math.max(0, input.edgeTolerancePx)
    : CHAPTER_EDGE_TOLERANCE_PX;
  const stepRatio = isFiniteNumber(input.stepRatio)
    ? clampNumber(input.stepRatio, 0.05, 1)
    : PAGE_TURN_RATIO;

  // 内容不足一屏（maxScroll = 0）视为同时位于章顶与章末，优先按“章末 / 章顶”处理切章
  const atTop = scrollTop <= tolerance;
  const atBottom = maxScroll <= 0 ? true : scrollTop >= maxScroll - tolerance;

  if (direction === 'next') {
    if (atBottom) {
      if (count > 0 && chapterIndex < count - 1) {
        return { action: 'chapter', direction: 'next', targetChapter: chapterIndex + 1, edge: 'top' };
      }
      return { action: 'none', reason: 'boundary' };
    }
    return { action: 'scroll', direction: 'next', fraction: stepRatio };
  }

  // direction === 'prev'
  if (atTop) {
    if (count > 0 && chapterIndex > 0) {
      return { action: 'chapter', direction: 'prev', targetChapter: chapterIndex - 1, edge: 'bottom' };
    }
    return { action: 'none', reason: 'boundary' };
  }
  return { action: 'scroll', direction: 'prev', fraction: -stepRatio };
}

/** 从音量键事件 detail 中安全提取 direction（非法结构返回 null） */
export function parseVolumeKeyDirection(detail: unknown): PageTurnDirection | null {
  if (!detail || typeof detail !== 'object') return null;
  const direction = (detail as { direction?: unknown }).direction;
  return direction === 'next' || direction === 'prev' ? direction : null;
}
