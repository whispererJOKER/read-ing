import { ArrowLeft, Bookmark, Languages, Loader2, NotebookPen, PanelLeft, Search, Volume2 } from 'lucide-react';
import clsx from 'clsx';

export interface ReaderToolbarProps {
  bookTitle: string;
  chapterTitle: string;
  percent: number;
  bookmarkActive: boolean;
  aiConfigured: boolean;
  aiVisible: boolean;
  aiBusy: boolean;
  aiBadgeCount: number;
  aiPanelOpen: boolean;
  tocOpen: boolean;
  annotationsOpen: boolean;
  appearanceOpen: boolean;
  searchOpen: boolean;
  ttsOpen: boolean;
  ttsStatus: 'idle' | 'playing' | 'paused' | 'error';
  onBack: () => void;
  onToggleBookmark: () => void;
  onOpenSearch: () => void;
  onOpenToc: () => void;
  onOpenAnnotations: () => void;
  onAiClick: () => void;
  onTtsClick: () => void;
  onOpenAppearance: () => void;
}

/**
 * 阅读器顶栏：返回书库、书名 + 章节（截断）、全书进度百分比、书签、目录、笔记与书签、AI 双语、Aa 排版。
 * 最顶部 2px 为整书阅读进度条。
 */
export default function ReaderToolbar({
  bookTitle,
  chapterTitle,
  percent,
  bookmarkActive,
  aiConfigured,
  aiVisible,
  aiBusy,
  aiBadgeCount,
  aiPanelOpen,
  tocOpen,
  annotationsOpen,
  appearanceOpen,
  searchOpen,
  ttsOpen,
  ttsStatus,
  onBack,
  onToggleBookmark,
  onOpenSearch,
  onOpenToc,
  onOpenAnnotations,
  onAiClick,
  onTtsClick,
  onOpenAppearance,
}: ReaderToolbarProps) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const rounded = Math.round(clamped);

  let aiLabel = 'AI 双语翻译';
  if (aiBusy) aiLabel = 'AI 双语翻译（正在翻译）';
  else if (!aiConfigured) aiLabel = 'AI 双语翻译（尚未配置，点击连接）';
  else if (aiVisible) aiLabel = 'AI 双语翻译（已显示译文）';
  else aiLabel = 'AI 双语翻译（已隐藏译文）';

  return (
    <header className="reader-toolbar" data-reader-toolbar>
      <div
        className="reader-progress-track"
        role="progressbar"
        aria-label="全书阅读进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
      >
        <span className="reader-progress-fill" style={{ width: `${clamped}%` }} />
      </div>

      <div className="reader-toolbar-inner">
        <div className="reader-toolbar-left">
          <button
            type="button"
            className="reader-tool-btn reader-tool-btn--back"
            data-toolbar-action="back"
            onClick={onBack}
            aria-label="返回书库"
            title="返回书库"
          >
            <ArrowLeft size={20} strokeWidth={1.9} aria-hidden="true" />
          </button>
          <div className="reader-toolbar-titles">
            <span className="reader-toolbar-book" title={bookTitle}>
              {bookTitle}
            </span>
            <span className="reader-toolbar-chapter" title={chapterTitle}>
              {chapterTitle}
            </span>
          </div>
        </div>

        <div
          className="reader-toolbar-progress"
          title={`全书阅读进度 ${clamped.toFixed(1)}%`}
          aria-label={`全书已读 ${clamped.toFixed(1)}%`}
          data-reader-percent
        >
          <span className="reader-toolbar-progress-num">{rounded}</span>
          <span className="reader-toolbar-progress-pct">%</span>
        </div>

        <div className="reader-toolbar-right">
          <button
            type="button"
            className={clsx('reader-tool-btn', 'reader-tool-btn--bookmark', bookmarkActive && 'is-active')}
            data-toolbar-action="bookmark"
            onClick={onToggleBookmark}
            aria-label={bookmarkActive ? '移除当前书签' : '添加当前书签'}
            aria-pressed={bookmarkActive}
            title={bookmarkActive ? '移除当前书签 (B)' : '添加当前书签 (B)'}
          >
            <Bookmark
              size={19}
              strokeWidth={1.9}
              fill={bookmarkActive ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            className={clsx('reader-tool-btn', searchOpen && 'is-active')}
            data-toolbar-action="search"
            onClick={onOpenSearch}
            aria-label="搜索书内内容"
            aria-expanded={searchOpen}
            title="搜索书内内容"
          >
            <Search size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={clsx('reader-tool-btn', tocOpen && 'is-active')}
            data-toolbar-action="toc"
            onClick={onOpenToc}
            aria-label="目录"
            aria-expanded={tocOpen}
            title="目录"
          >
            <PanelLeft size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={clsx('reader-tool-btn', annotationsOpen && 'is-active')}
            data-toolbar-action="annotations"
            onClick={onOpenAnnotations}
            aria-label="笔记与书签"
            aria-expanded={annotationsOpen}
            title="笔记与书签"
          >
            <NotebookPen size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={clsx(
              'reader-tool-btn',
              'reader-tool-btn--tts',
              ttsOpen && 'is-open',
              (ttsStatus === 'playing' || ttsStatus === 'paused') && 'is-on',
            )}
            data-toolbar-action="tts"
            onClick={onTtsClick}
            aria-label={
              ttsStatus === 'playing'
                ? '朗读（正在朗读，点击打开朗读面板）'
                : ttsStatus === 'paused'
                  ? '朗读（已暂停，点击打开朗读面板）'
                  : '朗读（中英文语音朗读）'
            }
            aria-haspopup="dialog"
            aria-expanded={ttsOpen}
            title="朗读（中英文语音朗读）"
          >
            <Volume2 size={18} strokeWidth={1.9} aria-hidden="true" />
            <span className="reader-ai-btn-text reader-tts-btn-text">朗读</span>
            <span
              className={clsx(
                'reader-ai-indicator',
                'reader-ai-indicator--dot',
                ttsStatus === 'playing' || ttsStatus === 'paused' ? 'is-on' : 'is-off',
              )}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            className={clsx(
              'reader-tool-btn',
              'reader-tool-btn--ai',
              aiConfigured && aiVisible && 'is-on',
              aiBusy && 'is-busy',
              aiPanelOpen && 'is-open',
              !aiConfigured && 'is-unconfigured',
            )}
            data-toolbar-action="ai"
            onClick={onAiClick}
            aria-label={aiLabel}
            aria-haspopup="dialog"
            aria-expanded={aiPanelOpen}
            title={aiLabel}
          >
            {aiBusy ? (
              <Loader2 size={18} strokeWidth={1.9} className="reader-spin" aria-hidden="true" />
            ) : (
              <Languages size={18} strokeWidth={1.9} aria-hidden="true" />
            )}
            <span className="reader-ai-btn-text">AI 双语</span>
            {aiBusy ? (
              <span className="reader-ai-indicator reader-ai-indicator--busy" aria-hidden="true" />
            ) : aiBadgeCount > 0 && aiVisible ? (
              <span className="reader-ai-indicator reader-ai-indicator--count" aria-hidden="true">
                {aiBadgeCount > 99 ? '99+' : aiBadgeCount}
              </span>
            ) : (
              <span
                className={clsx(
                  'reader-ai-indicator',
                  'reader-ai-indicator--dot',
                  aiConfigured && aiVisible ? 'is-on' : 'is-off',
                )}
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            className={clsx('reader-tool-btn', 'reader-tool-btn--appearance', appearanceOpen && 'is-active')}
            data-toolbar-action="appearance"
            onClick={onOpenAppearance}
            aria-label="排版与主题"
            aria-expanded={appearanceOpen}
            title="排版与主题"
          >
            <span className="reader-aa-glyph" aria-hidden="true">
              Aa
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
