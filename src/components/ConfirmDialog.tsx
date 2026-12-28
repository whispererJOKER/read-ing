import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import Modal from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 基于 Modal 的确认对话框：默认聚焦「取消」，危险操作使用 danger 色调 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      title={title}
      description={description}
      size="sm"
      onClose={loading ? undefined : onCancel}
      className="confirm-dialog"
      ariaLabel={typeof title === 'string' ? title : '确认操作'}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={loading} data-autofocus>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={loading}
            aria-busy={loading || undefined}
            data-confirm-action
          >
            {loading ? <Loader2 className="spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </button>
        </>
      }
    />
  );
}
