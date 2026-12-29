import { useRef } from 'react';
import clsx from 'clsx';
import { AlignJustify, AlignLeft, Check, Minus, Plus, Sparkles, X } from 'lucide-react';
import type { ReaderFont, ReaderPreferences, ReaderTextAlign, ReaderTheme } from '../../types';
import { READER_LIMITS } from '../../lib/defaults';
import { useDialog } from './useDialog';

export interface AppearanceDrawerProps {
  open: boolean;
  prefs: ReaderPreferences;
  onClose: () => void;
  onChange: (patch: Partial<ReaderPreferences>, opts?: { debounce?: boolean }) => void;
  onCommit: () => void;
}

const THEME_OPTIONS: Array<{ id: ReaderTheme; label: string; hint: string }> = [
  { id: 'paper', label: '纸感', hint: '象牙暖纸' },
  { id: 'sepia', label: '护眼', hint: '柔和米黄' },
  { id: 'dark', label: '夜间', hint: '深墨低光' },
];

const FONT_OPTIONS: Array<{ id: ReaderFont; name: string; desc: string; glyph: string; sub: string }> = [
  { id: 'serif', name: '思源宋体', desc: '中文衬线', glyph: '永', sub: 'Aa' },
  { id: 'sans', name: '思源黑体', desc: '中文无衬线', glyph: '永', sub: 'Aa' },
  { id: 'kai', name: '霞鹜文楷', desc: '中文楷体', glyph: '永', sub: 'Aa' },
  { id: 'system', name: '系统默认', desc: '跟随系统', glyph: '永', sub: 'Aa' },
  { id: 'lora', name: 'Lora', desc: '英文衬线', glyph: 'Ag', sub: 'Aa' },
  { id: 'inter', name: 'Inter', desc: '英文无衬线', glyph: 'Ag', sub: 'Aa' },
  { id: 'instrument', name: 'Instrument', desc: '英文展示', glyph: 'Ag', sub: 'Aa' },
  { id: 'mono', name: 'JetBrains Mono', desc: '等宽', glyph: '{a}', sub: '01' },
];

const WEIGHT_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 300, label: '细' },
  { value: 400, label: '常规' },
  { value: 500, label: '中等' },
  { value: 600, label: '半粗' },
  { value: 700, label: '粗' },
];

const ALIGN_OPTIONS: Array<{ id: ReaderTextAlign; label: string; Icon: typeof AlignLeft }> = [
  { id: 'left', label: '左对齐', Icon: AlignLeft },
  { id: 'justify', label: '两端对齐', Icon: AlignJustify },
];

const LIMITS = READER_LIMITS;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function fmt2(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

/** 排版抽屉：主题、字体、字号/字重/间距、对齐、缩进、版心与译文开关，即时生效并持久化。 */
export default function AppearanceDrawer({ open, prefs, onClose, onChange, onCommit }: AppearanceDrawerProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialog(open, panelRef, onClose, { trapFocus: true, initialFocusPanel: true });

  if (!open) return null;

  const changeFontSize = (next: number) => {
    onChange({ fontSize: clamp(Math.round(next), LIMITS.fontSize.min, LIMITS.fontSize.max) });
  };

  const changeLineHeight = (next: number) => {
    onChange(
      { lineHeight: clamp(roundTo(next, 1), LIMITS.lineHeight.min, LIMITS.lineHeight.max) },
      { debounce: true },
    );
  };

  const changeLetterSpacing = (next: number) => {
    onChange(
      { letterSpacing: clamp(roundTo(next, 2), LIMITS.letterSpacing.min, LIMITS.letterSpacing.max) },
      { debounce: true },
    );
  };

  const changeParagraphSpacing = (next: number) => {
    onChange(
      {
        paragraphSpacing: clamp(
          roundTo(next, 2),
          LIMITS.paragraphSpacing.min,
          LIMITS.paragraphSpacing.max,
        ),
      },
      { debounce: true },
    );
  };

  const changeContentWidth = (next: number) => {
    onChange(
      { contentWidth: clamp(Math.round(next), LIMITS.contentWidth.min, LIMITS.contentWidth.max) },
      { debounce: true },
    );
  };

  return (
    <div
      className="reader-overlay reader-overlay--drawer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        ref={panelRef}
        className="reader-sheet reader-sheet--right reader-appearance"
        role="dialog"
        aria-modal="true"
        aria-label="排版与主题"
        tabIndex={-1}
        data-appearance-drawer
      >
        <div className="reader-sheet-grabber" aria-hidden="true" />
        <header className="reader-sheet-head">
          <div>
            <h2 className="reader-sheet-title">排版与主题</h2>
            <p className="reader-sheet-subtitle">所有调整即时生效并自动保存</p>
          </div>
          <button
            type="button"
            className="reader-icon-btn"
            onClick={onClose}
            aria-label="关闭排版面板"
            title="关闭 (Esc)"
          >
            <X size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="reader-sheet-body">
          {/* 阅读布局 */}
          <section className="reader-pref-section" aria-label="阅读布局">
            <h3 className="reader-pref-label">阅读布局</h3>
            <div className="reader-layout-grid" role="radiogroup" aria-label="阅读布局">
              {(
                [
                  { id: 'scroll', label: '上下滚动', hint: '连续滚动阅读' },
                  { id: 'page', label: '左右翻页', hint: '自动分页 · 单列/双列' },
                ] as const
              ).map((option) => {
                const active = prefs.layout === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${option.label}（${option.hint}）`}
                    title={`${option.label} · ${option.hint}`}
                    className={clsx('reader-layout-card', active && 'is-active')}
                    data-layout-option={option.id}
                    onClick={() => onChange({ layout: option.id })}
                  >
                    <span className={`reader-layout-preview reader-layout-preview--${option.id}`} aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="reader-layout-copy">
                      <span className="reader-layout-name">{option.label}</span>
                      <span className="reader-layout-hint">{option.hint}</span>
                    </span>
                    {active ? (
                      <span className="reader-theme-check" aria-hidden="true">
                        <Check size={11} strokeWidth={3} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 主题 */}
          <section className="reader-pref-section" aria-label="阅读主题">
            <h3 className="reader-pref-label">阅读主题</h3>
            <div className="reader-theme-grid" role="radiogroup" aria-label="阅读主题">
              {THEME_OPTIONS.map((theme) => {
                const active = prefs.theme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${theme.label}主题（${theme.hint}）`}
                    title={`${theme.label} · ${theme.hint}`}
                    className={clsx('reader-theme-card', `reader-theme-card--${theme.id}`, active && 'is-active')}
                    data-theme-option={theme.id}
                    onClick={() => onChange({ theme: theme.id })}
                  >
                    <span className="reader-theme-preview" aria-hidden="true">
                      <b>Aa</b>
                      <i />
                      <i />
                      <em />
                    </span>
                    <span className="reader-theme-name">{theme.label}</span>
                    {active ? (
                      <span className="reader-theme-check" aria-hidden="true">
                        <Check size={11} strokeWidth={3} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 字体 */}
          <section className="reader-pref-section" aria-label="正文字体">
            <h3 className="reader-pref-label">正文字体</h3>
            <div className="reader-font-grid" role="radiogroup" aria-label="正文字体">
              {FONT_OPTIONS.map((font) => {
                const active = prefs.fontFamily === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${font.name} ${font.desc}字体`}
                    title={`${font.name} · ${font.desc}`}
                    className={clsx('reader-font-card', active && 'is-active')}
                    data-font-option={font.id}
                    onClick={() => onChange({ fontFamily: font.id })}
                  >
                    <span
                      className={clsx('reader-font-preview', `reader-font--${font.id}`)}
                      aria-hidden="true"
                    >
                      <span className="reader-font-preview-zh">{font.glyph}</span>
                      <span className="reader-font-preview-latin">{font.sub}</span>
                    </span>
                    <span className="reader-font-meta">
                      <span className="reader-font-name">{font.name}</span>
                      <span className="reader-font-desc">{font.desc}</span>
                    </span>
                    {active ? (
                      <span className="reader-font-check" aria-hidden="true">
                        <Check size={10} strokeWidth={3} />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 字号 */}
          <section className="reader-pref-section" aria-label="正文字号">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">字号</h3>
              <output className="reader-pref-value" data-pref-value="fontSize">
                {prefs.fontSize} px
              </output>
            </div>
            <div className="reader-stepper">
              <button
                type="button"
                className="reader-step-btn"
                onClick={() => changeFontSize(prefs.fontSize - 1)}
                disabled={prefs.fontSize <= LIMITS.fontSize.min}
                aria-label="减小字号"
                title="减小字号"
                data-step="font-minus"
              >
                <Minus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <input
                type="range"
                className="reader-range"
                min={LIMITS.fontSize.min}
                max={LIMITS.fontSize.max}
                step={1}
                value={prefs.fontSize}
                onChange={(event) =>
                  onChange(
                    {
                      fontSize: clamp(Number(event.target.value), LIMITS.fontSize.min, LIMITS.fontSize.max),
                    },
                    { debounce: true },
                  )
                }
                onPointerUp={onCommit}
                onKeyUp={onCommit}
                onBlur={onCommit}
                aria-label="正文字号"
                data-range="fontSize"
              />
              <button
                type="button"
                className="reader-step-btn"
                onClick={() => changeFontSize(prefs.fontSize + 1)}
                disabled={prefs.fontSize >= LIMITS.fontSize.max}
                aria-label="增大字号"
                title="增大字号"
                data-step="font-plus"
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            <div className="reader-range-extremes" aria-hidden="true">
              <span>小</span>
              <span>大</span>
            </div>
          </section>

          {/* 字重 */}
          <section className="reader-pref-section" aria-label="字重">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">字重</h3>
              <output className="reader-pref-value" data-pref-value="fontWeight">
                {prefs.fontWeight}
              </output>
            </div>
            <div className="reader-weight-grid" role="radiogroup" aria-label="字重">
              {WEIGHT_OPTIONS.map((option) => {
                const active = prefs.fontWeight === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`字重 ${option.value} ${option.label}`}
                    title={`${option.value} · ${option.label}`}
                    className={clsx('reader-weight-btn', active && 'is-active')}
                    data-weight-option={option.value}
                    onClick={() =>
                      onChange({
                        fontWeight: clamp(option.value, LIMITS.fontWeight.min, LIMITS.fontWeight.max),
                      })
                    }
                  >
                    <span className="reader-weight-name" style={{ fontWeight: option.value }}>
                      {option.label}
                    </span>
                    <span className="reader-weight-num">{option.value}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 字间距 */}
          <section className="reader-pref-section" aria-label="字间距">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">字间距</h3>
              <output className="reader-pref-value" data-pref-value="letterSpacing">
                {fmt2(prefs.letterSpacing)} em
              </output>
            </div>
            <div className="reader-stepper reader-stepper--plain">
              <input
                type="range"
                className="reader-range"
                min={LIMITS.letterSpacing.min}
                max={LIMITS.letterSpacing.max}
                step={0.01}
                value={prefs.letterSpacing}
                onChange={(event) => changeLetterSpacing(Number(event.target.value))}
                onPointerUp={onCommit}
                onKeyUp={onCommit}
                onBlur={onCommit}
                aria-label="字间距"
                data-range="letterSpacing"
              />
            </div>
            <div className="reader-range-extremes reader-range-extremes--plain" aria-hidden="true">
              <span>紧凑 {LIMITS.letterSpacing.min}</span>
              <span>舒展 {LIMITS.letterSpacing.max}</span>
            </div>
          </section>

          {/* 行距 */}
          <section className="reader-pref-section" aria-label="行距">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">行距</h3>
              <output className="reader-pref-value" data-pref-value="lineHeight">
                {prefs.lineHeight.toFixed(1)}
              </output>
            </div>
            <div className="reader-stepper">
              <button
                type="button"
                className="reader-step-btn"
                onClick={() =>
                  onChange({
                    lineHeight: clamp(roundTo(prefs.lineHeight - 0.1, 1), LIMITS.lineHeight.min, LIMITS.lineHeight.max),
                  })
                }
                disabled={prefs.lineHeight <= LIMITS.lineHeight.min + 0.001}
                aria-label="减小行距"
                title="减小行距"
                data-step="line-minus"
              >
                <Minus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <input
                type="range"
                className="reader-range"
                min={LIMITS.lineHeight.min}
                max={LIMITS.lineHeight.max}
                step={0.1}
                value={prefs.lineHeight}
                onChange={(event) => changeLineHeight(Number(event.target.value))}
                onPointerUp={onCommit}
                onKeyUp={onCommit}
                onBlur={onCommit}
                aria-label="行距"
                data-range="lineHeight"
              />
              <button
                type="button"
                className="reader-step-btn"
                onClick={() =>
                  onChange({
                    lineHeight: clamp(roundTo(prefs.lineHeight + 0.1, 1), LIMITS.lineHeight.min, LIMITS.lineHeight.max),
                  })
                }
                disabled={prefs.lineHeight >= LIMITS.lineHeight.max - 0.001}
                aria-label="增大行距"
                title="增大行距"
                data-step="line-plus"
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            <div className="reader-range-extremes" aria-hidden="true">
              <span>紧凑 1.4</span>
              <span>舒展 2.4</span>
            </div>
          </section>

          {/* 段间距 */}
          <section className="reader-pref-section" aria-label="段间距">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">段间距</h3>
              <output className="reader-pref-value" data-pref-value="paragraphSpacing">
                {fmt2(prefs.paragraphSpacing)} em
              </output>
            </div>
            <div className="reader-stepper reader-stepper--plain">
              <input
                type="range"
                className="reader-range"
                min={LIMITS.paragraphSpacing.min}
                max={LIMITS.paragraphSpacing.max}
                step={0.05}
                value={prefs.paragraphSpacing}
                onChange={(event) => changeParagraphSpacing(Number(event.target.value))}
                onPointerUp={onCommit}
                onKeyUp={onCommit}
                onBlur={onCommit}
                aria-label="段间距"
                data-range="paragraphSpacing"
              />
            </div>
            <div className="reader-range-extremes reader-range-extremes--plain" aria-hidden="true">
              <span>紧凑 {LIMITS.paragraphSpacing.min}</span>
              <span>宽松 {LIMITS.paragraphSpacing.max}</span>
            </div>
          </section>

          {/* 对齐方式 */}
          <section className="reader-pref-section" aria-label="对齐方式">
            <h3 className="reader-pref-label">对齐方式</h3>
            <div className="reader-segment" role="radiogroup" aria-label="对齐方式">
              {ALIGN_OPTIONS.map(({ id, label, Icon }) => {
                const active = prefs.textAlign === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={clsx('reader-segment-btn', active && 'is-active')}
                    data-align-option={id}
                    onClick={() => onChange({ textAlign: id })}
                    aria-label={label}
                    title={label}
                  >
                    <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 首行缩进 */}
          <section className="reader-pref-section" aria-label="首行缩进">
            <div className="reader-toggle-row">
              <div className="reader-toggle-copy">
                <span className="reader-toggle-label">首行缩进</span>
                <p className="reader-toggle-desc">段首空两格（2 字符）；开启时自动隐藏首字下沉。</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.firstLineIndent}
                aria-label="首行缩进"
                className={clsx('reader-switch', prefs.firstLineIndent && 'is-on')}
                data-indent-toggle
                onClick={() => onChange({ firstLineIndent: !prefs.firstLineIndent })}
              >
                <span className="reader-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* 版心宽度 */}
          <section className="reader-pref-section" aria-label="版心宽度">
            <div className="reader-pref-row">
              <h3 className="reader-pref-label">版心宽度</h3>
              <output className="reader-pref-value" data-pref-value="contentWidth">
                {prefs.contentWidth} px
              </output>
            </div>
            <div className="reader-stepper">
              <button
                type="button"
                className="reader-step-btn"
                onClick={() =>
                  onChange(
                    { contentWidth: clamp(prefs.contentWidth - 20, LIMITS.contentWidth.min, LIMITS.contentWidth.max) },
                    { debounce: true },
                  )
                }
                disabled={prefs.contentWidth <= LIMITS.contentWidth.min}
                aria-label="收窄版心"
                title="收窄版心"
                data-step="width-minus"
              >
                <Minus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <input
                type="range"
                className="reader-range"
                min={LIMITS.contentWidth.min}
                max={LIMITS.contentWidth.max}
                step={20}
                value={prefs.contentWidth}
                onChange={(event) => changeContentWidth(Number(event.target.value))}
                onPointerUp={onCommit}
                onKeyUp={onCommit}
                onBlur={onCommit}
                aria-label="版心宽度"
                data-range="contentWidth"
              />
              <button
                type="button"
                className="reader-step-btn"
                onClick={() =>
                  onChange(
                    { contentWidth: clamp(prefs.contentWidth + 20, LIMITS.contentWidth.min, LIMITS.contentWidth.max) },
                    { debounce: true },
                  )
                }
                disabled={prefs.contentWidth >= LIMITS.contentWidth.max}
                aria-label="加宽版心"
                title="加宽版心"
                data-step="width-plus"
              >
                <Plus size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            <div className="reader-range-extremes" aria-hidden="true">
              <span>560</span>
              <span>900</span>
            </div>
          </section>

          {/* 显示 AI 译文 */}
          <section className="reader-pref-section" aria-label="双语译文">
            <div className="reader-toggle-row">
              <div className="reader-toggle-copy">
                <span className="reader-toggle-label">
                  <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
                  显示 AI 译文
                </span>
                <p className="reader-toggle-desc">在原文下方显示 AI 译文；隐藏不会清除已缓存的译文。</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.showTranslations}
                aria-label="显示 AI 译文"
                className={clsx('reader-switch', prefs.showTranslations && 'is-on')}
                data-pref-toggle="showTranslations"
                onClick={() => onChange({ showTranslations: !prefs.showTranslations })}
              >
                <span className="reader-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
