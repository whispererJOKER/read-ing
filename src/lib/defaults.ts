import type { AIConfig, AppSettings, ReaderPreferences } from '../types';

/** 默认 AI 翻译配置（预填 DeepSeek 预设，但未填写 Key，因此 isAIConfigured 为 false） */
export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  targetLanguage: '简体中文',
  customPrompt: '',
  temperature: 0.2,
  stream: true,
  enabled: true,
};

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  theme: 'paper',
  fontFamily: 'serif',
  fontSize: 19,
  lineHeight: 1.9,
  contentWidth: 720,
  showTranslations: true,
};

export const DEFAULT_SETTINGS: AppSettings = {
  ai: { ...DEFAULT_AI_CONFIG },
  reader: { ...DEFAULT_READER_PREFERENCES },
  dailyGoalMinutes: 30,
  idleTimeoutSeconds: 90,
  seeded: false,
};

export const READER_THEMES = ['paper', 'sepia', 'dark'] as const;
export const READER_FONTS = ['serif', 'sans'] as const;

export const READER_LIMITS = {
  fontSize: { min: 15, max: 30, default: 19 },
  lineHeight: { min: 1.4, max: 2.4, default: 1.9 },
  contentWidth: { min: 560, max: 900, default: 720 },
  idleTimeoutSeconds: { min: 30, max: 600, default: 90 },
  dailyGoalMinutes: { min: 5, max: 240, default: 30 },
  temperature: { min: 0, max: 1, default: 0.2 },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 深拷贝默认设置 */
export function createDefaultSettings(): AppSettings {
  return {
    ai: { ...DEFAULT_AI_CONFIG },
    reader: { ...DEFAULT_READER_PREFERENCES },
    dailyGoalMinutes: DEFAULT_SETTINGS.dailyGoalMinutes,
    idleTimeoutSeconds: DEFAULT_SETTINGS.idleTimeoutSeconds,
    seeded: false,
  };
}

/** 规范化 AIConfig：与默认值合并、类型容错、数值钳制 */
export function normalizeAIConfig(raw: unknown, base: AIConfig = DEFAULT_AI_CONFIG): AIConfig {
  const src = isRecord(raw) ? raw : {};
  return {
    provider: str(src.provider, base.provider),
    baseUrl: str(src.baseUrl, base.baseUrl).trim(),
    apiKey: str(src.apiKey, base.apiKey),
    model: str(src.model, base.model).trim(),
    targetLanguage: str(src.targetLanguage, base.targetLanguage) || base.targetLanguage,
    customPrompt: str(src.customPrompt, base.customPrompt),
    temperature: num(src.temperature, base.temperature, READER_LIMITS.temperature.min, READER_LIMITS.temperature.max),
    stream: bool(src.stream, base.stream),
    enabled: bool(src.enabled, base.enabled),
  };
}

/** 规范化 ReaderPreferences：与默认值合并、类型容错、数值钳制 */
export function normalizeReaderPreferences(
  raw: unknown,
  base: ReaderPreferences = DEFAULT_READER_PREFERENCES,
): ReaderPreferences {
  const src = isRecord(raw) ? raw : {};
  const theme = src.theme === 'paper' || src.theme === 'sepia' || src.theme === 'dark' ? src.theme : base.theme;
  const fontFamily = src.fontFamily === 'serif' || src.fontFamily === 'sans' ? src.fontFamily : base.fontFamily;
  return {
    theme,
    fontFamily,
    fontSize: num(src.fontSize, base.fontSize, READER_LIMITS.fontSize.min, READER_LIMITS.fontSize.max),
    lineHeight: num(src.lineHeight, base.lineHeight, READER_LIMITS.lineHeight.min, READER_LIMITS.lineHeight.max),
    contentWidth: num(src.contentWidth, base.contentWidth, READER_LIMITS.contentWidth.min, READER_LIMITS.contentWidth.max),
    showTranslations: bool(src.showTranslations, base.showTranslations),
  };
}

/**
 * 深合并设置：缺失字段用默认值补齐，非法类型回退默认值，数值钳制到契约范围。
 * 用于读取 IndexedDB 中旧版本 / 残缺设置，也用于 updateSettings 持久化前规范化。
 */
export function mergeSettings(raw: unknown, base: AppSettings = DEFAULT_SETTINGS): AppSettings {
  const src = isRecord(raw) ? raw : {};
  const aiBase = base.ai ?? DEFAULT_AI_CONFIG;
  const readerBase = base.reader ?? DEFAULT_READER_PREFERENCES;
  return {
    ai: normalizeAIConfig(src.ai, aiBase),
    reader: normalizeReaderPreferences(src.reader, readerBase),
    dailyGoalMinutes: Math.round(
      num(
        src.dailyGoalMinutes,
        base.dailyGoalMinutes,
        READER_LIMITS.dailyGoalMinutes.min,
        READER_LIMITS.dailyGoalMinutes.max,
      ),
    ),
    idleTimeoutSeconds: Math.round(
      num(
        src.idleTimeoutSeconds,
        base.idleTimeoutSeconds,
        READER_LIMITS.idleTimeoutSeconds.min,
        READER_LIMITS.idleTimeoutSeconds.max,
      ),
    ),
    seeded: bool(src.seeded, base.seeded),
  };
}
