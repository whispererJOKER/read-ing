import { useRef, useState } from 'react';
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
import type { AIConfig, Book } from '../../types';
import type { ChapterJobState } from './useTranslationEngine';
import BookChatPanel from './BookChatPanel';
import {
  FORWARD_PRETRANSLATION_DEFAULT_CHARS,
  FORWARD_PRETRANSLATION_MAX_CHARS,
  FORWARD_PRETRANSLATION_MIN_CHARS,
} from '../../lib/translationBatch';
import type { ForwardJobState } from '../../hooks/useForwardTranslation';
import { useDialog } from './useDialog';
import '../../styles/forward.css';
import '../../styles/bookChat.css';

export interface AiPopoverProps {
  open: boolean;
  ai: AIConfig;
  configured: boolean;
  book: Book;
  chapterIndex: number;
  onJumpToCitation: (chapterIndex: number, blockId: number) => void;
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
  forwardJob: ForwardJobState;
  onForwardStart: (windowChars: number) => void;
  onForwardPause: () => void;
  onForwardResume: () => void;
  onForwardCancel: () => void;
  onForwardRetry: () => void;
}

/**
 * 顶栏 AI 双语面板（桌面 popover / 移动端 bottom sheet）：
 * 当前模型与目标语言、是否已配置、显示译文开关、翻译整章 / 可见段落 / 停止 / 清除本章、整章进度、设置入口。
 */
export default function AiPopover({
  open,
  ai,
  configured,
  book,
  chapterIndex,
  onJumpToCitation,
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
  forwardJob,
  onForwardStart,
  onForwardPause,
  onForwardResume,
  onForwardCancel,
  onForwardRetry,
}: AiPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialog(open, panelRef, onClose, { trapFocus: false, initialFocusPanel: true });
  const [tab, setTab] = useState<'translate' | 'chat'>('translate');
  const [forwardChars, setForwardChars] = useState(String(FORWARD_PRETRANSLATION_DEFAULT_CHARS));
  const [forwardConfirmed, setForwardConfirmed] = useState(false);
  const parsedForwardChars = Math.min(
    FORWARD_PRETRANSLATION_MAX_CHARS,
    Math.max(FORWARD_PRETRANSLATION_MIN_CHARS, Math.floor(Number(forwardChars) || FORWARD_PRETRANSLATION_DEFAULT_CHARS)),
  );
  const forwardActive = forwardJob.active || forwardJob.status === 'running';
  const forwardPaused = forwardJob.status === 'paused' || forwardJob.paused;
  const forwardDone = forwardJob.status === 'done' || forwardJob.status === 'error';
  const forwardPct =
    forwardJob.total > 0 ? Math.min(100, Math.round((forwardJob.done / forwardJob.total) * 100)) : 0;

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
        aria-label="AI 阅读助手"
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
              <h2 className="reader-ai-title">AI 阅读助手</h2>
              <p className="reader-ai-subtitle">双语翻译与书内问答 · 自带 OpenAI 兼容接口</p>
            </div>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭 AI 面板"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="reader-ai-tabs" role="tablist" aria-label="AI 功能">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'translate'}
            className={clsx('reader-ai-tab', tab === 'translate' && 'is-active')}
            onClick={() => setTab('translate')}
            data-ai-tab="translate"
          >
            双语翻译
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chat'}
            className={clsx('reader-ai-tab', tab === 'chat' && 'is-active')}
            onClick={() => setTab('chat')}
            data-ai-tab="chat"
          >
            问书
          </button>
        </div>

        <div className="reader-ai-body">
          {tab === 'chat' ? (
            <BookChatPanel
              book={book}
              chapterIndex={chapterIndex}
              ai={ai}
              configured={configured}
              onOpenSettings={onOpenSettings}
              onJumpToCitation={onJumpToCitation}
            />
          ) : (
          <>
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
                <p>填入 Base URL、密钥与模型；密钥仅存本机。</p>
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

              <div className="reader-ai-forward" data-ai-forward>
                <div className="reader-ai-forward-title">
                  <span>
                    <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" />
                    前向预翻译（按字符）
                  </span>
                  <em>
                    默认 {FORWARD_PRETRANSLATION_DEFAULT_CHARS} · 最多 {FORWARD_PRETRANSLATION_MAX_CHARS} 字符
                  </em>
                </div>
                <p className="reader-ai-forward-desc">
                  从当前位置向后预翻译未缓存段落；点击后才调用你配置的 API，可能产生费用（按服务商计费），不会自动启动。
                </p>
                <div className="reader-ai-forward-row">
                  <label className="reader-ai-forward-chars">
                    <span>向后字符数</span>
                    <input
                      type="number"
                      className="input"
                      min={FORWARD_PRETRANSLATION_MIN_CHARS}
                      max={FORWARD_PRETRANSLATION_MAX_CHARS}
                      step={100}
                      value={forwardChars}
                      onChange={(event) => setForwardChars(event.target.value)}
                      disabled={forwardActive || forwardPaused}
                      data-ai-forward-chars
                      aria-label="前向预翻译字符数"
                    />
                  </label>
                  {forwardActive ? (
                    <>
                      <button type="button" className="reader-btn reader-ai-action-btn" onClick={onForwardPause} data-ai-action="forward-pause">
                        暂停预翻译
                      </button>
                      <button type="button" className="reader-btn reader-ai-action-btn is-danger" onClick={onForwardCancel} data-ai-action="forward-cancel">
                        取消预翻译
                      </button>
                    </>
                  ) : forwardPaused ? (
                    <>
                      <button type="button" className="reader-btn reader-ai-action-btn" onClick={onForwardResume} data-ai-action="forward-resume">
                        继续预翻译
                      </button>
                      <button type="button" className="reader-btn reader-ai-action-btn is-danger" onClick={onForwardCancel} data-ai-action="forward-cancel">
                        取消预翻译
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="reader-btn reader-ai-action-btn reader-ai-forward-start"
                      onClick={() => onForwardStart(parsedForwardChars)}
                      disabled={!forwardConfirmed}
                      data-ai-action="forward-start"
                    >
                      预翻译后续 {parsedForwardChars} 字符
                    </button>
                  )}
                </div>
                <label className="reader-ai-forward-confirm">
                  <input
                    type="checkbox"
                    checked={forwardConfirmed}
                    onChange={(event) => setForwardConfirmed(event.target.checked)}
                    disabled={forwardActive || forwardPaused}
                    data-ai-forward-confirm
                  />
                  <span>我了解这会消耗我自己配置的 API 额度（可能产生费用），并由我手动启动</span>
                </label>
                {forwardJob.status !== 'idle' ? (
                  <div className="reader-ai-forward-progress" role="status" aria-live="polite" data-ai-forward-progress>
                    <div className="reader-ai-progress-row">
                      <span>
                        {forwardActive
                          ? '正在预翻译…'
                          : forwardPaused
                            ? '预翻译已暂停'
                            : forwardJob.status === 'done'
                              ? forwardJob.failed > 0
                                ? '预翻译完成（有失败项）'
                                : '预翻译完成'
                              : '预翻译出错'}
                      </span>
                      <strong data-ai-forward-count>
                        {forwardJob.done} / {forwardJob.total} 段 · {forwardJob.charsDone} / {forwardJob.charsTotal} 字符
                      </strong>
                    </div>
                    <div
                      className="reader-ai-progress-track"
                      role="progressbar"
                      aria-label="前向预翻译进度"
                      aria-valuemin={0}
                      aria-valuemax={Math.max(1, forwardJob.total)}
                      aria-valuenow={forwardJob.done}
                    >
                      <span style={{ width: `${forwardPct}%` }} />
                    </div>
                    {forwardJob.error ? <p className="reader-ai-progress-hint">{forwardJob.error}</p> : null}
                    {forwardPaused ? <p className="reader-ai-progress-hint">已暂停；in-flight 请求已取消，继续时重试当前批次。</p> : null}
                    {forwardDone && forwardJob.failed > 0 ? (
                      <button type="button" className="reader-btn reader-ai-action-btn" onClick={onForwardRetry} data-ai-action="forward-retry">
                        重试失败项（{forwardJob.failed} 段）
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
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
          </>
          )}
        </div>

        <footer className="reader-ai-foot">
          <button
            type="button"
            className="reader-ai-foot-btn"
            onClick={onOpenSettings}
            data-ai-open-settings
          >
            <Settings2 size={15} strokeWidth={1.9} aria-hidden="true" />
            AI 设置
          </button>
          <span className="reader-ai-foot-hint">
            {tab === 'chat' ? '仅问题与所选摘录发送至你配置的接口' : '原文仅发送至你配置的接口'}
          </span>
        </footer>
      </div>
    </div>
  );
}
