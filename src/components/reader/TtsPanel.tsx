import { useRef } from 'react';
import clsx from 'clsx';
import { AlertTriangle, Pause, Play, Square, Volume2, X } from 'lucide-react';
import type { BookLanguage } from '../../types';
import { TTS_RATE_OPTIONS, type TtsStatus } from '../../lib/tts';
import { useDialog } from './useDialog';

export interface TtsPanelProps {
  open: boolean;
  onClose: () => void;
  status: TtsStatus;
  error: string | null;
  notice: string | null;
  rate: number;
  engineKind: 'web' | 'native' | 'mock' | null;
  chunkIndex: number;
  chunkTotal: number;
  activeBlockId: number | null;
  bookLanguage: BookLanguage;
  onToggle: () => void;
  onStop: () => void;
  onRateChange: (rate: number) => void;
}

/** 朗读面板：顶栏浮层（不占用底部正文），播放/暂停/继续/停止、语速与错误提示 */
export default function TtsPanel({
  open,
  onClose,
  status,
  error,
  notice,
  rate,
  engineKind,
  chunkIndex,
  chunkTotal,
  activeBlockId,
  bookLanguage,
  onToggle,
  onStop,
  onRateChange,
}: TtsPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialog(open, panelRef, onClose, { trapFocus: false, initialFocusPanel: true });
  if (!open) return null;

  const playing = status === 'playing';
  const paused = status === 'paused';
  const errored = status === 'error';
  const statusLabel = playing ? '朗读中' : paused ? '已暂停' : errored ? '需要处理' : '未开始';
  const statusKey = playing ? 'playing' : paused ? 'paused' : errored ? 'error' : 'idle';
  const toggleLabel = playing ? '暂停' : paused ? '继续' : errored ? '重试朗读' : '开始朗读';
  const engineLabel =
    engineKind === 'native'
      ? 'Android 系统语音（设备本地 TTS）'
      : engineKind === 'web'
        ? '浏览器系统语音（Web Speech API）'
        : '系统语音朗读';
  const langHint = bookLanguage === 'en' ? '英文语音' : bookLanguage === 'zh' ? '中文语音' : '按段落自动识别中 / 英文语音';

  let progressText = '从当前阅读位置开始，读完本章后自动续读下一章。';
  if (playing && chunkTotal > 0) progressText = `正在朗读第 ${Math.min(chunkIndex + 1, chunkTotal)} / ${chunkTotal} 块${activeBlockId !== null ? ` · 段落 #${activeBlockId + 1}` : ''}`;
  else if (paused && chunkTotal > 0) progressText = `已暂停在第 ${Math.min(chunkIndex + 1, chunkTotal)} / ${chunkTotal} 块，点击“继续”接着读。`;
  else if (errored) progressText = '请按上方提示处理后重试朗读。';

  return (
    <div className="reader-tts-layer">
      <div className="reader-tts-backdrop" onMouseDown={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="reader-tts-popover"
        role="dialog"
        aria-modal="false"
        aria-label="朗读"
        tabIndex={-1}
        data-tts-panel
        data-tts-status={statusKey}
      >
        <header className="reader-tts-head">
          <div className="reader-tts-head-title">
            <span className="reader-ai-head-icon" aria-hidden="true">
              <Volume2 size={17} strokeWidth={1.9} />
            </span>
            <div>
              <h2 className="reader-ai-title">朗读</h2>
              <p className="reader-ai-subtitle">{engineLabel} · {langHint}</p>
            </div>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭朗读面板"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="reader-tts-body">
          <div className="reader-tts-status-row">
            <span className={clsx('reader-tts-badge', `is-${statusKey}`)} data-tts-status-label>
              <i aria-hidden="true" />
              {statusLabel}
            </span>
            {playing || paused ? (
              <span className="reader-tts-playing-title" title={progressText}>
                {paused ? '已暂停' : '正在朗读'}
              </span>
            ) : null}
          </div>

          {error ? (
            <div className="reader-tts-callout is-error" role="alert" data-tts-error>
              <AlertTriangle size={17} strokeWidth={1.9} aria-hidden="true" />
              <div>
                <strong>无法朗读</strong>
                <p>{error}</p>
                <p className="reader-tts-hint">请在系统设置中安装或启用对应语言的语音包，或改用支持系统语音的浏览器（如 Edge / Chrome）。朗读仅调用设备可用的系统语音，不会连接外部翻译服务。</p>
              </div>
            </div>
          ) : null}

          {notice ? (
            <div className="reader-tts-callout is-notice" data-tts-notice>
              <Volume2 size={16} strokeWidth={1.9} aria-hidden="true" />
              <p>{notice}</p>
            </div>
          ) : null}

          <div className="reader-tts-controls">
            <button
              type="button"
              className={clsx('reader-tts-primary', playing && 'is-playing')}
              data-tts-toggle
              onClick={onToggle}
              aria-label={toggleLabel}
              title={toggleLabel}
            >
              {playing ? (
                <Pause size={17} strokeWidth={2} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={17} strokeWidth={2} fill="currentColor" aria-hidden="true" />
              )}
              {toggleLabel}
            </button>
            <button
              type="button"
              className="reader-tts-stop"
              data-tts-stop
              onClick={onStop}
              disabled={status === 'idle'}
              aria-label="停止朗读"
              title="停止朗读"
            >
              <Square size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
              停止
            </button>
          </div>

          <div className="reader-tts-rate" role="group" aria-label="语速">
            <span className="reader-tts-rate-label">语速</span>
            <div className="reader-tts-rate-options">
              {TTS_RATE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={clsx('reader-tts-rate-chip', rate === option && 'is-active')}
                  data-tts-rate={option}
                  onClick={() => onRateChange(option)}
                  aria-pressed={rate === option}
                  aria-label={`语速 ${option} 倍`}
                  title={`语速 ${option}×`}
                >
                  {option}×
                </button>
              ))}
            </div>
          </div>

          <p className="reader-tts-progress" data-tts-progress aria-live="polite">
            {progressText}
          </p>
          <p className="reader-tts-foot">仅使用设备可用的系统语音；离开阅读器会自动停止朗读。</p>
        </div>
      </div>
    </div>
  );
}
