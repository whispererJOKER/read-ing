import { useRef } from 'react';
import clsx from 'clsx';
import {
  AlertTriangle,
  Eye,
  ScanText,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { AIConfig } from '../../types';
import type { ChapterJobState } from './useTranslationEngine';
import { useDialog } from './useDialog';

export interface AiPopoverProps {
  open: boolean;
  ai: AIConfig;
  configured: boolean;
  showTranslations: boolean;
  translationCount: number;
  hasErrors: boolean;
  loadingCount: number;
  cacheLoading: boolean;
  chapterJob: ChapterJobState;
  onClose: () => void;
  onToggleShowTranslations: () => void;
  onTranslateChapter: () => void;
  onTranslateVisible: () => void;
  onStop: () => void;
  onClearChapter: () => void;
  onOpenSettings: () => void;
  onConnectAI: () => void;
}

/**
 * 顶栏 AI 双语面板（桌面 popover / 移动端 bottom sheet）：
 * 当前模型与目标语言、是否已配置、显示译文开关、翻译整章 / 可见段落 / 停止 / 清除本章、整章进度、设置入口。
 */
export default function AiPopover({
  open,
  ai,
  configured,
  showTranslations,
  translationCount,
  hasErrors,
  loadingCount,
  cacheLoading,
  chapterJob,
  onClose,
  onToggleShowTranslations,
  onTranslateChapter,
  onTranslateVisible,
  onStop,
  onClearChapter,
  onOpenSettings,
  onConnectAI,
}: AiPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialog(open, panelRef, onClose, { trapFocus: false, initialFocusPanel: true });

  if (!open) return null;

  const busy = chapterJob.active || loadingCount > 0;
  const jobActive = chapterJob.active;
  const total = chapterJob.total;
  const pct = total > 0 ? Math.min(100, Math.round((chapterJob.done / total) * 100)) : 0;
  const lastSummaryFailed = !jobActive && !chapterJob.cancelled && chapterJob.failed > 0;
  const lastSummaryCancelled = !jobActive && chapterJob.cancelled;
  const canClear = translationCount > 0 || hasErrors || busy;

  return (
    <div className="reader-ai-layer">
      <div className="reader-ai-backdrop" onMouseDown={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="reader-ai-popover"
        role="dialog"
        aria-modal="false"
        aria-label="AI 双语翻译"
        tabIndex={-1}
        data-ai-popover
      >
        <div className="reader-ai-grabber" aria-hidden="true" />

        <header className="reader-ai-head">
          <div className="reader-ai-head-title">
            <span className="reader-ai-head-icon" aria-hidden="true">
              <Sparkles size={17} strokeWidth={1.9} />
            </span>
            <div>
              <h2 className="reader-ai-title">AI 双语翻译</h2>
              <p className="reader-ai-subtitle">译文内联显示在原文下方 · 自带 OpenAI 兼容接口</p>
            </div>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭 AI 翻译面板"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="reader-ai-body">
          {/* 状态 */}
          <div className="reader-ai-status" data-ai-status={busy ? 'busy' : configured ? 'configured' : 'unconfigured'}>
            <span
              className={clsx(
                'reader-ai-status-badge',
                busy ? 'is-busy' : configured ? 'is-ok' : 'is-off',
              )}
            >
              <i aria-hidden="true" />
              {busy ? '翻译中' : configured ? '已配置' : '未配置'}
            </span>
            {configured ? (
              <span className="reader-ai-status-meta" title={`模型：${ai.model} · 目标语言：${ai.targetLanguage}`}>
                <span className="reader-ai-status-model">{ai.model}</span>
                <span className="reader-ai-status-sep" aria-hidden="true">
                  ·
                </span>
                <span>{ai.targetLanguage}</span>
              </span>
            ) : (
              <span className="reader-ai-status-meta">尚未连接翻译服务</span>
            )}
          </div>

          {!configured ? (
            <div className="reader-ai-callout" data-ai-callout>
              <span className="reader-ai-callout-icon" aria-hidden="true">
                <Sparkles size={18} strokeWidth={1.9} />
              </span>
              <div className="reader-ai-callout-copy">
                <strong>连接你的 AI 翻译</strong>
                <p>填入你自己的 Base URL、密钥与模型，保存后即可逐段或整章生成译文。密钥只保存在此浏览器。</p>
              </div>
              <button
                type="button"
                className="reader-btn reader-btn--primary reader-ai-connect"
                onClick={onConnectAI}
                data-ai-connect
              >
                连接 AI 翻译
              </button>
            </div>
          ) : null}

          {/* 显示开关 */}
          <div className="reader-ai-toggle-row">
            <div className="reader-ai-toggle-copy">
              <span className="reader-ai-toggle-label">
                <Eye size={15} strokeWidth={1.9} aria-hidden="true" />
                显示译文
              </span>
              <span className="reader-ai-toggle-desc">
                {cacheLoading
                  ? '正在读取本章译文缓存…'
                  : translationCount > 0
                    ? `本章已有 ${translationCount} 段译文${showTranslations ? '，正显示在原文下方' : '，当前已隐藏'}`
                    : '隐藏译文不会清除已缓存的译文'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showTranslations}
              aria-label="显示 AI 译文"
              className={clsx('reader-switch', showTranslations && 'is-on')}
              onClick={onToggleShowTranslations}
              data-ai-toggle-visibility
            >
              <span className="reader-switch-thumb" aria-hidden="true" />
            </button>
          </div>

          {configured ? (
            <>
              <div className="reader-ai-actions">
                <button
                  type="button"
                  className="reader-ai-primary-action"
                  onClick={onTranslateChapter}
                  disabled={jobActive}
                  data-ai-action="translate-chapter"
                >
                  <span className="reader-ai-action-icon" aria-hidden="true">
                    <Sparkles size={18} strokeWidth={1.9} />
                  </span>
                  <span className="reader-ai-action-copy">
                    <strong>翻译整章</strong>
                    <em>跳过已有译文与图片 · 并发 2 · 自动缓存</em>
                  </span>
                </button>

                <div className="reader-ai-action-grid">
                  {busy ? (
                    <button
                      type="button"
                      className="reader-btn reader-ai-action-btn is-danger"
                      onClick={onStop}
                      data-ai-action="stop"
                    >
                      <Square size={14} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                      停止翻译
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="reader-btn reader-ai-action-btn"
                      onClick={onTranslateVisible}
                      data-ai-action="translate-visible"
                    >
                      <ScanText size={15} strokeWidth={1.9} aria-hidden="true" />
                      翻译可见段落
                    </button>
                  )}
                  <button
                    type="button"
                    className="reader-btn reader-ai-action-btn reader-ai-action-btn--clear"
                    onClick={onClearChapter}
                    disabled={!canClear}
                    data-ai-action="clear"
                  >
                    <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
                    清除本章译文
                  </button>
                </div>
              </div>

              {jobActive ? (
                <div className="reader-ai-progress" role="status" aria-live="polite" data-ai-progress>
                  <div className="reader-ai-progress-row">
                    <span>{chapterJob.scope === 'visible' ? '正在翻译可见段落…' : '正在翻译整章…'}</span>
                    <strong data-ai-progress-count>
                      {chapterJob.done} / {chapterJob.total}
                    </strong>
                  </div>
                  <div
                    className="reader-ai-progress-track"
                    role="progressbar"
                    aria-label="翻译进度"
                    aria-valuemin={0}
                    aria-valuemax={total}
                    aria-valuenow={chapterJob.done}
                  >
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <p className="reader-ai-progress-hint">
                    {chapterJob.failed > 0
                      ? `${chapterJob.failed} 段失败，其余继续翻译中；可随时停止。`
                      : '每完成一段即写入本地缓存，可随时停止。'}
                  </p>
                </div>
              ) : null}

              {lastSummaryFailed ? (
                <div className="reader-ai-summary is-warning" role="status" data-ai-summary>
                  <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
                  <span>
                    上次完成 {chapterJob.succeeded} 段，{chapterJob.failed} 段失败，可在段落下方点击「重试」。
                  </span>
                </div>
              ) : null}

              {lastSummaryCancelled ? (
                <div className="reader-ai-summary" role="status" data-ai-summary>
                  <Square size={13} strokeWidth={2} aria-hidden="true" />
                  <span>
                    已停止翻译：完成 {chapterJob.succeeded} / {chapterJob.total} 段，已完成内容已保留。
                  </span>
                </div>
              ) : null}
            </>
          ) : null}

          {busy && !configured ? (
            <div className="reader-ai-progress" role="status">
              <div className="reader-ai-progress-row">
                <span>正在翻译…</span>
                <strong>{loadingCount} 段进行中</strong>
              </div>
            </div>
          ) : null}
        </div>

        <footer className="reader-ai-foot">
          <button
            type="button"
            className="reader-ai-foot-btn"
            onClick={onOpenSettings}
            data-ai-open-settings
          >
            <Settings2 size={15} strokeWidth={1.9} aria-hidden="true" />
            AI 翻译设置
          </button>
          <span className="reader-ai-foot-hint">原文仅发送至你配置的接口</span>
        </footer>
      </div>
    </div>
  );
}
