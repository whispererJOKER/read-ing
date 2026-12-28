/** UI 层通用小工具（纯函数，不依赖 React） */
import { saveBlobForUser, type SaveBlobResult } from '../lib/nativeExport';

export type { SaveBlobResult };

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** 按当前时段返回问候语：5–11 早上好，12–17 下午好，其余晚上好 */
export function greetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return '早上好';
  if (hour >= 12 && hour < 18) return '下午好';
  return '晚上好';
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

/** 12月28日 · 星期日 */
export function formatChineseDate(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${WEEKDAYS[date.getDay()]}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** YYYYMMDD（用于导出文件名） */
export function formatDateStamp(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

/**
 * 把 Blob 交给用户保存（保留旧导出名以兼容）：
 * 浏览器触发下载并返回 'downloaded'；Capacitor 原生环境写入 Cache 并打开系统分享面板，
 * 完成返回 'shared'，用户取消返回 'cancelled'；其它失败抛出可读中文 Error。
 */
export function downloadBlob(blob: Blob, filename: string): Promise<SaveBlobResult> {
  return saveBlobForUser(blob, filename);
}

/** 相对时间：刚刚 / N 分钟前 / N 小时前 / 昨天 / N 天前 / M月D日 */
export function relativeTime(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const diff = Math.max(0, now - ts);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  const date = new Date(ts);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dayDiff = Math.floor((today.getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / day);
  if (dayDiff <= 1) return '昨天';
  if (dayDiff < 7) return `${dayDiff} 天前`;
  if (date.getFullYear() === new Date(now).getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 日期时间：12月28日 14:32（跨年带年份） */
export function formatDateTime(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : `${d.getFullYear()}年`;
  return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
}

/** 毫秒 → 分钟（保留 1 位小数，用于图表） */
export function msToMinutes(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round((ms / 60_000) * 10) / 10;
}

/** 阅读进度显示百分比：0 保持 0，有进度至少显示 1%，未读完不超过 99% */
export function displayPercent(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  if (percent >= 100) return 100;
  return Math.max(1, Math.min(99, Math.round(percent)));
}

/** 将错误对象转为可读中文信息 */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  return '发生了未知错误，请稍后重试。';
}
