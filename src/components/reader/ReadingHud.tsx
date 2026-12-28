import clsx from 'clsx';
import { Clock3, Gauge, Pause, Play } from 'lucide-react';
import type { BookLanguage } from '../../types';
import { formatClock, speedUnit } from '../../lib/words';

export interface ReadingHudProps {
  activeMs: number;
  sessionWords: number;
  wpm: number;
  paused: boolean;
  autoPaused: boolean;
  language: BookLanguage;
  onTogglePause: () => void;
}

/**
 * 底部阅读仪表：状态点（阅读中 / 已暂停 / 自动暂停）、本次活跃时长、速度、暂停/继续按钮。
 * 自动暂停时在胶囊上方显示柔和提示「已自动暂停计时，滚动后继续」。
 */
export default function ReadingHud({
  activeMs,
  sessionWords,
  wpm,
  paused,
  autoPaused,
  language,
  onTogglePause,
}: ReadingHudProps) {
  const stopped = paused || autoPaused;
  const statusKey = autoPaused ? 'auto' : paused ? 'paused' : 'reading';
  const statusLabel = autoPaused ? '自动暂停' : paused ? '已暂停' : '阅读中';
  const unit = speedUnit(language);
  const hasSpeed = sessionWords > 0 && activeMs >= 1000;
  const speedText = hasSpeed ? `${Math.round(wpm)} ${unit}` : `-- ${unit}`;
  const clock = formatClock(activeMs);
  const toggleLabel = stopped ? '继续计时' : '暂停计时';

  return (
    <div className="reader-hud-wrap">
      {autoPaused ? (
        <div className="reader-hud-note" role="status" data-hud-auto-note>
          已自动暂停计时，滚动后继续
        </div>
      ) : null}

      <div className="reader-hud" role="region" aria-label="阅读计时仪表" data-reading-hud>
        <div className="reader-hud-status" title={`阅读状态：${statusLabel}`}>
          <span className={clsx('reader-hud-dot', `is-${statusKey}`)} aria-hidden="true" />
          <span className="reader-hud-status-text">{statusLabel}</span>
        </div>

        <span className="reader-hud-divider" aria-hidden="true" />

        <div className="reader-hud-metric" title="本次活跃阅读时长（仅计时活跃时间，空闲自动暂停）">
          <Clock3 size={14} strokeWidth={1.9} aria-hidden="true" />
          <span className="reader-hud-clock" data-hud-clock aria-label={`本次阅读 ${clock}`}>
            {clock}
          </span>
        </div>

        <span className="reader-hud-divider reader-hud-divider--speed" aria-hidden="true" />

        <div
          className="reader-hud-metric reader-hud-metric--speed"
          title={`阅读速度：本次新读完 ${sessionWords} 字词 ÷ 活跃分钟（约 ${speedText}）`}
        >
          <Gauge size={14} strokeWidth={1.9} aria-hidden="true" />
          <span className="reader-hud-speed" data-hud-speed>
            {speedText}
          </span>
        </div>

        <button
          type="button"
          className={clsx('reader-hud-toggle', stopped && 'is-stopped')}
          data-hud-toggle
          onClick={onTogglePause}
          aria-label={toggleLabel}
          aria-pressed={stopped}
          title={`${toggleLabel} (P)`}
        >
          {stopped ? (
            <Play size={15} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          ) : (
            <Pause size={15} strokeWidth={2} fill="currentColor" aria-hidden="true" />
          )}
        </button>
      </div>
    </div>
  );
}
