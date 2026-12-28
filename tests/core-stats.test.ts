import { describe, expect, it } from 'vitest';
import type { ReadingSession } from '../src/types';
import { computeStats, localDateKey, sessionSpeed } from '../src/lib/stats';

/** 本地时间构造（测试不依赖运行时区） */
function at(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

const NOW = at(2026, 12, 28, 15, 0);

let seq = 0;
function makeSession(
  overrides: Partial<ReadingSession> & { startedAt: number; activeMs: number; wordsRead: number },
): ReadingSession {
  seq += 1;
  const startedAt = overrides.startedAt;
  return {
    id: `s-${seq}`,
    bookId: 'book-a',
    bookTitle: 'Book A',
    language: 'zh',
    endedAt: startedAt + Math.max(0, overrides.activeMs),
    ...overrides,
  };
}

function expectFinite(value: unknown, path = 'root'): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} should be finite, got ${value}`).toBe(true);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => expectFinite(item, `${path}[${index}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) expectFinite(item, `${path}.${key}`);
  }
}

describe('localDateKey', () => {
  it('按本地日期补零输出 YYYY-MM-DD', () => {
    expect(localDateKey(at(2026, 1, 5, 23, 59))).toBe('2026-01-05');
    expect(localDateKey(at(2026, 12, 28, 0, 0))).toBe('2026-12-28');
    expect(localDateKey(Number.NaN)).toBe('');
  });
});

describe('sessionSpeed', () => {
  it('活跃不足 1 秒或字数为 0 时速度为 0', () => {
    expect(sessionSpeed({ activeMs: 999, wordsRead: 50 })).toBe(0);
    expect(sessionSpeed({ activeMs: 60_000, wordsRead: 0 })).toBe(0);
    expect(sessionSpeed({ activeMs: 0, wordsRead: 0 })).toBe(0);
  });

  it('速度 = 新读完字词 ÷ 活跃分钟', () => {
    expect(sessionSpeed({ activeMs: 1000, wordsRead: 10 })).toBeCloseTo(600, 6);
    expect(sessionSpeed({ activeMs: 60_000, wordsRead: 300 })).toBeCloseTo(300, 6);
    expect(sessionSpeed({ activeMs: 30_000, wordsRead: 150 })).toBeCloseTo(300, 6);
    expect(sessionSpeed({ activeMs: -5, wordsRead: 100 })).toBe(0);
  });
});

describe('computeStats 空数据', () => {
  it('所有字段优雅归零，daily 连续补零，无 NaN / Infinity', () => {
    const stats = computeStats([], { now: NOW, rangeDays: 14 });
    expect(stats.today).toEqual({
      activeMs: 0,
      wordsRead: 0,
      sessions: 0,
      books: 0,
      avgSpeed: 0,
      pagesApprox: 0,
      daysRead: 0,
    });
    expect(stats.week).toEqual(stats.today);
    expect(stats.allTime).toEqual(stats.today);
    expect(stats.streak).toEqual({ current: 0, longest: 0 });
    expect(stats.daily).toHaveLength(14);
    expect(stats.daily[13]).toEqual({
      date: '2026-12-28',
      label: '12/28',
      activeMs: 0,
      wordsRead: 0,
      sessions: 0,
      avgSpeed: 0,
    });
    expect(stats.daily[0].date).toBe('2026-12-15');
    expect(stats.daily[0].label).toBe('12/15');
    expect(stats.hourly).toHaveLength(24);
    expect(stats.hourly[0]).toEqual({ hour: 0, label: '00:00', activeMs: 0, wordsRead: 0 });
    expect(stats.hourly[23]).toEqual({ hour: 23, label: '23:00', activeMs: 0, wordsRead: 0 });
    expect(stats.byBook).toEqual([]);
    expect(stats.recentSessions).toEqual([]);
    expect(stats.bestDailySpeed).toBe(0);
    expect(stats.avgSessionMs).toBe(0);
    expectFinite(stats);
  });

  it('默认 rangeDays 为 14，自定义 rangeDays 生效', () => {
    expect(computeStats([], { now: NOW }).daily).toHaveLength(14);
    const week = computeStats([], { now: NOW, rangeDays: 7 });
    expect(week.daily).toHaveLength(7);
    expect(week.daily[0].date).toBe('2026-12-22');
    expect(week.daily[6].date).toBe('2026-12-28');
    const month = computeStats([], { now: NOW, rangeDays: 30 });
    expect(month.daily).toHaveLength(30);
    expect(month.daily[0].date).toBe('2026-11-29');
  });
});

describe('computeStats 聚合口径', () => {
  it('today / week / allTime 与平均速度、约当页数', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 9, 0), activeMs: 60_000, wordsRead: 300 }),
      makeSession({ startedAt: at(2026, 12, 28, 14, 0), activeMs: 30_000, wordsRead: 150 }),
      makeSession({ startedAt: at(2026, 12, 27, 21, 0), activeMs: 120_000, wordsRead: 600 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.today.activeMs).toBe(90_000);
    expect(stats.today.wordsRead).toBe(450);
    expect(stats.today.sessions).toBe(2);
    expect(stats.today.books).toBe(1);
    expect(stats.today.avgSpeed).toBeCloseTo(300, 6);
    expect(stats.today.pagesApprox).toBe(2); // 450 / 300 = 1.5 → 2
    expect(stats.today.daysRead).toBe(1);

    expect(stats.week.activeMs).toBe(210_000);
    expect(stats.week.wordsRead).toBe(1050);
    expect(stats.week.sessions).toBe(3);
    expect(stats.week.pagesApprox).toBe(4); // 1050 / 300 = 3.5 → 4
    expect(stats.week.daysRead).toBe(2);
    expect(stats.week.avgSpeed).toBeCloseTo(300, 6);

    expect(stats.allTime.activeMs).toBe(210_000);
    expect(stats.allTime.books).toBe(1);
    expect(stats.avgSessionMs).toBe(70_000);
  });

  it('活跃总时长不足 1 秒时速度记为 0，不参与最佳速度', () => {
    const short = [makeSession({ startedAt: NOW, activeMs: 800, wordsRead: 50 })];
    const stats = computeStats(short, { now: NOW });
    expect(stats.today.activeMs).toBe(800);
    expect(stats.today.wordsRead).toBe(50);
    expect(stats.today.avgSpeed).toBe(0);
    expect(stats.allTime.avgSpeed).toBe(0);
    expect(stats.daily[13].avgSpeed).toBe(0);
    expect(stats.bestDailySpeed).toBe(0);
    expect(Number.isFinite(stats.today.avgSpeed)).toBe(true);
  });

  it('同一天多条短会话累计满 1 秒后计算速度', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 10, 0), activeMs: 600, wordsRead: 10 }),
      makeSession({ startedAt: at(2026, 12, 28, 10, 1), activeMs: 600, wordsRead: 10 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.today.activeMs).toBe(1200);
    expect(stats.today.wordsRead).toBe(20);
    expect(stats.today.avgSpeed).toBeCloseTo(1000, 6); // 20 / 0.02 分钟
    expect(stats.daily[13].avgSpeed).toBeCloseTo(1000, 6);
    expect(stats.bestDailySpeed).toBeCloseTo(1000, 6);
  });

  it('week 只包含最近 7 天（含今天）', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 9), activeMs: 10_000, wordsRead: 10 }), // 今天
      makeSession({ startedAt: at(2026, 12, 22, 9), activeMs: 20_000, wordsRead: 20 }), // 6 天前，包含
      makeSession({ startedAt: at(2026, 12, 21, 23, 59), activeMs: 40_000, wordsRead: 40 }), // 7 天前，不包含
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.week.sessions).toBe(2);
    expect(stats.week.activeMs).toBe(30_000);
    expect(stats.week.wordsRead).toBe(30);
    expect(stats.week.daysRead).toBe(2);
    expect(stats.allTime.sessions).toBe(3);
    expect(stats.allTime.activeMs).toBe(70_000);
    // week 只统计最近 7 天；daily（默认 14 天）仍包含 7 天前（12-21）的会话，但不包含 14 天前（12-14）
    expect(stats.daily).toHaveLength(14);
    expect(stats.daily[0].date).toBe('2026-12-15');
    expect(stats.daily.find((d) => d.date === '2026-12-14')).toBeUndefined();
    expect(stats.daily.find((d) => d.date === '2026-12-21')?.activeMs).toBe(40_000);
    expect(stats.daily.find((d) => d.date === '2026-12-22')?.activeMs).toBe(20_000);
    expect(stats.daily.find((d) => d.date === '2026-12-28')?.activeMs).toBe(10_000);
  });
});

describe('computeStats daily 连续补零与跨月', () => {
  it('按参考日期向前补零，区间外会话不计入 daily', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 10), activeMs: 60_000, wordsRead: 300 }),
      makeSession({ startedAt: at(2026, 12, 25, 10), activeMs: 30_000, wordsRead: 300 }), // 速度 600
      makeSession({ startedAt: at(2026, 12, 15, 10), activeMs: 120_000, wordsRead: 600 }), // 第 1 天（13 天前）
      makeSession({ startedAt: at(2026, 12, 14, 10), activeMs: 120_000, wordsRead: 900 }), // 区间外
    ];
    const stats = computeStats(sessions, { now: NOW, rangeDays: 14 });
    expect(stats.daily.map((d) => d.date)).toEqual([
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
    ]);
    expect(stats.daily[0].activeMs).toBe(120_000);
    expect(stats.daily[1].activeMs).toBe(0);
    expect(stats.daily[10]).toMatchObject({
      date: '2026-12-25',
      label: '12/25',
      activeMs: 30_000,
      wordsRead: 300,
      sessions: 1,
    });
    expect(stats.daily[10].avgSpeed).toBeCloseTo(600, 6);
    expect(stats.daily[12]).toMatchObject({ date: '2026-12-27', activeMs: 0, wordsRead: 0, sessions: 0 });
    expect(stats.daily[13]).toMatchObject({ date: '2026-12-28', activeMs: 60_000, wordsRead: 300 });
    expect(stats.daily.every((d) => Number.isFinite(d.avgSpeed))).toBe(true);
  });

  it('跨年补零与标签正确', () => {
    const now = at(2026, 1, 3, 8, 0);
    const sessions = [
      makeSession({ startedAt: at(2025, 12, 31, 23, 30), activeMs: 30_000, wordsRead: 100 }),
      makeSession({ startedAt: at(2026, 1, 2, 9, 0), activeMs: 60_000, wordsRead: 100 }),
    ];
    const stats = computeStats(sessions, { now, rangeDays: 7 });
    expect(stats.daily.map((d) => d.date)).toEqual([
      '2025-12-28',
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
    expect(stats.daily.map((d) => d.label)).toEqual(['12/28', '12/29', '12/30', '12/31', '1/1', '1/2', '1/3']);
    expect(stats.daily[3].activeMs).toBe(30_000);
    expect(stats.daily[5].activeMs).toBe(60_000);
    expect(stats.today.activeMs).toBe(0);
  });
});

describe('computeStats 连续天数', () => {
  it('今天、昨天、前天都读 → 当前 3 天', () => {
    const sessions = [26, 27, 28].map((day) =>
      makeSession({ startedAt: at(2026, 12, day, 20), activeMs: 60_000, wordsRead: 100 }),
    );
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.streak).toEqual({ current: 3, longest: 3 });
  });

  it('今天未读但昨天、前天读过 → 不断签，当前 2 天', () => {
    const sessions = [26, 27].map((day) =>
      makeSession({ startedAt: at(2026, 12, day, 20), activeMs: 60_000, wordsRead: 100 }),
    );
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.today.sessions).toBe(0);
    expect(stats.streak).toEqual({ current: 2, longest: 2 });
  });

  it('今天和昨天都没读，仅前天读过 → 当前 0 天，最长 1 天', () => {
    const sessions = [makeSession({ startedAt: at(2026, 12, 26, 20), activeMs: 60_000, wordsRead: 100 })];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.streak).toEqual({ current: 0, longest: 1 });
  });

  it('中间断开：今天+昨天连续 2 天，3–5 天前连续 3 天 → current 2, longest 3', () => {
    const days = [28, 27, 25, 24, 23];
    const sessions = days.map((day) =>
      makeSession({ startedAt: at(2026, 12, day, 20), activeMs: 30_000, wordsRead: 50 }),
    );
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.streak).toEqual({ current: 2, longest: 3 });
  });

  it('历史最长可以超过当前连续', () => {
    const days = [28, 27, 26, 20, 19, 18, 17, 16];
    const sessions = days.map((day) =>
      makeSession({ startedAt: at(2026, 12, day, 8), activeMs: 30_000, wordsRead: 50 }),
    );
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.streak).toEqual({ current: 3, longest: 5 });
  });

  it('activeMs 为 0 的会话不算阅读日', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 9), activeMs: 0, wordsRead: 0 }),
      makeSession({ startedAt: at(2026, 12, 27, 9), activeMs: 60_000, wordsRead: 100 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    // 今天 activeMs 为 0 → 从昨天起算，仅 1 天
    expect(stats.streak).toEqual({ current: 1, longest: 1 });
  });

  it('跨月与跨年的连续天数', () => {
    const now = at(2026, 1, 2, 12, 0);
    const sessions = [
      makeSession({ startedAt: at(2025, 12, 31, 23, 50), activeMs: 20 * 60_000, wordsRead: 200 }),
      makeSession({ startedAt: at(2026, 1, 1, 9), activeMs: 10 * 60_000, wordsRead: 100 }),
      makeSession({ startedAt: at(2026, 1, 2, 8), activeMs: 10 * 60_000, wordsRead: 100 }),
    ];
    const stats = computeStats(sessions, { now, rangeDays: 5 });
    expect(stats.streak).toEqual({ current: 3, longest: 3 });
    expect(stats.daily.map((d) => d.date)).toEqual([
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
    ]);
  });
});

describe('computeStats 跨天归属与时段分布', () => {
  it('跨零点会话按 startedAt 归属到开始那一天', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 27, 23, 50), activeMs: 20 * 60_000, wordsRead: 200 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.today.sessions).toBe(0);
    expect(stats.today.activeMs).toBe(0);
    expect(stats.daily[12].date).toBe('2026-12-27');
    expect(stats.daily[12].activeMs).toBe(20 * 60_000);
    expect(stats.daily[12].wordsRead).toBe(200);
    expect(stats.daily[13].activeMs).toBe(0);
  });

  it('hourly 24 桶按 startedAt 的本地小时累计', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 28, 9, 15), activeMs: 30_000, wordsRead: 100 }),
      makeSession({ startedAt: at(2026, 12, 27, 9, 45), activeMs: 60_000, wordsRead: 200 }),
      makeSession({ startedAt: at(2026, 12, 20, 22, 10), activeMs: 20_000, wordsRead: 50 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.hourly).toHaveLength(24);
    expect(stats.hourly[9]).toEqual({ hour: 9, label: '09:00', activeMs: 90_000, wordsRead: 300 });
    expect(stats.hourly[22]).toEqual({ hour: 22, label: '22:00', activeMs: 20_000, wordsRead: 50 });
    expect(stats.hourly[0].activeMs).toBe(0);
    expect(stats.hourly.reduce((sum, h) => sum + h.activeMs, 0)).toBe(110_000);
  });
});

describe('computeStats 书籍明细、最近记录与最佳速度', () => {
  it('byBook 按累计活跃时长倒序聚合', () => {
    const sessions = [
      makeSession({
        bookId: 'a',
        bookTitle: '旧书名',
        startedAt: at(2026, 12, 27, 10),
        activeMs: 60_000,
        wordsRead: 300,
        endedAt: at(2026, 12, 27, 10, 1),
      }),
      makeSession({
        bookId: 'a',
        bookTitle: '新书名',
        startedAt: at(2026, 12, 28, 10),
        activeMs: 30_000,
        wordsRead: 150,
      }),
      makeSession({
        bookId: 'b',
        bookTitle: 'Book B',
        startedAt: at(2026, 12, 26, 10),
        activeMs: 120_000,
        wordsRead: 600,
      }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.byBook.map((b) => b.bookId)).toEqual(['b', 'a']);
    const b = stats.byBook[0];
    expect(b).toMatchObject({ bookId: 'b', bookTitle: 'Book B', activeMs: 120_000, wordsRead: 600, sessions: 1 });
    expect(b.avgSpeed).toBeCloseTo(300, 6);
    expect(b.lastReadAt).toBe(at(2026, 12, 26, 10) + 120_000);
    const a = stats.byBook[1];
    expect(a).toMatchObject({ bookId: 'a', bookTitle: '新书名', activeMs: 90_000, wordsRead: 450, sessions: 2 });
    expect(a.avgSpeed).toBeCloseTo(300, 6);
    expect(a.lastReadAt).toBe(at(2026, 12, 28, 10) + 30_000);
  });

  it('recentSessions 按 startedAt 倒序，最多 50 条，不修改入参', () => {
    const sessions: ReadingSession[] = [];
    for (let i = 0; i < 60; i += 1) {
      sessions.push(
        makeSession({ startedAt: NOW - i * 60_000, activeMs: 10_000 + i, wordsRead: 10 }),
      );
    }
    const originalOrder = sessions.map((s) => s.id);
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.recentSessions).toHaveLength(50);
    expect(stats.recentSessions[0].startedAt).toBe(NOW);
    expect(stats.recentSessions[49].startedAt).toBe(NOW - 49 * 60_000);
    for (let i = 1; i < stats.recentSessions.length; i += 1) {
      expect(stats.recentSessions[i - 1].startedAt).toBeGreaterThanOrEqual(stats.recentSessions[i].startedAt);
    }
    expect(sessions.map((s) => s.id)).toEqual(originalOrder);
  });

  it('bestDailySpeed 为历史所有有阅读日期的单日最高速度（不随 rangeDays 变化）', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 20, 10), activeMs: 60_000, wordsRead: 300 }), // 300
      makeSession({ startedAt: at(2026, 12, 21, 10), activeMs: 30_000, wordsRead: 300 }), // 600（历史最佳）
      makeSession({ startedAt: at(2026, 12, 22, 10), activeMs: 60_000, wordsRead: 300 }), // 300
      makeSession({ startedAt: at(2026, 12, 28, 10), activeMs: 120_000, wordsRead: 600 }), // 300
    ];
    const stats = computeStats(sessions, { now: NOW, rangeDays: 3 });
    expect(stats.daily).toHaveLength(3);
    expect(stats.daily.map((d) => d.date)).toEqual(['2026-12-26', '2026-12-27', '2026-12-28']);
    expect(stats.daily[2].avgSpeed).toBeCloseTo(300, 6);
    // 12-21 不在最近 3 天内，但仍是历史最佳单日速度
    expect(stats.bestDailySpeed).toBeCloseTo(600, 6);
  });

  it('按日合并后再计算单日速度', () => {
    const sessions = [
      makeSession({ startedAt: at(2026, 12, 21, 10), activeMs: 30_000, wordsRead: 300 }),
      makeSession({ startedAt: at(2026, 12, 21, 18), activeMs: 30_000, wordsRead: 300 }),
      makeSession({ startedAt: at(2026, 12, 28, 10), activeMs: 120_000, wordsRead: 600 }),
    ];
    const stats = computeStats(sessions, { now: NOW, rangeDays: 2 });
    // 12-21：600 字 / 1 分钟 = 600 字/分
    expect(stats.bestDailySpeed).toBeCloseTo(600, 6);
    expect(stats.daily[0]).toMatchObject({ date: '2026-12-27', activeMs: 0 });
  });

  it('忽略非法会话并钳制负数，输出始终有限', () => {
    const bad = { ...makeSession({ startedAt: NOW, activeMs: 1000, wordsRead: 10 }), startedAt: Number.NaN };
    const sessions = [
      bad,
      makeSession({ startedAt: at(2026, 12, 28, 9), activeMs: -5000, wordsRead: -10 }),
      makeSession({ startedAt: at(2026, 12, 28, 10), activeMs: 60_000, wordsRead: 300 }),
    ];
    const stats = computeStats(sessions, { now: NOW });
    expect(stats.today.sessions).toBe(2);
    expect(stats.today.activeMs).toBe(60_000);
    expect(stats.today.wordsRead).toBe(300);
    expect(stats.today.avgSpeed).toBeCloseTo(300, 6);
    expectFinite(stats);
  });
});
