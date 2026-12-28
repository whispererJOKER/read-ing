import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  Download,
  Flame,
  Gauge,
  Info,
  LibraryBig,
  Loader2,
  RotateCcw,
  Type,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { Book, BookStats, ReadingSession } from '../types';
import { computeStats, sessionSpeed } from '../lib/stats';
import { formatCompactNumber, formatDuration, speedUnitShort } from '../lib/words';
import BookCover from '../components/BookCover';
import ConfirmDialog from '../components/ConfirmDialog';
import DurationText from '../components/DurationText';
import EmptyState from '../components/EmptyState';
import { useToast } from '../components/ToastProvider';
import DailyDurationChart from '../components/charts/DailyDurationChart';
import HourDistributionChart from '../components/charts/HourDistributionChart';
import ReadingHeatmap from '../components/charts/ReadingHeatmap';
import SpeedTrendChart from '../components/charts/SpeedTrendChart';
import { aggregateHourGroups, peakHourIndex } from '../components/charts/chart-utils';
import {
  displayPercent,
  downloadBlob,
  errorMessage,
  formatDateStamp,
  formatDateTime,
  msToMinutes,
  relativeTime,
} from '../components/ui-utils';

type RangeDays = 7 | 14 | 30;

const RANGES: Array<{ days: RangeDays; label: string }> = [
  { days: 7, label: '近 7 天' },
  { days: 14, label: '近 14 天' },
  { days: 30, label: '近 30 天' },
];

const RING_R = 62;
const RING_C = 2 * Math.PI * RING_R;

function hashCoverStyle(text: string): number {
  let h = 0;
  for (const ch of Array.from(text || '')) {
    h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 8;
  }
  return h;
}

/** 已删除书籍的封面占位（统计快照只有书名） */
function placeholderBook(id: string, title: string, author = ''): Book {
  const name = (title || '').trim() || '未知书籍';
  return {
    id,
    title: name,
    author,
    description: '',
    language: 'zh',
    format: 'sample',
    coverStyle: hashCoverStyle(name),
    chapters: [],
    totalWords: 0,
    addedAt: 0,
  };
}

function StatsSkeleton() {
  return (
    <div className="ui-page stats-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">正在计算阅读统计…</span>
      <div className="page-head">
        <div className="page-head-text">
          <span className="sk" style={{ width: 140, height: 12 }} />
          <span className="sk" style={{ width: 240, height: 42, marginTop: 14, borderRadius: 12 }} />
          <span className="sk" style={{ width: 'min(420px, 80%)', height: 14, marginTop: 14 }} />
        </div>
        <div className="page-head-actions">
          <span className="sk" style={{ width: 250, height: 40, borderRadius: 12 }} />
          <span className="sk" style={{ width: 108, height: 42, borderRadius: 12 }} />
          <span className="sk" style={{ width: 108, height: 42, borderRadius: 12 }} />
        </div>
      </div>
      <div className="stats-top">
        <span className="sk stats-sk-goal" />
        <div className="metric-grid">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="sk stats-sk-metric" />
          ))}
        </div>
      </div>
      <div className="stats-charts stats-charts--trend">
        <span className="sk stats-sk-chart" />
        <span className="sk stats-sk-chart" />
      </div>
      <div className="stats-charts stats-charts--rhythm">
        <span className="sk stats-sk-chart" />
        <span className="sk stats-sk-chart" />
      </div>
    </div>
  );
}

/**
 * 阅读报告：今日目标环、核心指标、速度趋势、每日时长、时段分布、12 周热力图、书籍明细、最近记录、导出 / 重置。
 */
export default function StatsPage() {
  const { ready, books, progress, settings, sessions, resetStats, exportData } = useApp();
  const toast = useToast();

  const [rangeDays, setRangeDays] = useState<RangeDays>(14);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showAllBooks, setShowAllBooks] = useState(false);

  const stats = useMemo(() => computeStats(sessions, { rangeDays }), [sessions, rangeDays]);
  // 热力图固定覆盖最近 12 周（84 天，含今天）
  const heatStats = useMemo(() => computeStats(sessions, { rangeDays: 84 }), [sessions]);
  const hourGroups = useMemo(() => aggregateHourGroups(stats.hourly), [stats.hourly]);
  const peakIdx = useMemo(() => peakHourIndex(hourGroups), [hourGroups]);
  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await exportData();
      const filename = `read-ing-data-${formatDateStamp(new Date())}.json`;
      const result = await downloadBlob(blob, filename);
      if (result === 'shared') {
        toast.success(`已打开系统分享面板，可保存或分享导出文件（${filename}）。`, { title: '数据已导出' });
      } else if (result === 'cancelled') {
        toast.info(`已取消导出，未生成 ${filename}。`, { title: '已取消导出' });
      } else {
        toast.success(`已开始下载 ${filename}，不含 API Key、书籍正文与译文。`, { title: '数据已导出' });
      }
    } catch (err) {
      toast.error(errorMessage(err), { title: '导出失败' });
    } finally {
      setExporting(false);
    }
  }, [exportData, exporting, toast]);

  const handleReset = useCallback(async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await resetStats();
      setResetOpen(false);
      toast.success('阅读会话与速度统计已清空；书库、阅读进度、笔记与译文均已保留。', {
        title: '统计已重置',
      });
    } catch (err) {
      toast.error(errorMessage(err), { title: '重置失败' });
    } finally {
      setResetting(false);
    }
  }, [resetStats, resetting, toast]);

  if (!ready) return <StatsSkeleton />;

  const allTime = stats.allTime;
  const today = stats.today;
  const hasAnyStats = allTime.sessions > 0;

  // ---- 今日目标环 ----
  const goalMinutes = Math.max(1, Math.round(settings.dailyGoalMinutes || 30));
  const goalMs = goalMinutes * 60_000;
  const todayMs = today.activeMs;
  const rawRatio = goalMs > 0 ? todayMs / goalMs : 0;
  const ringRatio = Math.max(0, Math.min(1, rawRatio));
  const ringPct = todayMs > 0 ? Math.max(1, Math.min(100, Math.round(rawRatio * 100))) : 0;
  const achieved = todayMs >= goalMs;
  const ringOffset = RING_C * (1 - ringRatio);
  const remainingMin = Math.max(1, Math.ceil((goalMs - todayMs) / 60_000));
  const overMs = todayMs - goalMs;

  let goalTitle: string;
  let goalLine: string;
  if (todayMs <= 0) {
    goalTitle = '今天还没有开始阅读';
    goalLine = `每日目标 ${goalMinutes} 分钟 · 翻开一本书，计时会自动开始。`;
  } else if (achieved) {
    goalTitle = `今天已读 ${formatDuration(todayMs)}`;
    goalLine =
      overMs >= 60_000
        ? `已达成 ${goalMinutes} 分钟目标，超出 ${formatDuration(overMs)}。`
        : `刚好达成今日 ${goalMinutes} 分钟目标，读得漂亮。`;
  } else {
    goalTitle = `今天已读 ${formatDuration(todayMs)}`;
    goalLine = `每日目标 ${goalMinutes} 分钟，还差 ${remainingMin} 分钟。`;
  }

  // ---- 区间合计（用于图表头部的小结） ----
  const rangeMs = stats.daily.reduce((sum, d) => sum + d.activeMs, 0);
  const rangeWords = stats.daily.reduce((sum, d) => sum + d.wordsRead, 0);
  const rangeSpeed = rangeMs >= 1000 && rangeWords > 0 ? Math.round(rangeWords / (rangeMs / 60_000)) : 0;
  const rangeMinutes = msToMinutes(rangeMs);
  const rangeDaysRead = stats.daily.filter((d) => d.activeMs > 0).length;

  // ---- 核心指标 ----
  const avgSpeed = allTime.avgSpeed > 0 ? Math.round(allTime.avgSpeed) : 0;
  const bestSpeed = stats.bestDailySpeed > 0 ? Math.round(stats.bestDailySpeed) : 0;
  const daysRead = allTime.daysRead ?? 0;
  const weekDaysRead = stats.week.daysRead ?? 0;

  const metrics: Array<{
    key: string;
    icon: typeof Gauge;
    tone: 'accent' | 'sage' | 'gold' | 'navy';
    label: string;
    index: string;
    value: ReactNode;
    unit?: string;
    sub: string;
  }> = [
    {
      key: 'speed',
      icon: Gauge,
      tone: 'accent',
      label: '平均阅读速度',
      index: '01',
      value: avgSpeed > 0 ? avgSpeed.toLocaleString('zh-CN') : '--',
      unit: avgSpeed > 0 ? '字/分' : undefined,
      sub: avgSpeed > 0 ? `字/分钟 · 最佳单日 ${bestSpeed.toLocaleString('zh-CN')} 字/分` : '字/分钟 · 读完几段并保持计时后生成',
    },
    {
      key: 'duration',
      icon: Clock3,
      tone: 'sage',
      label: '累计阅读时长',
      index: '02',
      value: allTime.activeMs > 0 ? <DurationText text={formatDuration(allTime.activeMs)} /> : '0 分钟',
      sub:
        allTime.sessions > 0
          ? `共 ${allTime.sessions} 次阅读 · 平均每次 ${formatDuration(stats.avgSessionMs)}`
          : '还没有阅读记录',
    },
    {
      key: 'words',
      icon: Type,
      tone: 'gold',
      label: '累计读完字词',
      index: '03',
      value: allTime.wordsRead > 0 ? formatCompactNumber(allTime.wordsRead) : '0',
      unit: '字词',
      sub: `约 ${allTime.pagesApprox} 页（按 300 字/页估算）`,
    },
    {
      key: 'days',
      icon: CalendarDays,
      tone: 'navy',
      label: '阅读天数',
      index: '04',
      value: String(daysRead),
      unit: '天',
      sub: `读过 ${allTime.books} 本书${weekDaysRead > 0 ? ` · 近 7 天 ${weekDaysRead} 天` : ''}`,
    },
  ];

  const byBook = stats.byBook.filter((b) => b.sessions > 0);
  const shownBooks = showAllBooks ? byBook : byBook.slice(0, 6);
  const recent = stats.recentSessions.slice(0, 10);

  const peak = peakIdx >= 0 ? hourGroups[peakIdx] : null;
  const peakShare = peak && allTime.activeMs > 0 ? Math.round((peak.activeMs / allTime.activeMs) * 100) : 0;

  const coverForStats = (bs: BookStats): { book: Book; removed: boolean } => {
    const found = bookMap.get(bs.bookId);
    if (found) return { book: found, removed: false };
    return { book: placeholderBook(bs.bookId, bs.bookTitle, '已从书架移除'), removed: true };
  };

  const coverForSession = (session: ReadingSession): Book => {
    const found = bookMap.get(session.bookId);
    if (found) return found;
    return placeholderBook(session.bookId, session.bookTitle, '已从书架移除');
  };

  return (
    <div className="ui-page stats-page">
      {/* 页头 */}
      <header className="page-head stats-head">
        <div className="page-head-text">
          <p className="eyebrow">READING REPORT</p>
          <h1 className="page-title">阅读报告</h1>
          <p className="page-sub">基于真实活跃阅读时间与新读完字词，看看你把时间读成了什么。</p>
        </div>
        <div className="page-head-actions">
          <div className="segmented" role="group" aria-label="每日图表时间范围（仅影响每日趋势图）">
            {RANGES.map((r) => (
              <button
                key={r.days}
                type="button"
                className={clsx('segmented-item', rangeDays === r.days && 'is-active')}
                aria-pressed={rangeDays === r.days}
                onClick={() => setRangeDays(r.days)}
                title={`每日趋势图显示${r.label}`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExport}
            disabled={exporting}
            aria-busy={exporting || undefined}
          >
            {exporting ? <Loader2 className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            {exporting ? '正在导出…' : '导出数据'}
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost"
            onClick={() => setResetOpen(true)}
            disabled={!hasAnyStats}
            title={hasAnyStats ? '清空阅读会话与速度统计' : '暂无统计数据可重置'}
          >
            <RotateCcw aria-hidden="true" />
            重置统计
          </button>
        </div>
      </header>

      <p className="scope-note">
        <Info aria-hidden="true" />
        时间范围（近 7 / 14 / 30 天）只影响「阅读速度趋势」与「每日阅读时长」；累计指标、时段分布、12 周热力图、书籍明细与最近记录始终覆盖全部历史。
      </p>

      {/* 第一屏：今日目标 + 核心指标 */}
      <section className="stats-top" aria-label="今日目标与核心指标">
        <article className={clsx('panel goal-card', achieved && 'is-achieved')}>
          <div className="goal-ring" role="img" aria-label={`今日阅读目标完成度 ${ringPct}%，已读 ${formatDuration(todayMs)}，目标 ${goalMinutes} 分钟`}>
            <svg viewBox="0 0 168 168" className="goal-ring-svg" aria-hidden="true">
              <defs>
                <linearGradient id="goalRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#D7A84A" />
                  <stop offset="55%" stopColor="#C9633F" />
                  <stop offset="100%" stopColor="#A3452A" />
                </linearGradient>
              </defs>
              <circle cx="84" cy="84" r={RING_R} fill="none" stroke="rgba(34,31,26,0.08)" strokeWidth="12" />
              <circle
                cx="84"
                cy="84"
                r={RING_R}
                fill="none"
                stroke="url(#goalRingGrad)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={RING_C}
                strokeDashoffset={ringOffset}
                transform="rotate(-90 84 84)"
                className="goal-ring-progress"
              />
              <circle cx="84" cy="84" r="46" fill="none" stroke="rgba(34,31,26,0.08)" strokeWidth="1" strokeDasharray="2 5" />
            </svg>
            <div className="goal-ring-center">
              <div className="goal-ring-number">
                <span className="num">{ringPct}</span>
                <span className="goal-ring-pct">%</span>
              </div>
              <span className="goal-ring-cap">{achieved ? '已达成' : todayMs > 0 ? '今日完成' : '尚未开始'}</span>
            </div>
          </div>

          <div className="goal-body">
            <p className="goal-eyebrow">
              <span className="goal-eyebrow-dot" aria-hidden="true" />
              今日目标 · DAILY GOAL
            </p>
            <h2 className="goal-title">{goalTitle}</h2>
            <p className="goal-line">{goalLine}</p>
            <div className="goal-chips">
              <span className={clsx('goal-chip', 'goal-chip--flame', stats.streak.current > 0 && 'is-on')}>
                <Flame aria-hidden="true" />
                连续阅读 <strong>{stats.streak.current}</strong> 天
                {stats.streak.longest > 0 ? <span className="goal-chip-soft">· 最长 {stats.streak.longest} 天</span> : null}
              </span>
              <span className="goal-chip goal-chip--soft">
                <Clock3 aria-hidden="true" />
                今日 {today.sessions} 次阅读
              </span>
            </div>
            <p className="goal-hint">
              {achieved
                ? '目标已达成，接下来的每一分钟都是额外的礼物。'
                : todayMs > 0
                  ? `再读 ${remainingMin} 分钟即可点亮今日目标。`
                  : `每日目标 ${goalMinutes} 分钟，可在「设置」中调整。`}
            </p>
          </div>
        </article>

        <div className="metric-grid">
          {metrics.map((m) => {
            const Icon = m.icon;
            return (
              <article key={m.key} className={clsx('panel metric-card', `metric-card--${m.tone}`)}>
                <div className="metric-top">
                  <span className="metric-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="metric-label">{m.label}</span>
                  <span className="metric-index num" aria-hidden="true">
                    {m.index}
                  </span>
                </div>
                <div className="metric-value">
                  {m.value}
                  {m.unit ? <span className="metric-unit">{m.unit}</span> : null}
                </div>
                <p className="metric-sub">{m.sub}</p>
              </article>
            );
          })}
        </div>
      </section>

      {!hasAnyStats ? (
        <section className="panel stats-empty" aria-label="开始记录阅读">
          <div className="stats-empty-art" aria-hidden="true">
            <span className="stats-empty-ring" />
            <BookOpen />
          </div>
          <div className="stats-empty-body">
            <h2>还没有阅读记录</h2>
            <p>
              打开一本书开始阅读，Read I.N.G 会真实记录你的活跃时长、读完字词与阅读速度。读上几分钟再回来，这里的曲线、时段与热力图就会亮起来。
            </p>
          </div>
          <Link to="/" className="btn btn-primary btn-lg">
            <LibraryBig aria-hidden="true" />
            去书库开始阅读
            <ArrowRight className="btn-arrow" aria-hidden="true" />
          </Link>
        </section>
      ) : null}

      {/* 趋势图：速度 + 每日时长 */}
      <section className="stats-charts stats-charts--trend" aria-label="阅读趋势">
        <article className="panel chart-card">
          <header className="chart-head">
            <div>
              <h3 className="chart-title">阅读速度趋势</h3>
              <p className="chart-sub">每日新读完字词 ÷ 活跃阅读分钟 · 单位：字/分钟</p>
            </div>
            <span className="chart-legend">
              <i className="chart-legend-dot chart-legend-dot--accent" aria-hidden="true" />
              {rangeSpeed > 0 ? `区间均速 ${rangeSpeed.toLocaleString('zh-CN')} 字/分` : '字/分钟'}
            </span>
          </header>
          <SpeedTrendChart data={stats.daily} />
        </article>

        <article className="panel chart-card">
          <header className="chart-head">
            <div>
              <h3 className="chart-title">每日阅读时长</h3>
              <p className="chart-sub">每日活跃阅读分钟 · 今日柱高亮</p>
            </div>
            <span className="chart-legend">
              <i className="chart-legend-dot chart-legend-dot--accent" aria-hidden="true" />
              合计 {rangeMinutes} 分钟
              <span className="chart-legend-soft">· {rangeDaysRead} 天有阅读</span>
            </span>
          </header>
          <DailyDurationChart data={stats.daily} />
        </article>
      </section>

      {/* 节奏图：时段分布 + 12 周热力图 */}
      <section className="stats-charts stats-charts--rhythm" aria-label="阅读节奏">
        <article className="panel chart-card">
          <header className="chart-head">
            <div>
              <h3 className="chart-title">阅读时段分布</h3>
              <p className="chart-sub">按开始阅读的时间归入 6 个时段（每段 4 小时）</p>
            </div>
            <span className="chart-legend">
              <i className="chart-legend-dot chart-legend-dot--accent" aria-hidden="true" />
              最活跃时段
            </span>
          </header>
          <HourDistributionChart data={hourGroups} />
          <p className="chart-note">
            {peak ? (
              <>
                你最常在 <strong>「{peak.name}」</strong> 阅读（{peak.hours}），累计 {peak.minutes} 分钟，占全部阅读时长的 {peakShare}%。
              </>
            ) : (
              '开始阅读后，这里会告诉你自己最常在哪个时段进入状态。'
            )}
          </p>
        </article>

        <article className="panel chart-card">
          <header className="chart-head">
            <div>
              <h3 className="chart-title">近 12 周热力图</h3>
              <p className="chart-sub">每格一天，周一起始，最后一格是今天 · 颜色越深读得越久</p>
            </div>
          </header>
          <ReadingHeatmap days={heatStats.daily} />
        </article>
      </section>

      {/* 书籍明细 */}
      <section className="panel stats-books" aria-labelledby="stats-books-title">
        <header className="stats-section-head">
          <div>
            <h2 id="stats-books-title" className="stats-section-title">
              书籍明细
            </h2>
            <p className="stats-section-sub">按累计阅读时长排序 · 只列出有阅读记录的书{byBook.length > 0 ? `（${byBook.length} 本）` : ''}</p>
          </div>
          {byBook.length > 6 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm bsr-more"
              onClick={() => setShowAllBooks((v) => !v)}
              aria-expanded={showAllBooks}
            >
              {showAllBooks ? '收起列表' : `展开其余 ${byBook.length - 6} 本`}
              <ChevronDown className={clsx('bsr-more-icon', showAllBooks && 'is-open')} aria-hidden="true" />
            </button>
          ) : null}
        </header>

        {byBook.length === 0 ? (
          <EmptyState
            variant="compact"
            icon={<BookOpen />}
            title="还没有书籍明细"
            description="开始阅读任意一本书并滚动几页，这里就会出现它的阅读时长、字词与速度。"
            actions={
              <Link to="/" className="btn btn-primary btn-sm">
                <LibraryBig aria-hidden="true" />
                去书库
              </Link>
            }
          />
        ) : (
          <ul className="bsr-list">
            {shownBooks.map((bs) => {
              const { book, removed } = coverForStats(bs);
              const p = removed ? undefined : progress[bs.bookId];
              const rawPct = p?.percent ?? 0;
              const finished = Boolean(p?.finishedAt) || rawPct >= 99.5;
              const barPct = finished ? 100 : Math.max(0, Math.min(100, rawPct));
              return (
                <li key={bs.bookId} className={clsx('bsr', removed && 'is-removed')}>
                  <div className="bsr-cover">
                    <BookCover book={book} size="xs" className="bsr-cover-img" />
                  </div>
                  <div className="bsr-main">
                    <div className="bsr-title-row">
                      {removed ? (
                        <span className="bsr-title">{bs.bookTitle || book.title}</span>
                      ) : (
                        <Link to={`/read/${bs.bookId}`} className="bsr-title bsr-title-link" title={`打开《${book.title}》`}>
                          {book.title}
                        </Link>
                      )}
                      {removed ? (
                        <span className="badge badge-neutral">已删除</span>
                      ) : finished ? (
                        <span className="badge badge-sage">
                          <Check aria-hidden="true" />
                          已读完
                        </span>
                      ) : null}
                    </div>
                    {removed ? (
                      <p className="bsr-removed">已从书架移除，历史阅读统计仍然保留</p>
                    ) : (
                      <div className="bsr-progress">
                        <div
                          className="bsr-bar"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(barPct)}
                          aria-label={`《${book.title}》当前阅读进度`}
                        >
                          <span style={{ width: `${barPct}%` }} />
                        </div>
                        <span className="bsr-progress-text">
                          {finished ? '已读完' : rawPct > 0 ? `当前进度 ${displayPercent(rawPct)}%` : '尚未开始'}
                        </span>
                      </div>
                    )}
                  </div>
                  <dl className="bsr-metrics">
                    <div>
                      <dt>累计时长</dt>
                      <dd>{formatDuration(bs.activeMs)}</dd>
                    </div>
                    <div>
                      <dt>读完字词</dt>
                      <dd>{formatCompactNumber(bs.wordsRead)}</dd>
                    </div>
                    <div>
                      <dt>平均速度</dt>
                      <dd>{bs.avgSpeed > 0 ? `${Math.round(bs.avgSpeed).toLocaleString('zh-CN')} 字/分` : '--'}</dd>
                    </div>
                    <div>
                      <dt>阅读次数</dt>
                      <dd>{bs.sessions} 次</dd>
                    </div>
                    <div>
                      <dt>最近阅读</dt>
                      <dd title={formatDateTime(bs.lastReadAt)}>{relativeTime(bs.lastReadAt)}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 最近阅读记录 */}
      <section className="panel stats-recent" aria-labelledby="stats-recent-title">
        <header className="stats-section-head">
          <div>
            <h2 id="stats-recent-title" className="stats-section-title">
              最近阅读记录
            </h2>
            <p className="stats-section-sub">最近 {recent.length} 次阅读会话 · 按开始时间倒序</p>
          </div>
        </header>

        {recent.length === 0 ? (
          <EmptyState
            variant="compact"
            icon={<Clock3 />}
            title="还没有阅读记录"
            description="每次阅读结束后，这里会留下一条记录：时间、读了多久、读完多少字词，以及那一次的平均速度。"
            actions={
              <Link to="/" className="btn btn-primary btn-sm">
                <LibraryBig aria-hidden="true" />
                去书库开始阅读
              </Link>
            }
          />
        ) : (
          <div className="recent-table-wrap" tabIndex={0} role="region" aria-label="最近阅读记录表格，可横向滚动">
            <table className="recent-table">
              <caption className="sr-only">最近 {recent.length} 条阅读记录：开始时间、书籍、时长、读完字词与速度</caption>
              <thead>
                <tr>
                  <th scope="col">开始时间</th>
                  <th scope="col">书籍</th>
                  <th scope="col">时长</th>
                  <th scope="col">读完字词</th>
                  <th scope="col">速度</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => {
                  const coverBook = coverForSession(s);
                  const speed = sessionSpeed(s);
                  return (
                    <tr key={s.id}>
                      <td className="rt-time">{formatDateTime(s.startedAt)}</td>
                      <td className="rt-book">
                        <BookCover book={coverBook} size="xs" className="rt-cover" />
                        <span className="rt-title" title={s.bookTitle || coverBook.title}>
                          {s.bookTitle || coverBook.title}
                        </span>
                      </td>
                      <td className="rt-duration">{formatDuration(s.activeMs)}</td>
                      <td className="rt-words">{formatCompactNumber(s.wordsRead)} 字词</td>
                      <td>
                        <span className={clsx('rt-speed', speed <= 0 && 'is-zero')}>
                          {speed > 0 ? `${Math.round(speed).toLocaleString('zh-CN')} ${speedUnitShort(s.language)}` : '--'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="stats-footnote">
        <Info aria-hidden="true" />
        <p>
          <strong>统计口径</strong>
          　阅读速度 = 新读完字词 ÷ 活跃阅读分钟；翻回重读不重复计。约当页数按 300 字/页估算。活跃时间只在阅读器可见、未暂停且持续交互时累计，空闲自动暂停计时。所有数据只保存在本机，导出文件不含 API Key、书籍正文与译文。
        </p>
      </footer>

      <ConfirmDialog
        open={resetOpen}
        title="重置全部阅读统计？"
        description={'将清空所有阅读会话记录：阅读时长、速度、每日趋势、时段分布、连续天数与书籍明细都会归零。\n书库藏书、阅读进度、笔记、书签与译文缓存都会保留；此操作无法撤销。'}
        confirmLabel={resetting ? '正在重置…' : '确认重置统计'}
        cancelLabel="取消"
        tone="danger"
        loading={resetting}
        onConfirm={handleReset}
        onCancel={() => {
          if (!resetting) setResetOpen(false);
        }}
      />
    </div>
  );
}
