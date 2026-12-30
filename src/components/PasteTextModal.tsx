import { useEffect, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import Modal from './Modal';
import { useToast } from './ToastProvider';
import { errorMessage } from './ui-utils';
import { useApp } from '../store/AppContext';
import { PASTED_TEXT_MAX_CHARS } from '../lib/parsers';
import type { Book } from '../types';

export interface PasteTextModalProps {
  open: boolean;
  onClose: () => void;
  onImported?: (book: Book) => void;
}

/** 粘贴文本导入：标题 / 作者可选，正文必填；纯本地导入为 TXT 书籍，不联网 */
export default function PasteTextModal({ open, onClose, onImported }: PasteTextModalProps) {
  const { importPastedText } = useApp();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setAuthor('');
    setText('');
    setError('');
    setSaving(false);
  }, [open]);

  const submit = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    if (saving) return;
    if (!text.trim()) {
      setError('请先粘贴正文内容');
      return;
    }
    if (text.length > PASTED_TEXT_MAX_CHARS) {
      setError(`粘贴内容过长（最多 ${PASTED_TEXT_MAX_CHARS.toLocaleString('en-US')} 字符）`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const book = await importPastedText({ title, author, text });
      toast.success(`《${book.title}》已加入书架`, { title: '粘贴导入成功', duration: 4200 });
      onImported?.(book);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title="粘贴文本"
      description="把文章、章节或笔记直接粘贴进来，保存为本地 TXT 书籍；不会上传任何内容。"
      size="md"
      className="paste-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving} data-autofocus>
            取消
          </button>
          <button
            type="submit"
            form="paste-text-form"
            className="btn btn-primary"
            disabled={saving}
            aria-busy={saving || undefined}
            data-testid="paste-submit-button"
          >
            {saving ? <Loader2 className="spin" aria-hidden="true" /> : null}
            {saving ? '正在导入…' : '导入到书架'}
          </button>
        </>
      }
    >
      <form id="paste-text-form" className="paste-form" onSubmit={(event) => void submit(event)} data-testid="paste-text-form">
        <div className="paste-form-row">
          <label className="notebook-editor-field">
            <span className="notebook-editor-label">标题（可留空）</span>
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="留空则使用「粘贴文本」"
              maxLength={200}
              autoComplete="off"
              data-testid="paste-title-input"
            />
          </label>
          <label className="notebook-editor-field">
            <span className="notebook-editor-label">作者（可选）</span>
            <input
              className="input"
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              placeholder="如：佚名"
              maxLength={200}
              autoComplete="off"
              data-testid="paste-author-input"
            />
          </label>
        </div>
        <label className="notebook-editor-field">
          <span className="notebook-editor-label">正文</span>
          <textarea
            className="input notebook-textarea paste-textarea"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (error) setError('');
            }}
            placeholder="在此粘贴正文…（支持按「第X章 / Chapter N」自动分章）"
            rows={12}
            spellCheck={false}
            data-testid="paste-body-input"
          />
        </label>
        <p className="paste-hint">
          仅保存在本机浏览器 / 应用存储，不会上传；当前 {text.length.toLocaleString('en-US')} 字符（上限{' '}
          {PASTED_TEXT_MAX_CHARS.toLocaleString('en-US')}）
        </p>
        {error ? (
          <p className="paste-error" role="alert" data-testid="paste-error">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
