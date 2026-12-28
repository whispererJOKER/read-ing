import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock3 } from 'lucide-react';
import type { DailyStat } from '../../types';
import { formatCompactNumber } from '../../lib/words';
import { msToMinutes } from '../ui-utils';
import ChartTooltip from './ChartTooltip';
import { CHART_COLORS, CHART_TICK } from './chart-utils';

interface DurationRow {
  label: string;
  fullDate: string;
  today: boolean;
  minutes: number;
  words: number;
}

function fullDateOf(date: string): string {
  const parts = date.split('-');
  if (parts.length !== 3) return date;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

export interface DailyDurationChartProps {
  data: DailyStat[];
}

/**
 * 每日阅读时长：活跃分钟柱状图，今日柱高亮为赤陶色。
 * 关闭 Recharts JS 动画（改由 CSS 淡入），避免容器尺寸变化时重播导致柱体短暂消失。
 */
export default function DailyDurationChart({ data }: DailyDurationChartProps) {
  const rows: DurationRow[] = data.map((d, i) => ({
    label: d.label,
    fullDate: fullDateOf(d.date),
    today: i === data.length - 1,
    minutes: msToMinutes(d.activeMs),
    words: d.wordsRead,
  }));
  const allZero = rows.every((r) => r.minutes <= 0);

  return (
    <div className="chart-area" role="img" aria-label="每日阅读时长柱状图：按日活跃阅读分钟数，今日高亮">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={rows} margin={{ top: 10, right: 6, left: -14, bottom: 0 }} barCategoryGap="24%">
          <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
          <XAxis
            dataKey="label"
            interval="preserveStartEnd"
            minTickGap={20}
            tickMargin={10}
            tick={CHART_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART_COLORS.axisLine }}
          />
          <YAxis
            width={42}
            allowDecimals={false}
            tickCount={4}
            tick={CHART_TICK}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value) => `${value}`}
          />
          <Tooltip
            cursor={{ fill: 'rgba(34,31,26,0.045)' }}
            wrapperStyle={{ outline: 'none', zIndex: 20 }}
            content={
              <ChartTooltip
                title={(row) => `${String(row.fullDate)}${row.today ? ' · 今天' : ''}`}
                rows={(row) => [
                  {
                    label: '阅读时长',
                    value: `${Number(row.minutes)} 分钟`,
                    color: row.today ? CHART_COLORS.accentBright : CHART_COLORS.sage,
                  },
                  { label: '读完字词', value: `${formatCompactNumber(Number(row.words))} 字词`, color: CHART_COLORS.gold },
                ]}
              />
            }
          />
          <Bar
            dataKey="minutes"
            radius={[6, 6, 2, 2]}
            maxBarSize={24}
            isAnimationActive={false}
          >
            {rows.map((row, index) => (
              <Cell
                key={`${row.label}-${index}`}
                fill={row.today ? CHART_COLORS.accent : CHART_COLORS.sageSoft}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {allZero ? (
        <div className="chart-empty">
          <span className="chart-empty-icon" aria-hidden="true">
            <Clock3 />
          </span>
          <p className="chart-empty-title">还没有每日时长</p>
          <p className="chart-empty-desc">开始阅读后，每天的活跃分钟数会出现在这里。</p>
        </div>
      ) : null}
    </div>
  );
}
