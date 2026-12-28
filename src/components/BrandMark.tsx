import clsx from 'clsx';

export interface BrandMarkProps {
  size?: number;
  className?: string;
  /** 装饰性使用时默认 aria-hidden；传入 title 会生成可访问名称 */
  title?: string;
}

/**
 * Read I.N.G 品牌标记：墨色圆角方印 + 米白打开的书 + 赤陶星芒。
 */
export default function BrandMark({ size = 40, className, title }: BrandMarkProps) {
  const labelled = Boolean(title);
  return (
    <svg
      className={clsx('brand-mark', className)}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={labelled ? 'img' : undefined}
      aria-label={title}
      aria-hidden={labelled ? undefined : true}
      focusable="false"
    >
      <rect width="48" height="48" rx="14" fill="#221F1A" />
      <rect x="2.25" y="2.25" width="43.5" height="43.5" rx="12" stroke="#F5EFE2" strokeOpacity="0.14" strokeWidth="1.2" />
      {/* 米白书页 */}
      <path
        d="M9.6 18.5c4.2-1.9 8-1.6 11.3 0.8v14.2c-3.3-2.2-7.1-2.5-11.3-0.7V18.5Z"
        fill="#F5EFE2"
      />
      <path
        d="M38.4 18.5c-4.2-1.9-8-1.6-11.3 0.8v14.2c3.3-2.2 7.1-2.5 11.3-0.7V18.5Z"
        fill="#F5EFE2"
      />
      {/* 书页上的行线 */}
      <path d="M12.6 23.4c2-0.6 3.9-0.6 5.6 0.1" stroke="#221F1A" strokeOpacity="0.34" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M12.6 26.8c2-0.6 3.9-0.6 5.6 0.1" stroke="#221F1A" strokeOpacity="0.34" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M35.4 23.4c-2-0.6-3.9-0.6-5.6 0.1" stroke="#221F1A" strokeOpacity="0.34" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M35.4 26.8c-2-0.6-3.9-0.6-5.6 0.1" stroke="#221F1A" strokeOpacity="0.34" strokeWidth="1.2" strokeLinecap="round" />
      {/* 赤陶星芒 */}
      <path
        d="M37.8 5.6c0.62 3.5 1.55 4.43 5.05 5.05-3.5 0.62-4.43 1.55-5.05 5.05-0.62-3.5-1.55-4.43-5.05-5.05 3.5-0.62 4.43-1.55 5.05-5.05Z"
        fill="#E5835C"
      />
      {/* 金色星点 */}
      <circle cx="11.4" cy="12.6" r="1.7" fill="#E2B45A" />
      <circle cx="41.6" cy="24.4" r="1" fill="#E2B45A" fillOpacity="0.8" />
    </svg>
  );
}
