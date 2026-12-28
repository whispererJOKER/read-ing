import { describe, expect, it } from 'vitest';
import {
  CHAPTER_EDGE_TOLERANCE_PX,
  PAGE_TURN_RATIO,
  parseVolumeKeyDirection,
  planPageTurn,
  type PageTurnInput,
} from '../src/hooks/pagingHelpers';

function base(overrides: Partial<PageTurnInput> = {}): PageTurnInput {
  return {
    direction: 'next',
    scrollTop: 400,
    maxScroll: 1200,
    chapterIndex: 1,
    chapterCount: 5,
    ...overrides,
  };
}

describe('planPageTurn · 音量键整屏翻页', () => {
  it('常量：默认步长 0.85 视口高、章边缘容差 4px', () => {
    expect(PAGE_TURN_RATIO).toBe(0.85);
    expect(CHAPTER_EDGE_TOLERANCE_PX).toBe(4);
  });

  it('next 在章节中部：向下滚动一屏（默认 0.85）', () => {
    expect(planPageTurn(base())).toEqual({ action: 'scroll', direction: 'next', fraction: 0.85 });
  });

  it('next 在章末 4px 内且有下一章：进入下一章顶部', () => {
    const res = planPageTurn(base({ scrollTop: 1197, maxScroll: 1200, chapterIndex: 1, chapterCount: 5 }));
    expect(res).toEqual({ action: 'chapter', direction: 'next', targetChapter: 2, edge: 'top' });
    // 正好在底部
    expect(planPageTurn(base({ scrollTop: 1200, maxScroll: 1200 }))).toEqual({
      action: 'chapter',
      direction: 'next',
      targetChapter: 2,
      edge: 'top',
    });
  });

  it('next 距离章末超过 4px：仍然只是滚动，不切章', () => {
    const res = planPageTurn(base({ scrollTop: 1195, maxScroll: 1200 }));
    expect(res).toEqual({ action: 'scroll', direction: 'next', fraction: 0.85 });
  });

  it('next 在最后一章章末：边界安全无操作', () => {
    const res = planPageTurn(base({ scrollTop: 1200, maxScroll: 1200, chapterIndex: 4, chapterCount: 5 }));
    expect(res).toEqual({ action: 'none', reason: 'boundary' });
  });

  it('next 在单章书章末：无操作', () => {
    const res = planPageTurn(base({ scrollTop: 1200, maxScroll: 1200, chapterIndex: 0, chapterCount: 1 }));
    expect(res).toEqual({ action: 'none', reason: 'boundary' });
  });

  it('next 内容不足一屏（maxScroll <= 0）且有下一章：直接进入下一章顶部', () => {
    const res = planPageTurn(base({ scrollTop: 0, maxScroll: 0, chapterIndex: 0, chapterCount: 3 }));
    expect(res).toEqual({ action: 'chapter', direction: 'next', targetChapter: 1, edge: 'top' });
  });

  it('prev 在章节中部：向上滚动一屏（-0.85）', () => {
    expect(planPageTurn(base({ direction: 'prev', scrollTop: 500 }))).toEqual({
      action: 'scroll',
      direction: 'prev',
      fraction: -0.85,
    });
  });

  it('prev 在章顶 4px 内且有上一章：进入上一章底部', () => {
    expect(planPageTurn(base({ direction: 'prev', scrollTop: 0 }))).toEqual({
      action: 'chapter',
      direction: 'prev',
      targetChapter: 0,
      edge: 'bottom',
    });
    expect(planPageTurn(base({ direction: 'prev', scrollTop: 4 }))).toEqual({
      action: 'chapter',
      direction: 'prev',
      targetChapter: 0,
      edge: 'bottom',
    });
  });

  it('prev 距离章顶超过 4px：只是向上滚动，不切章', () => {
    expect(planPageTurn(base({ direction: 'prev', scrollTop: 5 }))).toEqual({
      action: 'scroll',
      direction: 'prev',
      fraction: -0.85,
    });
  });

  it('prev 在第一章章顶：边界安全无操作', () => {
    const res = planPageTurn(base({ direction: 'prev', scrollTop: 0, chapterIndex: 0, chapterCount: 5 }));
    expect(res).toEqual({ action: 'none', reason: 'boundary' });
  });

  it('prev 单章书章顶：无操作', () => {
    const res = planPageTurn(base({ direction: 'prev', scrollTop: 2, chapterIndex: 0, chapterCount: 1 }));
    expect(res).toEqual({ action: 'none', reason: 'boundary' });
  });

  it('prev 内容不足一屏且不是第一章：进入上一章底部', () => {
    const res = planPageTurn(base({ direction: 'prev', scrollTop: 0, maxScroll: 0, chapterIndex: 2, chapterCount: 5 }));
    expect(res).toEqual({ action: 'chapter', direction: 'prev', targetChapter: 1, edge: 'bottom' });
  });

  it('非法 / 缺失的 direction：安全忽略', () => {
    for (const direction of [undefined, null, '', 'left', 'NEXT', 1, {}]) {
      expect(planPageTurn(base({ direction }))).toEqual({ action: 'none', reason: 'unknown' });
    }
  });

  it('自定义步长与容差生效，步长被钳制在 0.05..1', () => {
    expect(planPageTurn(base({ stepRatio: 0.8 }))).toEqual({ action: 'scroll', direction: 'next', fraction: 0.8 });
    expect(planPageTurn(base({ stepRatio: 0.01 }))).toEqual({ action: 'scroll', direction: 'next', fraction: 0.05 });
    expect(planPageTurn(base({ stepRatio: 5 }))).toEqual({ action: 'scroll', direction: 'next', fraction: 1 });
    expect(planPageTurn(base({ direction: 'prev', scrollTop: 9, edgeTolerancePx: 10 }))).toEqual({
      action: 'chapter',
      direction: 'prev',
      targetChapter: 0,
      edge: 'bottom',
    });
  });

  it('scrollTop / chapterIndex 越界时安全钳制', () => {
    expect(planPageTurn(base({ direction: 'prev', scrollTop: -50 }))).toEqual({
      action: 'chapter',
      direction: 'prev',
      targetChapter: 0,
      edge: 'bottom',
    });
    expect(planPageTurn(base({ scrollTop: 99999, maxScroll: 1200, chapterIndex: 1, chapterCount: 5 }))).toEqual({
      action: 'chapter',
      direction: 'next',
      targetChapter: 2,
      edge: 'top',
    });
    // 章节索引越界：按最后一章处理
    expect(planPageTurn(base({ scrollTop: 1200, maxScroll: 1200, chapterIndex: 99, chapterCount: 5 }))).toEqual({
      action: 'none',
      reason: 'boundary',
    });
    // 空章节列表：章顶向上翻页安全无操作
    expect(planPageTurn(base({ direction: 'prev', chapterCount: 0, scrollTop: 0 }))).toEqual({
      action: 'none',
      reason: 'boundary',
    });
    // 非法数值回退为 0 / 无操作
    expect(
      planPageTurn(base({ scrollTop: Number.NaN, maxScroll: Number.NaN, chapterIndex: Number.NaN })),
    ).toEqual({ action: 'chapter', direction: 'next', targetChapter: 1, edge: 'top' });
  });
});

describe('parseVolumeKeyDirection · 事件 detail 解析', () => {
  it('合法 direction 原样返回', () => {
    expect(parseVolumeKeyDirection({ direction: 'next' })).toBe('next');
    expect(parseVolumeKeyDirection({ direction: 'prev' })).toBe('prev');
  });

  it('非法结构 / 未知值返回 null', () => {
    expect(parseVolumeKeyDirection(null)).toBeNull();
    expect(parseVolumeKeyDirection(undefined)).toBeNull();
    expect(parseVolumeKeyDirection('next')).toBeNull();
    expect(parseVolumeKeyDirection(42)).toBeNull();
    expect(parseVolumeKeyDirection({})).toBeNull();
    expect(parseVolumeKeyDirection({ direction: 'up' })).toBeNull();
    expect(parseVolumeKeyDirection({ direction: 1 })).toBeNull();
  });
});
