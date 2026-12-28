import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TrendingUp } from 'lucide-react';
import type { DailyStat } from '../../types';
import { formatCompactNumber } from '../../lib/words';
import { msToMinutes } from '../ui-utils';
import ChartTooltip from './ChartTooltip';
import { CHART_COLORS, CHART_TICK } from './chart-utils';

interface SpeedRow {
  label: string;
  fullDate: string;
  today: boolean;
  speed: number;
  words: number;
  minutes: number;
}

function fullDateOf(date: string): string {
  const parts = date.split('-');
  if (parts.length !== 3) return date;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

export interface SpeedTrendChartProps {
  data: DailyStat[];
}

/**
 * 阅读速度趋势：每日平均速度（字/分钟）面积图；全 0 时保留坐标轴并叠加空态提示。
 * 关闭 Recharts JS 动画（改由 CSS 淡入），避免容器尺寸变化时重播导致图表短暂空白。
 */
export default function SpeedTrendChart({ data }: SpeedTrendChartProps) {
  const rows: SpeedRow[] = data.map((d, i) => ({
    label: d.label,
    fullDate: fullDateOf(d.date),
    today: i === data.length - 1,
    speed: Math.round(d.avgSpeed),
    words: d.wordsRead,
    minutes: msToMinutes(d.activeMs),
  }));
  const allZero = rows.every((r) => r.speed <= 0);

  return (
    <div className="chart-area" role="img" aria-label="阅读速度趋势图：按日平均阅读速度，单位字每分钟">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={rows} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id="speedFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART_COLORS.accentArea} stopOpacity={0.3} />
              <stop offset="70%" stopColor={CHART_COLORS.accentArea} stopOpacity={0.08} />
              <stop offset="100%" stopColor={CHART_COLORS.accentArea} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={CHART_COLORS.grid} vertical={false} />
          <XAxis
            dataKey="label"
            interval="preserveStartEnd"
            minTickGap={22}
            tickMargin={10}
            tick={CHART_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART_COLORS.axisLine }}
          />
          <YAxis
            width={46}
            allowDecimals={false}
            tickCount={4}
            tick={CHART_TICK}
            tickLine={false}
            axisLine={false}
            tickFormatter={(value) => `${value}`}
          />
          <Tooltip
            cursor={{ stroke: 'rgba(34,31,26,0.24)', strokeWidth: 1, strokeDasharray: '4 4' }}
            wrapperStyle={{ outline: 'none', zIndex: 20 }}
            content={
              <ChartTooltip
                title={(row) => `${String(row.fullDate)}${row.today ? ' · 今天' : ''}`}
                rows={(row) => [
                  {
                    label: '阅读速度',
                    value: Number(row.speed) > 0 ? `${Number(row.speed).toLocaleString('zh-CN')} 字/分钟` : '暂无',
                    color: CHART_COLORS.accentBright,
                  },
                  { label: '读完字词', value: `${formatCompactNumber(Number(row.words))} 字词`, color: CHART_COLORS.sage },
                  { label: '活跃时长', value: `${Number(row.minutes)} 分钟`, color: CHART_COLORS.gold },
                ]}
              />
            }
          />
          <Area
            type="monotone"
            dataKey="speed"
            stroke={CHART_COLORS.accent}
            strokeWidth={2.4}
            fill="url(#speedFill)"
            dot={false}
            activeDot={{ r: 5, fill: CHART_COLORS.accent, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>

      {allZero ? (
        <div className="chart-empty">
          <span className="chart-empty-icon" aria-hidden="true">
            <TrendingUp />
          </span>
          <p className="chart-empty-title">还没有速度曲线</p>
          <p className="chart-empty-desc">读完几段文字后，这里会按天画出你的阅读速度。</p>
        </div>
      ) : null}
    </div>
  );
}
