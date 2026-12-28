import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock } from 'lucide-react';
import { formatCompactNumber } from '../../lib/words';
import ChartTooltip from './ChartTooltip';
import { CHART_COLORS, type HourGroup, peakHourIndex } from './chart-utils';

export interface HourDistributionChartProps {
  data: HourGroup[];
}

/**
 * 阅读时段分布：6 个 4 小时时段桶的横向柱状图，最活跃时段以赤陶色高亮。
 * 关闭 Recharts JS 动画（改由 CSS 淡入），避免容器尺寸变化时重播导致柱体短暂消失。
 */
export default function HourDistributionChart({ data }: HourDistributionChartProps) {
  const peak = peakHourIndex(data);
  const totalMs = data.reduce((sum, g) => sum + g.activeMs, 0);
  const allZero = totalMs <= 0;

  return (
    <div
      className="chart-area chart-area--hours"
      role="img"
      aria-label="阅读时段分布图：凌晨、清晨、上午、午后、傍晚、深夜六个时段的活跃阅读分钟数"
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} layout="vertical" margin={{ top: 2, right: 44, left: 0, bottom: 2 }}>
          <XAxis type="number" hide domain={[0, 'auto']} allowDataOverflow={false} />
          <YAxis
            type="category"
            dataKey="name"
            width={46}
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#4C463D', fontSize: 12.5, fontWeight: 700 }}
          />
          <Tooltip
            cursor={{ fill: 'rgba(34,31,26,0.04)' }}
            wrapperStyle={{ outline: 'none', zIndex: 20 }}
            content={
              <ChartTooltip
                title={(row) => `${String(row.name)} · ${String(row.hours)}`}
                rows={(row) => {
                  const ms = Number(row.activeMs);
                  const share = totalMs > 0 ? Math.round((ms / totalMs) * 100) : 0;
                  return [
                    { label: '阅读时长', value: `${Number(row.minutes)} 分钟`, color: CHART_COLORS.accentBright },
                    { label: '读完字词', value: `${formatCompactNumber(Number(row.wordsRead))} 字词`, color: CHART_COLORS.sage },
                    { label: '占全天', value: totalMs > 0 ? `${share}%` : '—', color: CHART_COLORS.gold },
                  ];
                }}
              />
            }
          />
          <Bar
            dataKey="minutes"
            radius={[2, 8, 8, 2]}
            barSize={18}
            background={{ fill: 'rgba(34,31,26,0.05)', radius: 8 }}
            isAnimationActive={false}
          >
            {data.map((group, index) => (
              <Cell
                key={group.key}
                fill={index === peak ? CHART_COLORS.accent : CHART_COLORS.sageSoft}
              />
            ))}
            <LabelList
              dataKey="minutes"
              position="right"
              offset={8}
              fill={CHART_COLORS.axis}
              fontSize={11.5}
              fontWeight={700}
              formatter={(value) => (Number(value) > 0 ? `${Number(value)}′` : '')}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>

      {allZero ? (
        <div className="chart-empty chart-empty--compact">
          <span className="chart-empty-icon" aria-hidden="true">
            <Clock />
          </span>
          <p className="chart-empty-title">还没有时段记录</p>
          <p className="chart-empty-desc">读上几分钟，这里会显示你最常在什么时候读书。</p>
        </div>
      ) : null}
    </div>
  );
}
