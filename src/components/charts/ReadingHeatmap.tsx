import clsx from 'clsx';
import type { DailyStat } from '../../types';
import { formatDuration } from '../../lib/words';

export interface ReadingHeatmapProps {
  /** 最近 84 天（含今天）的每日统计，按日期升序；末尾元素应为今天 */
  days: DailyStat[];
}

const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const WEEKS = 12;
const TOTAL = WEEKS * 7;

interface HeatCell {
  empty: boolean;
  key: string;
  date: string;
  month: number;
  day: number;
  weekday: string;
  activeMs: number;
  level: number;
  today: boolean;
  label: string;
}

function parseLocalDate(date: string): Date {
  const parts = date.split('-').map((n) => Number(n));
  const y = Number.isFinite(parts[0]) ? parts[0] : 1970;
  const m = Number.isFinite(parts[1]) ? parts[1] : 1;
  const d = Number.isFinite(parts[2]) ? parts[2] : 1;
  return new Date(y, m - 1, d);
}

function levelOf(ms: number, maxMs: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  const ratio = maxMs > 0 ? ms / maxMs : 0;
  const relative = ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
  const absolute = ms >= 3_600_000 ? 4 : ms >= 1_800_000 ? 3 : ms >= 600_000 ? 2 : 1;
  return Math.min(4, Math.max(relative, absolute));
}

function cellLabel(month: number, day: number, weekday: string, activeMs: number): string {
  const read = activeMs > 0 ? `阅读 ${formatDuration(activeMs)}` : '未阅读';
  return `${month}月${day}日 周${weekday} · ${read}`;
}

const EMPTY_CELL: Omit<HeatCell, 'key'> = {
  empty: true,
  date: '',
  month: 0,
  day: 0,
  weekday: '',
  activeMs: 0,
  level: 0,
  today: false,
  label: '',
};

/**
 * 12 周阅读热力图：12 列 × 7 行（周一起始），最后一天为今天；
 * 末尾不足一周的位置留空。5 档颜色 + 「少 → 多」图例。
 */
export default function ReadingHeatmap({ days }: ReadingHeatmapProps) {
  const windowDays = days.slice(-TOTAL);
  let cells: HeatCell[] = [];

  if (windowDays.length === 0) {
    cells = Array.from({ length: TOTAL }, (_, i) => ({ ...EMPTY_CELL, key: `empty-${i}` }));
  } else {
    const last = windowDays[windowDays.length - 1];
    const lastDate = parseLocalDate(last.date);
    const weekdayIndex = (lastDate.getDay() + 6) % 7; // 周一 = 0 … 周日 = 6
    const trailing = 6 - weekdayIndex;
    const used = TOTAL - trailing;
    const slice = windowDays.slice(-used);
    const maxMs = slice.reduce((m, d) => Math.max(m, d.activeMs), 0);

    const real: HeatCell[] = slice.map((d, i) => {
      const date = parseLocalDate(d.date);
      const weekday = WEEKDAY_LABELS[(date.getDay() + 6) % 7];
      const month = date.getMonth() + 1;
      const day = date.getDate();
      return {
        empty: false,
        key: d.date,
        date: d.date,
        month,
        day,
        weekday,
        activeMs: d.activeMs,
        level: levelOf(d.activeMs, maxMs),
        today: i === slice.length - 1,
        label: cellLabel(month, day, weekday, d.activeMs),
      };
    });
    const pad: HeatCell[] = Array.from({ length: trailing }, (_, i) => ({ ...EMPTY_CELL, key: `empty-${i}` }));
    cells = [...real, ...pad];
  }

  const realCells = cells.filter((c) => !c.empty);
  const readDays = realCells.filter((c) => c.activeMs > 0).length;
  const totalMs = realCells.reduce((sum, c) => sum + c.activeMs, 0);

  return (
    <div className="heat">
      <div className="heat-body">
        <div className="heat-weekdays" aria-hidden="true">
          {WEEKDAY_LABELS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="heat-grid" role="list" aria-label="最近 12 周每日阅读热力图，周一起始，最后一天为今天">
          {cells.map((cell) =>
            cell.empty ? (
              <span key={cell.key} className="heat-cell is-empty" aria-hidden="true" />
            ) : (
              <span
                key={cell.key}
                role="listitem"
                className={clsx('heat-cell', `heat-l${cell.level}`, cell.today && 'is-today')}
                title={cell.label}
                aria-label={cell.label}
                data-date={cell.date}
                data-minutes={Math.round(cell.activeMs / 6000) / 10}
              />
            ),
          )}
        </div>
      </div>

      <div className="heat-foot">
        <p className="heat-summary">
          近 12 周阅读 <strong>{readDays}</strong> 天 · 累计{' '}
          <strong>{totalMs > 0 ? formatDuration(totalMs) : '0 分钟'}</strong>
        </p>
        <div className="heat-legend" aria-label="颜色图例：颜色越深，阅读时长越长">
          <span>少</span>
          <i className="heat-swatch heat-l0" aria-hidden="true" />
          <i className="heat-swatch heat-l1" aria-hidden="true" />
          <i className="heat-swatch heat-l2" aria-hidden="true" />
          <i className="heat-swatch heat-l3" aria-hidden="true" />
          <i className="heat-swatch heat-l4" aria-hidden="true" />
          <span>多</span>
        </div>
      </div>
    </div>
  );
}
