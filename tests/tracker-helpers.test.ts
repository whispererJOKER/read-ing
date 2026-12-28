import { describe, expect, it } from 'vitest';
import type { ReadingProgress } from '../src/types';
import {
  READING_LINE_RATIO,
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
  normalizeChapterWords,
  resolveRestorePlan,
  shouldFinalizeBook,
  shouldPersistSession,
  type BlockLayoutInput,
  type FrontierBlockInput,
} from '../src/hooks/trackerHelpers';

/** 构造顺序块：每块字数 words[i]，wordStart/wordEnd 累计 */
function makeBlocks(words: number[]): FrontierBlockInput[] {
  let cursor = 0;
  return words.map((count, index) => {
    const block = { id: index, wordStart: cursor, wordEnd: cursor + count };
    cursor += count;
    return block;
  });
}

function layout(id: number, top: number, bottom: number): BlockLayoutInput {
  return { id, top, bottom };
}

describe('computeFrontier · 阅读前沿与锚点', () => {
  const blocks = makeBlocks([100, 80, 120, 0, 90, 60]);
  const total = 450;

  it('阅读线以上（bottom <= line）的段落计入前沿，跨线段落不计', () => {
    const layouts = [
      layout(0, -300, 100),
      layout(1, 120, 240),
      layout(2, 260, 500),
      layout(3, 520, 560),
      layout(4, 580, 700), // bottom 700 <= 720 → 计入
      layout(5, 720, 900), // bottom 900 > 720 → 不计
    ];
    const res = computeFrontier(blocks, layouts, {
      readingLinePx: 1000 * READING_LINE_RATIO,
      topInsetPx: 64,
      atBottom: false,
      chapterWordCount: total,
    });
    // 块 0,1,2,3,4 已越过阅读线 → 前沿 = blocks[4].wordEnd = 390
    expect(res.frontierWordEnd).toBe(390);
    // 最后一个读完的「有文字」块是 4（块 3 是 0 字的图片 / 分隔线）
    expect(res.lastFinishedBlockId).toBe(4);
    // 首个 bottom > topInset 的块是 0
    expect(res.firstVisibleBlockId).toBe(0);
    // 锚点取顶部最接近 topInset(64) 的可见块：块 1 top=120（距离 56）比块 0 top=-300 更近，
    // 恢复时把块 1 顶部对齐到工具栏下方只会移动约半段，不会出现整段跳动
    expect(res.anchorBlockId).toBe(1);
    expect(res.atBottom).toBe(false);
  });

  it('滚动后 anchor 取首个可见块（工具栏遮挡线以下第一个 bottom > inset 的块）', () => {
    const layouts = [
      layout(0, -500, -200),
      layout(1, -180, -40),
      layout(2, -20, 260), // 顶部在工具栏（64）之上，但底部仍在工具栏下方 → 首个可见
      layout(3, 280, 320),
      layout(4, 340, 600),
      layout(5, 620, 800),
    ];
    const res = computeFrontier(blocks, layouts, {
      readingLinePx: 720,
      topInsetPx: 68,
      atBottom: false,
      chapterWordCount: total,
    });
    // 已越过阅读线：0,1,2,4（块 3 为 0 字）
    expect(res.frontierWordEnd).toBe(390);
    expect(res.firstVisibleBlockId).toBe(2);
    expect(res.anchorBlockId).toBe(2);
    expect(res.lastFinishedBlockId).toBe(4);
  });

  it('章末触底（4px 内）整章算读完，即使阅读线尚未越过末尾段落', () => {
    const layouts = [
      layout(0, -900, -700),
      layout(1, -680, -560),
      layout(2, -540, -300),
      layout(3, -280, -240),
      layout(4, -220, -20),
      layout(5, 0, 180),
    ];
    const res = computeFrontier(blocks, layouts, {
      readingLinePx: 720,
      topInsetPx: 68,
      atBottom: true,
      chapterWordCount: total,
    });
    expect(res.frontierWordEnd).toBe(total);
    expect(res.atBottom).toBe(true);
    // 最后一个有文字的块是 5（尽管它是 0 字图片之后的文字块）
    expect(res.lastFinishedBlockId).toBe(5);
  });

  it('触底时若末尾是图片 / 分隔线（0 字），前沿块回退到最后一个有文字的块', () => {
    const b = makeBlocks([50, 50, 0, 0]);
    const layouts = [layout(0, -100, 0), layout(1, 20, 100), layout(2, 120, 300), layout(3, 320, 340)];
    const res = computeFrontier(b, layouts, {
      readingLinePx: 720,
      topInsetPx: 68,
      atBottom: true,
      chapterWordCount: 100,
    });
    expect(res.frontierWordEnd).toBe(100);
    expect(res.lastFinishedBlockId).toBe(1);
  });

  it('没有段落越过阅读线时前沿为 0；缺少布局的块不参与计算', () => {
    const layouts = [layout(0, 730, 900), layout(1, 920, 1100)];
    const res = computeFrontier(blocks, layouts, {
      readingLinePx: 720,
      topInsetPx: 68,
      atBottom: false,
      chapterWordCount: total,
    });
    expect(res.frontierWordEnd).toBe(0);
    expect(res.lastFinishedBlockId).toBeNull();
    expect(res.firstVisibleBlockId).toBe(0);
    expect(res.anchorBlockId).toBe(0);
  });

  it('空章节安全返回 0', () => {
    const res = computeFrontier([], [], {
      readingLinePx: 720,
      topInsetPx: 68,
      atBottom: true,
      chapterWordCount: 0,
    });
    expect(res.frontierWordEnd).toBe(0);
    expect(res.anchorBlockId).toBe(0);
  });
});

describe('applyReadingDelta · 增量计算', () => {
  it('首次阅读：从 0 起算，增量 = 新前沿', () => {
    const out = applyReadingDelta({
      frontierWordEnd: 260,
      chapterWordCount: 1000,
      chapterWords: 0,
      sessionMax: 0,
    });
    expect(out.delta).toBe(260);
    expect(out.nextChapterWords).toBe(260);
    expect(out.nextSessionMax).toBe(260);
  });

  it('回看 / 重读（前沿回退）不产生负增量，也不回退历史最大前沿', () => {
    const out = applyReadingDelta({
      frontierWordEnd: 120,
      chapterWordCount: 1000,
      chapterWords: 400,
      sessionMax: 450,
    });
    expect(out.delta).toBe(0);
    expect(out.nextChapterWords).toBe(400);
    expect(out.nextSessionMax).toBe(450);
  });

  it('历史已读比本次会话最大值更大时，以历史值为基线', () => {
    const out = applyReadingDelta({
      frontierWordEnd: 520,
      chapterWordCount: 1000,
      chapterWords: 400,
      sessionMax: 200,
    });
    expect(out.delta).toBe(120);
    expect(out.nextChapterWords).toBe(520);
    expect(out.nextSessionMax).toBe(520);
  });

  it('前沿超过章字数时钳制到章字数', () => {
    const out = applyReadingDelta({
      frontierWordEnd: 5000,
      chapterWordCount: 800,
      chapterWords: 300,
      sessionMax: 300,
    });
    expect(out.frontierWordEnd).toBe(800);
    expect(out.delta).toBe(500);
    expect(out.nextChapterWords).toBe(800);
  });

  it('重复计算相同前沿不会重复计数', () => {
    const first = applyReadingDelta({
      frontierWordEnd: 300,
      chapterWordCount: 1000,
      chapterWords: 0,
      sessionMax: 0,
    });
    expect(first.delta).toBe(300);
    const second = applyReadingDelta({
      frontierWordEnd: 300,
      chapterWordCount: 1000,
      chapterWords: first.nextChapterWords,
      sessionMax: first.nextSessionMax,
    });
    expect(second.delta).toBe(0);
  });
});

describe('恢复基线 · 恢复定位不计数', () => {
  it('非顶部恢复：基线取恢复位置前沿，立即评估不产生增量', () => {
    const baseline = computeRestoreBaseline({
      history: 0,
      sessionMax: 0,
      frontierAtRestore: 420,
      atTop: false,
      chapterWordCount: 2000,
    });
    expect(baseline).toBe(420);

    const rightAfterRestore = applyReadingDelta({
      frontierWordEnd: 420,
      chapterWordCount: 2000,
      chapterWords: 0,
      sessionMax: baseline,
    });
    expect(rightAfterRestore.delta).toBe(0);

    // 继续往下读 90 字才计入 90
    const afterScroll = applyReadingDelta({
      frontierWordEnd: 510,
      chapterWordCount: 2000,
      chapterWords: 0,
      sessionMax: baseline,
    });
    expect(afterScroll.delta).toBe(90);
    expect(afterScroll.nextChapterWords).toBe(510);
  });

  it('非顶部恢复：历史已读大于恢复前沿时保留历史基线', () => {
    const baseline = computeRestoreBaseline({
      history: 800,
      sessionMax: 0,
      frontierAtRestore: 420,
      atTop: false,
      chapterWordCount: 2000,
    });
    expect(baseline).toBe(800);
  });

  it('顶部恢复：新章历史为 0 时基线保持 0，首次真实滚动可计入第一屏', () => {
    const baseline = computeRestoreBaseline({
      history: 0,
      sessionMax: 0,
      frontierAtRestore: 180,
      atTop: true,
      chapterWordCount: 2000,
    });
    expect(baseline).toBe(0);
    const out = applyReadingDelta({
      frontierWordEnd: 180,
      chapterWordCount: 2000,
      chapterWords: 0,
      sessionMax: baseline,
    });
    expect(out.delta).toBe(180);
  });

  it('顶部恢复：已读过的章节历史前沿不会被重复计入', () => {
    const baseline = computeRestoreBaseline({
      history: 600,
      sessionMax: 600,
      frontierAtRestore: 180,
      atTop: true,
      chapterWordCount: 2000,
    });
    const out = applyReadingDelta({
      frontierWordEnd: 400,
      chapterWordCount: 2000,
      chapterWords: 600,
      sessionMax: baseline,
    });
    expect(out.delta).toBe(0);
  });

  it('跳转定位（非顶部）后回看不会把跳过的内容算成新读完', () => {
    const baseline = computeRestoreBaseline({
      history: 100,
      sessionMax: 100,
      frontierAtRestore: 900,
      atTop: false,
      chapterWordCount: 2000,
    });
    expect(baseline).toBe(900);
    const out = applyReadingDelta({
      frontierWordEnd: 900,
      chapterWordCount: 2000,
      chapterWords: 100,
      sessionMax: baseline,
    });
    expect(out.delta).toBe(0);
  });
});

describe('进度百分比 / 总字数 / 完成标记', () => {
  it('computeTotalWordsRead 只累加有限非负值', () => {
    expect(computeTotalWordsRead({ 0: 120, 1: 0, 2: 380 })).toBe(500);
    expect(
      computeTotalWordsRead({
        0: 120,
        1: Number.NaN as unknown as number,
        2: -50,
        3: Number.POSITIVE_INFINITY as unknown as number,
      }),
    ).toBe(120);
    expect(computeTotalWordsRead({})).toBe(0);
  });

  it('computePercent：0 / 小数 / 封顶 100 / 非法值回退 0', () => {
    expect(computePercent(0, 1000)).toBe(0);
    expect(computePercent(250, 1000)).toBe(25);
    expect(computePercent(1200, 1000)).toBe(100);
    expect(computePercent(100, 0)).toBe(0);
    expect(computePercent(Number.NaN, 1000)).toBe(0);
    expect(displayPercent(Number.NaN)).toBe(0);
    expect(displayPercent(120)).toBe(100);
  });

  it('shouldFinalizeBook：percent >= 99.5 或末章读完时完成', () => {
    const chapters = [{ wordCount: 500 }, { wordCount: 500 }];
    expect(shouldFinalizeBook({ percent: 99.5, chapterWords: {}, chapters })).toBe(true);
    expect(shouldFinalizeBook({ percent: 99.4, chapterWords: { 1: 500 }, chapters })).toBe(true);
    expect(shouldFinalizeBook({ percent: 50, chapterWords: { 0: 500, 1: 100 }, chapters })).toBe(false);
    expect(shouldFinalizeBook({ percent: 0, chapterWords: {}, chapters: [] })).toBe(false);
  });

  it('applyWordsToProgress：更新各章字数、总字数、百分比与 finishedAt', () => {
    const chapters = [{ wordCount: 500 }, { wordCount: 500 }];
    const prev: ReadingProgress = {
      bookId: 'b1',
      chapterIndex: 0,
      anchorBlockId: 2,
      scrollRatio: 0.3,
      chapterWords: { 0: 300 },
      totalWordsRead: 300,
      percent: 30,
      lastReadAt: 1000,
    };
    const mid = applyWordsToProgress(prev, 1, 250, {
      chapters,
      totalWords: 1000,
      now: 2000,
    });
    expect(mid.chapterWords).toEqual({ 0: 300, 1: 250 });
    expect(mid.totalWordsRead).toBe(550);
    expect(mid.percent).toBe(55);
    expect(mid.lastReadAt).toBe(2000);
    expect(mid.finishedAt).toBeUndefined();
    // 不修改入参
    expect(prev.chapterWords).toEqual({ 0: 300 });

    const done = applyWordsToProgress(mid, 0, 500, { chapters, totalWords: 1000, now: 3000 });
    const final = applyWordsToProgress(done, 1, 500, { chapters, totalWords: 1000, now: 4000 });
    expect(final.chapterWords).toEqual({ 0: 500, 1: 500 });
    expect(final.totalWordsRead).toBe(1000);
    expect(final.percent).toBe(100);
    expect(final.finishedAt).toBe(4000); // percent 首次 >= 99.5 的时间
  });

  it('applyWordsToProgress：字数不回退且不超过章字数', () => {
    const chapters = [{ wordCount: 400 }];
    const prev: ReadingProgress = {
      bookId: 'b1',
      chapterIndex: 0,
      anchorBlockId: 0,
      scrollRatio: 0,
      chapterWords: { 0: 300 },
      totalWordsRead: 300,
      percent: 75,
      lastReadAt: 0,
    };
    const regress = applyWordsToProgress(prev, 0, 100, { chapters, totalWords: 400, now: 1 });
    expect(regress.chapterWords[0]).toBe(300);
    const overflow = applyWordsToProgress(prev, 0, 9999, { chapters, totalWords: 400, now: 1 });
    expect(overflow.chapterWords[0]).toBe(400);
    expect(overflow.percent).toBe(100);
  });
});

describe('会话落库阈值 / 速度 / 滚动比例 / 恢复方案', () => {
  it('会话落库阈值：activeMs < 1000 且 wordsRead = 0 不落库', () => {
    expect(shouldPersistSession(0, 0)).toBe(false);
    expect(shouldPersistSession(999, 0)).toBe(false);
    expect(shouldPersistSession(1000, 0)).toBe(true);
    expect(shouldPersistSession(500, 1)).toBe(true);
    expect(shouldPersistSession(1500, 30)).toBe(true);
    expect(shouldPersistSession(Number.NaN, 0)).toBe(false);
  });

  it('阅读速度：活跃不足 1 秒或 0 字为 0，否则 字数 ÷ 活跃分钟', () => {
    expect(computeWpm(100, 999)).toBe(0);
    expect(computeWpm(0, 60000)).toBe(0);
    expect(computeWpm(300, 60000)).toBe(300);
    expect(computeWpm(100, 30000)).toBe(200);
    expect(computeWpm(50, 120000)).toBe(25);
    expect(computeWpm(Number.NaN, 60000)).toBe(0);
  });

  it('computeScrollRatio：0..1 且安全处理无滚动空间', () => {
    expect(computeScrollRatio(0, 2000, 800)).toBe(0);
    expect(computeScrollRatio(600, 2000, 800)).toBe(0.5);
    expect(computeScrollRatio(99999, 2000, 800)).toBe(1);
    expect(computeScrollRatio(100, 600, 800)).toBe(0);
    expect(computeScrollRatio(-50, 2000, 800)).toBe(0);
  });

  it('resolveRestorePlan：anchor > 0 且元素存在 → 按段落；否则用 scrollRatio 兜底', () => {
    expect(resolveRestorePlan({ anchorBlockId: 5, scrollRatio: 0.4, anchorFound: true })).toEqual({
      mode: 'block',
      scrollRatio: 0.4,
    });
    // anchor 为 0 → 按比例
    expect(resolveRestorePlan({ anchorBlockId: 0, scrollRatio: 0.4, anchorFound: true })).toEqual({
      mode: 'ratio',
      scrollRatio: 0.4,
    });
    // anchor 找不到元素 → 按比例兜底
    expect(resolveRestorePlan({ anchorBlockId: 7, scrollRatio: 0.25, anchorFound: false })).toEqual({
      mode: 'ratio',
      scrollRatio: 0.25,
    });
    // 比例为 0 且无锚点 → 顶部
    expect(resolveRestorePlan({ anchorBlockId: 0, scrollRatio: 0, anchorFound: false })).toEqual({
      mode: 'top',
      scrollRatio: 0,
    });
    // 缺失字段 → 顶部
    expect(resolveRestorePlan({})).toEqual({ mode: 'top', scrollRatio: 0 });
  });

  it('normalizeChapterWords 过滤非法键值', () => {
    expect(normalizeChapterWords({ '0': 120, '2': 80.9, x: 10, '-1': 50, '3': -5, '4': Number.NaN })).toEqual({
      0: 120,
      2: 80,
    });
    expect(normalizeChapterWords(null)).toEqual({});
  });

  it('createInitialProgress 规范化持久化进度并重算总字数 / 百分比', () => {
    const book = { id: 'b1', totalWords: 1000, chapters: [{ wordCount: 500 }, { wordCount: 500 }] };
    const existing: ReadingProgress = {
      bookId: 'b1',
      chapterIndex: 1,
      anchorBlockId: 3,
      scrollRatio: 0.42,
      chapterWords: { 0: 500, 1: 200 },
      totalWordsRead: 999, // 故意错误，应被重算
      percent: 12,
      lastReadAt: 1234,
    };
    const p = createInitialProgress(book, 1, existing, 9999);
    expect(p.chapterIndex).toBe(1);
    expect(p.anchorBlockId).toBe(3);
    expect(p.scrollRatio).toBe(0.42);
    expect(p.totalWordsRead).toBe(700);
    expect(p.percent).toBeCloseTo(70, 5);
    expect(p.lastReadAt).toBe(1234);
    expect(p.finishedAt).toBeUndefined();

    // 无历史进度：全新进度
    const fresh = createInitialProgress(book, 99, null, 5000);
    expect(fresh.chapterIndex).toBe(1);
    expect(fresh.totalWordsRead).toBe(0);
    expect(fresh.percent).toBe(0);
    expect(fresh.lastReadAt).toBe(5000);

    // 已读完的进度保留 finishedAt
    const finished = createInitialProgress(
      book,
      1,
      { ...existing, chapterWords: { 0: 500, 1: 500 }, finishedAt: 777 },
      9999,
    );
    expect(finished.finishedAt).toBe(777);
    expect(finished.percent).toBe(100);
  });
});
