import type {
  BookStats,
  DailyStat,
  HourBucket,
  PeriodStats,
  ReadingSession,
  ReadingStats,
  StatsOptions,
  StreakInfo,
} from '../types';
import { pagesApprox } from './words';

export type { BookStats, DailyStat, HourBucket, PeriodStats, ReadingStats, StreakInfo, StatsOptions } from '../types';

/**
 * 阅读统计引擎（纯函数）
 *
 * 口径（docs/design-spec.md 4.6）：
 * - 活跃时间 = 会话的 activeMs 之和（仅阅读器真实计时）；
 * - 新读完字词 = 会话的 wordsRead 之和（回看 / 重读不重复计，由阅读器保证）；
 * - 速度 = 新读完字词 ÷ 活跃分钟；活跃总时长不足 1 秒或字词为 0 时记为 0；
 * - 会话按 startedAt 的本地日期归属到某一天；跨零点不拆分；
 * - 连续天数：当天 activeMs > 0 即算有阅读；今天未读但昨天有阅读时从昨天往前数。
 */

const DAY_MS = 86_400_000;
const DEFAULT_RANGE_DAYS = 14;
const MAX_RANGE_DAYS = 366;
const WEEK_DAYS = 7;
const MAX_RECENT_SESSIONS = 50;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function safeNonNegative(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

function cleanNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 本地日期键 YYYY-MM-DD */
export function localDateKey(ts: number): string {
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 本地日期对应的「天序号」（UTC 正午计算，规避夏令时） */
function localDayNumber(ts: number): number {
  const d = new Date(ts);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}

/** 本地当天 00:00 的时间戳（按日历加减天数，DST 安全） */
function localDayStart(ts: number, dayOffset = 0): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  if (dayOffset !== 0) d.setDate(d.getDate() + dayOffset);
  return d.getTime();
}

/**
 * 单条会话速度（字词/分钟）：
 * 活跃不足 1 秒或字词为 0 时记为 0。
 */
export function sessionSpeed(session: Pick<ReadingSession, 'activeMs' | 'wordsRead'>): number {
  return speedOf(safeNonNegative(session?.wordsRead), safeNonNegative(session?.activeMs));
}

function speedOf(wordsRead: number, activeMs: number): number {
  if (wordsRead <= 0 || activeMs < 1000) return 0;
  const speed = wordsRead / (activeMs / 60_000);
  return Number.isFinite(speed) ? speed : 0;
}

interface CleanSession {
  raw: ReadingSession;
  bookId: string;
  bookTitle: string;
  startedAt: number;
  endedAt: number;
  activeMs: number;
  wordsRead: number;
  dateKey: string;
}

function sessionEnd(startedAt: number, endedAt: unknown): number {
  const end = typeof endedAt === 'number' && Number.isFinite(endedAt) ? endedAt : startedAt;
  return Math.max(startedAt, end);
}

function makePeriod(list: CleanSession[]): PeriodStats {
  let activeMs = 0;
  let wordsRead = 0;
  const books = new Set<string>();
  const days = new Set<string>();
  for (const s of list) {
    activeMs += s.activeMs;
    wordsRead += s.wordsRead;
    books.add(s.bookId);
    days.add(s.dateKey);
  }
  return {
    activeMs,
    wordsRead,
    sessions: list.length,
    books: books.size,
    avgSpeed: speedOf(wordsRead, activeMs),
    pagesApprox: pagesApprox(wordsRead),
    daysRead: days.size,
  };
}

function computeStreak(dayActiveMs: Map<number, number>, now: number): StreakInfo {
  const readDays: number[] = [];
  for (const [day, ms] of dayActiveMs) {
    if (ms > 0) readDays.push(day);
  }
  if (readDays.length === 0) return { current: 0, longest: 0 };

  const has = (day: number) => (dayActiveMs.get(day) ?? 0) > 0;

  // 当前连续：今天有阅读从今天起算；否则若昨天有阅读从昨天起算；否则 0
  const todayNum = localDayNumber(now);
  let cursor: number | null = has(todayNum) ? todayNum : has(todayNum - 1) ? todayNum - 1 : null;
  let current = 0;
  while (cursor !== null && has(cursor)) {
    current += 1;
    cursor -= 1;
  }

  // 历史最长：按天序号排序后统计最长连续段
  readDays.sort((a, b) => a - b);
  let longest = 1;
  let run = 1;
  for (let i = 1; i < readDays.length; i += 1) {
    if (readDays[i] === readDays[i - 1] + 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longest) longest = run;
  }
  return { current, longest };
}

/**
 * 计算阅读统计。
 * @param sessions 全部历史会话（任意顺序，不会被修改）
 * @param opts.now 参考「现在」的时间戳（默认 Date.now()）；opts.rangeDays 为 daily 覆盖天数（默认 14）
 */
export function computeStats(sessions: ReadingSession[], opts: StatsOptions = {}): ReadingStats {
  const now = typeof opts.now === 'number' && Number.isFinite(opts.now) ? opts.now : Date.now();
  const rawRange = typeof opts.rangeDays === 'number' && Number.isFinite(opts.rangeDays) ? Math.round(opts.rangeDays) : DEFAULT_RANGE_DAYS;
  const rangeDays = Math.min(MAX_RANGE_DAYS, Math.max(1, rawRange));

  const clean: CleanSession[] = [];
  for (const raw of Array.isArray(sessions) ? sessions : []) {
    if (!raw || typeof raw !== 'object') continue;
    const startedAt = cleanNumber(raw.startedAt, NaN);
    if (!Number.isFinite(startedAt)) continue;
    clean.push({
      raw,
      bookId: typeof raw.bookId === 'string' ? raw.bookId : '',
      bookTitle: typeof raw.bookTitle === 'string' ? raw.bookTitle : '',
      startedAt,
      endedAt: sessionEnd(startedAt, raw.endedAt),
      activeMs: safeNonNegative(raw.activeMs),
      wordsRead: safeNonNegative(raw.wordsRead),
      dateKey: localDateKey(startedAt),
    });
  }

  const todayKey = localDateKey(now);
  const todayStart = localDayStart(now, 0);
  const tomorrowStart = localDayStart(now, 1);
  const weekStart = localDayStart(now, -(WEEK_DAYS - 1));

  // 按本地日期聚合（全量）
  const byDay = new Map<string, { activeMs: number; wordsRead: number; sessions: number }>();
  const dayActiveMs = new Map<number, number>();
  for (const s of clean) {
    const bucket = byDay.get(s.dateKey) ?? { activeMs: 0, wordsRead: 0, sessions: 0 };
    bucket.activeMs += s.activeMs;
    bucket.wordsRead += s.wordsRead;
    bucket.sessions += 1;
    byDay.set(s.dateKey, bucket);
    const dayNum = localDayNumber(s.startedAt);
    dayActiveMs.set(dayNum, (dayActiveMs.get(dayNum) ?? 0) + s.activeMs);
  }

  // 今日 / 近 7 天 / 全部
  const todaySessions = clean.filter((s) => s.dateKey === todayKey);
  const weekSessions = clean.filter((s) => s.startedAt >= weekStart && s.startedAt < tomorrowStart);

  // 最近 rangeDays 天（含今天）逐日补零
  const daily: DailyStat[] = [];
  for (let i = rangeDays - 1; i >= 0; i -= 1) {
    const dayTs = localDayStart(todayStart, -i);
    const key = localDateKey(dayTs);
    const d = new Date(dayTs);
    const bucket = byDay.get(key) ?? { activeMs: 0, wordsRead: 0, sessions: 0 };
    daily.push({
      date: key,
      label: `${d.getMonth() + 1}/${d.getDate()}`,
      activeMs: bucket.activeMs,
      wordsRead: bucket.wordsRead,
      sessions: bucket.sessions,
      avgSpeed: speedOf(bucket.wordsRead, bucket.activeMs),
    });
  }

  // 24 小时桶
  const hourly: HourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${pad2(hour)}:00`,
    activeMs: 0,
    wordsRead: 0,
  }));
  for (const s of clean) {
    const hour = new Date(s.startedAt).getHours();
    const bucket = hourly[hour];
    if (!bucket) continue;
    bucket.activeMs += s.activeMs;
    bucket.wordsRead += s.wordsRead;
  }

  // 按书聚合
  interface BookAcc {
    bookId: string;
    bookTitle: string;
    activeMs: number;
    wordsRead: number;
    sessions: number;
    lastReadAt: number;
    latestStartedAt: number;
  }
  const bookMap = new Map<string, BookAcc>();
  for (const s of clean) {
    let acc = bookMap.get(s.bookId);
    if (!acc) {
      acc = {
        bookId: s.bookId,
        bookTitle: s.bookTitle,
        activeMs: 0,
        wordsRead: 0,
        sessions: 0,
        lastReadAt: 0,
        latestStartedAt: -Infinity,
      };
      bookMap.set(s.bookId, acc);
    }
    acc.activeMs += s.activeMs;
    acc.wordsRead += s.wordsRead;
    acc.sessions += 1;
    if (s.endedAt > acc.lastReadAt) acc.lastReadAt = s.endedAt;
    if (s.startedAt >= acc.latestStartedAt) {
      acc.latestStartedAt = s.startedAt;
      if (s.bookTitle) acc.bookTitle = s.bookTitle;
    }
  }
  const byBook: BookStats[] = Array.from(bookMap.values())
    .map((acc) => ({
      bookId: acc.bookId,
      bookTitle: acc.bookTitle,
      activeMs: acc.activeMs,
      wordsRead: acc.wordsRead,
      sessions: acc.sessions,
      avgSpeed: speedOf(acc.wordsRead, acc.activeMs),
      lastReadAt: acc.lastReadAt,
    }))
    .sort((a, b) => b.activeMs - a.activeMs || b.wordsRead - a.wordsRead || b.lastReadAt - a.lastReadAt || a.bookTitle.localeCompare(b.bookTitle));

  // 最近会话（按 startedAt 倒序，最多 50 条）
  const recentSessions = clean
    .slice()
    .sort((a, b) => b.startedAt - a.startedAt || b.endedAt - a.endedAt)
    .slice(0, MAX_RECENT_SESSIONS)
    .map((s) => s.raw);

  // 历史最佳单日速度
  let bestDailySpeed = 0;
  for (const bucket of byDay.values()) {
    const speed = speedOf(bucket.wordsRead, bucket.activeMs);
    if (speed > bestDailySpeed) bestDailySpeed = speed;
  }

  // 平均单次会话时长
  let totalActive = 0;
  for (const s of clean) totalActive += s.activeMs;
  const avgSessionMs = clean.length > 0 ? Math.round(totalActive / clean.length) : 0;

  const allTime = makePeriod(clean);

  return {
    today: makePeriod(todaySessions),
    week: makePeriod(weekSessions),
    allTime,
    streak: computeStreak(dayActiveMs, now),
    daily,
    hourly,
    byBook,
    recentSessions,
    bestDailySpeed,
    avgSessionMs,
  };
}
