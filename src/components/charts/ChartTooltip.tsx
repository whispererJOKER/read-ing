import type { ReactNode } from 'react';

export interface TooltipPayloadItem {
  value?: number | string | Array<number | string>;
  name?: string | number;
  dataKey?: string | number;
  color?: string;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipRow {
  label: string;
  value: ReactNode;
  color?: string;
}

export interface ChartTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadItem>;
  label?: string | number;
  /** 自定义标题：参数为数据行与默认 label */
  title?: (row: Record<string, unknown>, label: string) => ReactNode;
  /** 自定义数据行 */
  rows?: (row: Record<string, unknown>) => ChartTooltipRow[];
}

/** Recharts 自定义中文 Tooltip（纸墨色浮层） */
export default function ChartTooltip({ active, payload, label, title, rows }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = (payload[0]?.payload ?? {}) as Record<string, unknown>;
  const labelText = label == null ? '' : String(label);
  const heading = title ? title(row, labelText) : labelText;
  const items = rows ? rows(row) : [];

  return (
    <div className="chart-tooltip">
      {heading ? <p className="chart-tooltip-title">{heading}</p> : null}
      {items.length > 0 ? (
        <ul className="chart-tooltip-list">
          {items.map((item, index) => (
            <li key={`${item.label}-${index}`}>
              {item.color ? (
                <span className="chart-tooltip-dot" style={{ background: item.color }} aria-hidden="true" />
              ) : null}
              <span className="chart-tooltip-label">{item.label}</span>
              <span className="chart-tooltip-value">{item.value}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
