import { useRef } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { AIConfig } from '../../types';
import AISettingsPanel from '../AISettingsPanel';
import { useDialog } from './useDialog';

export interface AiSetupModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (ai: AIConfig) => void;
}

/**
 * 阅读器内 AI 配置弹层：未配置时点击翻译 / 顶栏 AI 按钮或 AI 面板里的「AI 翻译设置」打开。
 * 内嵌 AISettingsPanel（compact），保存后由阅读器决定是否自动继续未完成的翻译意图。
 */
export default function AiSetupModal({ open, onClose, onSaved }: AiSetupModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialog(open, panelRef, onClose, { trapFocus: true, initialFocusPanel: true });

  if (!open) return null;

  return (
    <div
      className="reader-overlay reader-overlay--modal"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="reader-modal reader-ai-modal"
        role="dialog"
        aria-modal="true"
        aria-label="连接你的 AI 翻译"
        tabIndex={-1}
        data-ai-modal
      >
        <header className="reader-ai-modal-head">
          <span className="reader-ai-modal-icon" aria-hidden="true">
            <Sparkles size={20} strokeWidth={1.9} />
          </span>
          <div className="reader-ai-modal-titles">
            <h2>连接你的 AI 翻译</h2>
            <p>使用你自己的 OpenAI 兼容接口。保存后会自动继续刚才的翻译，也可以随时在顶栏 AI 面板中调整。</p>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭 AI 配置"
            title="关闭 (Esc)"
          >
            <X size={19} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>
        <div className="reader-ai-modal-body">
          <AISettingsPanel compact onSaved={onSaved} />
        </div>
      </div>
    </div>
  );
}
