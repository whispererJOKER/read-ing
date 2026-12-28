import { memo } from 'react';
import { AlertCircle, Copy, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';

export interface TranslationBlockProps {
  blockId: number;
  /** 已完成 / 缓存的译文 */
  translated?: string;
  /** 流式输出中的当前文本 */
  streamingText?: string;
  isLoading: boolean;
  error?: string;
  targetLanguage: string;
  modelName: string;
  onRetranslate: (blockId: number) => void;
  onCopy: (text: string) => void;
}

/**
 * 内联译文卡片：显示在对应源段落正下方、同一内容列。
 * - 流式输出：实时文本 + 脉冲光标；
 * - 等待首个 token：骨架行；
 * - 错误：可读错误 + 重试按钮；
 * - 操作：复制、重新翻译。
 */
function TranslationBlockInner({
  blockId,
  translated,
  streamingText,
  isLoading,
  error,
  targetLanguage,
  modelName,
  onRetranslate,
  onCopy,
}: TranslationBlockProps) {
  const hasFinal = typeof translated === 'string' && translated.length > 0;
  const hasStreaming = typeof streamingText === 'string' && streamingText.length > 0;
  const showStreaming = isLoading && hasStreaming;
  const showFinal = !showStreaming && hasFinal;
  const showSkeleton = isLoading && !hasStreaming && !hasFinal;
  const retranslatingWithOld = isLoading && !hasStreaming && hasFinal;
  const showError = !!error;
  const visibleText = showStreaming ? streamingText! : showFinal ? translated! : '';

  if (!showStreaming && !showFinal && !showSkeleton && !showError) return null;

  return (
    <div
      className="reader-translation"
      data-translation-block
      data-block-id={blockId}
      aria-label="AI 译文"
      aria-busy={isLoading}
    >
      <div className="reader-translation-head">
        <div className="reader-translation-label">
          <Sparkles size={13} strokeWidth={1.9} aria-hidden="true" />
          <span className="reader-translation-eyebrow">
            AI 译文 · {targetLanguage}
            {modelName ? <span className="reader-translation-model"> · {modelName}</span> : null}
          </span>
        </div>
        <div className="reader-translation-tools">
          {retranslatingWithOld ? (
            <span className="reader-translation-working">
              <RefreshCw size={12} className="reader-spin" aria-hidden="true" />
              正在重新翻译
            </span>
          ) : null}
          {visibleText ? (
            <button
              type="button"
              className="reader-trans-icon-btn"
              onClick={() => onCopy(visibleText)}
              aria-label="复制译文"
              title="复制译文"
            >
              <Copy size={14} strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="reader-trans-icon-btn"
            onClick={() => onRetranslate(blockId)}
            disabled={isLoading}
            aria-label="重新翻译本段"
            title="重新翻译本段"
          >
            <RefreshCw
              size={14}
              strokeWidth={1.9}
              className={isLoading ? 'reader-spin' : undefined}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {showSkeleton ? (
        <div className="reader-trans-skeleton" aria-label="正在生成译文" role="status">
          <span style={{ width: '96%' }} />
          <span style={{ width: '88%' }} />
          <span style={{ width: '58%' }} />
        </div>
      ) : null}

      {showStreaming || showFinal ? (
        <p className="reader-translation-text">
          {visibleText}
          {showStreaming ? <span className="reader-trans-cursor" aria-hidden="true" /> : null}
        </p>
      ) : null}

      {showError ? (
        <div className="reader-trans-error" role="alert">
          <AlertCircle size={17} strokeWidth={1.9} aria-hidden="true" />
          <div className="reader-trans-error-body">
            <strong>翻译失败</strong>
            <p>{error}</p>
          </div>
          <button
            type="button"
            className="reader-trans-retry"
            onClick={() => onRetranslate(blockId)}
            disabled={isLoading}
          >
            <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
            重试
          </button>
        </div>
      ) : null}
    </div>
  );
}

const TranslationBlock = memo(TranslationBlockInner);
export default TranslationBlock;
