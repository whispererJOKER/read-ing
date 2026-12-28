import type { ReactNode } from 'react';
import clsx from 'clsx';

export interface EmptyStateProps {
  icon?: ReactNode;
  illustration?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** compact 用于卡片内部的小号空态 */
  variant?: 'default' | 'compact';
  className?: string;
}

/** 通用空状态：插画 / 图标 + 标题 + 说明 + 操作 */
export default function EmptyState({
  icon,
  illustration,
  title,
  description,
  actions,
  variant = 'default',
  className,
}: EmptyStateProps) {
  return (
    <div className={clsx('empty', `empty--${variant}`, className)}>
      {illustration ? <div className="empty-illustration">{illustration}</div> : null}
      {!illustration && icon ? <div className="empty-icon">{icon}</div> : null}
      <h3 className="empty-title">{title}</h3>
      {description ? <p className="empty-desc">{description}</p> : null}
      {actions ? <div className="empty-actions">{actions}</div> : null}
    </div>
  );
}
