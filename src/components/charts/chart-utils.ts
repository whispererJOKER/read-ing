import type { HourBucket } from '../../types';

/** 图表统一配色（与 tokens.css 保持一致，供 SVG 属性直接使用） */
export const CHART_COLORS = {
  accent: '#B44E2E',
  accentBright: '#C35A3A',
  accentArea: '#C35A3A',
  sage: '#7D9584',
  sageSoft: '#A9BCAE',
  gold: '#D7A84A',
  grid: 'rgba(34, 31, 26, 0.08)',
  axis: '#6F6659',
  axisLine: 'rgba(34, 31, 26, 0.16)',
  ink: '#221F1A',
  surface: '#FFFDF9',
} as const;

export const CHART_TICK = { fill: CHART_COLORS.axis, fontSize: 11.5, fontWeight: 600 } as const;

export interface HourGroup {
  key: string;
  name: string;
  range: string;
  hours: string;
  activeMs: number;
  wordsRead: number;
  minutes: number;
}

const HOUR_GROUPS: Array<{ key: string; name: string; range: string; hours: string; from: number; to: number }> = [
  { key: 'dawn', name: '凌晨', range: '00–04', hours: '0–3 点', from: 0, to: 3 },
  { key: 'early', name: '清晨', range: '04–08', hours: '4–7 点', from: 4, to: 7 },
  { key: 'morning', name: '上午', range: '08–12', hours: '8–11 点', from: 8, to: 11 },
  { key: 'noon', name: '午后', range: '12–16', hours: '12–15 点', from: 12, to: 15 },
  { key: 'dusk', name: '傍晚', range: '16–20', hours: '16–19 点', from: 16, to: 19 },
  { key: 'night', name: '深夜', range: '20–24', hours: '20–23 点', from: 20, to: 23 },
];

/** 将 24 小时桶聚合为 6 个阅读时段（每段 4 小时） */
export function aggregateHourGroups(hourly: HourBucket[]): HourGroup[] {
  return HOUR_GROUPS.map((g) => {
    let activeMs = 0;
    let wordsRead = 0;
    for (let h = g.from; h <= g.to; h += 1) {
      const bucket = hourly[h];
      if (!bucket) continue;
      activeMs += Number.isFinite(bucket.activeMs) ? bucket.activeMs : 0;
      wordsRead += Number.isFinite(bucket.wordsRead) ? bucket.wordsRead : 0;
    }
    return {
      key: g.key,
      name: g.name,
      range: g.range,
      hours: g.hours,
      activeMs,
      wordsRead,
      minutes: Math.round((activeMs / 60_000) * 10) / 10,
    };
  });
}

/** 找出最活跃的时段（并列取最早），全部为 0 时返回 -1 */
export function peakHourIndex(groups: HourGroup[]): number {
  let best = -1;
  let bestMs = 0;
  groups.forEach((g, i) => {
    if (g.activeMs > bestMs) {
      bestMs = g.activeMs;
      best = i;
    }
  });
  return best;
}
