/**
 * Readest · 全局数据类型契约
 * 所有时间均为毫秒时间戳；lib 层不依赖 React。
 */

// ---------------------------------------------------------------------------
// 书籍与内容
// ---------------------------------------------------------------------------

export type BookFormat = 'epub' | 'txt' | 'md' | 'sample' | 'html' | 'fb2' | 'cbz' | 'pdf' | 'docx' | 'rtf' | 'mobi';
export type BookLanguage = 'zh' | 'en' | 'mixed';
export type BlockType =
  | 'paragraph'
  | 'heading'
  | 'quote'
  | 'list-item'
  | 'image'
  | 'divider'
  | 'code';
export type ReaderTheme = 'paper' | 'sepia' | 'dark';
export type ReaderFont = 'serif' | 'sans' | 'kai' | 'system' | 'lora' | 'inter' | 'instrument' | 'mono';
export type ReaderTextAlign = 'left' | 'justify';
export type ReaderLayout = 'scroll' | 'page';
export type EnglishLevel = 'a1' | 'a2' | 'b1' | 'b2' | 'c1' | 'c2';
export type AnnotationType = 'highlight' | 'note' | 'bookmark';
export type SelectionHighlightColor = 'yellow' | 'green' | 'blue' | 'pink';

export interface Block {
  /** 章内唯一，从 0 递增 */
  id: number;
  type: BlockType;
  /** heading 1-6 */
  level?: number;
  /** 已净化、可直接渲染的 HTML；图片已内联 */
  html: string;
  /** 纯文本，用于计数与翻译 */
  text: string;
  /** 按 countWords 计算 */
  words: number;
  /** 章内累计起始（含） */
  wordStart: number;
  /** 章内累计结束（不含） */
  wordEnd: number;
}

export interface Chapter {
  id: string;
  title: string;
  blocks: Block[];
  wordCount: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  description: string;
  language: BookLanguage;
  format: BookFormat;
  /** 内嵌封面 data URL */
  coverUrl?: string;
  /** 0-7，生成封面样式 */
  coverStyle: number;
  chapters: Chapter[];
  totalWords: number;
  /** PDF 页数（仅 format === 'pdf'） */
  pageCount?: number;
  addedAt: number;
  lastOpenedAt?: number;
  sourceFileName?: string;
  builtin?: boolean;
}

/**
 * 解析器（EPUB / TXT / Markdown / HTML / FB2 / CBZ / PDF）的产物：尚未分配 id / addedAt / coverStyle。
 * parseBookFile 会补齐这些字段得到完整的 Book。
 */
export interface ParsedBook {
  title: string;
  author: string;
  description: string;
  language: BookLanguage;
  format: BookFormat;
  coverUrl?: string;
  coverStyle?: number;
  chapters: Chapter[];
  totalWords: number;
  pageCount?: number;
  sourceFileName?: string;
}

/** IndexedDB `pdfFiles` 记录：原始 PDF 字节，供离线打开（不整册渲染入库） */
export interface PdfFileRecord {
  bookId: string;
  data: Uint8Array;
  size: number;
  addedAt: number;
}

/** IndexedDB `bookFiles` 记录：非 PDF 书籍的原始导入字节，用于完整本地备份与还原 */
export interface BookFileRecord {
  bookId: string;
  data: Uint8Array;
  size: number;
  sha256: string;
  fileName: string;
  mediaType: string;
  addedAt: number;
}

// ---------------------------------------------------------------------------
// 阅读进度与会话
// ---------------------------------------------------------------------------

export interface ReadingProgress {
  bookId: string;
  chapterIndex: number;
  /** 恢复位置：该段位于视口上方 */
  anchorBlockId: number;
  /** 章内滚动比例 0..1，兜底 */
  scrollRatio: number;
  /** 每章已读完字数（累计、非负） */
  chapterWords: Record<number, number>;
  totalWordsRead: number;
  /** 0..100，totalWordsRead / totalWords */
  percent: number;
  lastReadAt: number;
  finishedAt?: number;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  bookTitle: string;
  startedAt: number;
  endedAt: number;
  /** 仅活跃阅读时间（毫秒） */
  activeMs: number;
  /** 本次新读完字数（回看/重读不重复计） */
  wordsRead: number;
  language: BookLanguage;
  /** 该次阅读使用的译文语言（若开启翻译） */
  targetLanguage?: string;
}

// ---------------------------------------------------------------------------
// 设置与 AI
// ---------------------------------------------------------------------------

export interface AIConfig {
  /** 预设 id 或 'custom' */
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 如 '简体中文' */
  targetLanguage: string;
  /** 额外风格要求，可空 */
  customPrompt: string;
  /** 0..1，默认 0.2 */
  temperature: number;
  stream: boolean;
  enabled: boolean;
}

export interface ReaderPreferences {
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  /** px，默认 19，范围 15..30 */
  fontSize: number;
  /** 默认 1.9，范围 1.4..2.4 */
  lineHeight: number;
  /** px，默认 720，范围 560..900 */
  contentWidth: number;
  /** 文本阅读布局：上下滚动（默认）或左右翻页 */
  layout: ReaderLayout;
  showTranslations: boolean;
  /** 默认 400，范围 300..700（步进 100） */
  fontWeight: number;
  /** em，默认 0，范围 0..0.2（步进 0.01） */
  letterSpacing: number;
  /** em，默认 1.25，范围 0.4..2.4（步进 0.05） */
  paragraphSpacing: number;
  firstLineIndent: boolean;
  textAlign: ReaderTextAlign;
}

export interface AppSettings {
  ai: AIConfig;
  reader: ReaderPreferences;
  /** 默认 30 */
  dailyGoalMinutes: number;
  /** 默认 90，范围 30..600 */
  idleTimeoutSeconds: number;
  /** 英语水平（CEFR），默认 'b1' */
  englishLevel: EnglishLevel;
  /** 单词透镜开关，默认 true */
  wordLensEnabled: boolean;
  seeded: boolean;
}

export interface TranslationEntry {
  /** `${bookId}:${chapterIndex}:${targetLanguage}:${blockId}` */
  key: string;
  bookId: string;
  chapterIndex: number;
  targetLanguage: string;
  blockId: number;
  text: string;
  model: string;
  createdAt: number;
}

export interface Annotation {
  id: string;
  bookId: string;
  chapterIndex: number;
  /** bookmark 时为锚点段 */
  blockId: number;
  type: AnnotationType;
  /** 划线/笔记对应的原文摘录 */
  text: string;
  note?: string;
  createdAt: number;
}

/** 选区标注在单个块内的锚点：块内源文本偏移（含 start，不含 end；按 DOM 文本节点顺序，忽略 ruby rt 等注释文本） */
export interface SelectionTextRange {
  blockId: number;
  start: number;
  end: number;
}

/**
 * 任意文本选区标注（与旧版整段 Annotation 分开存储）。
 * 锚点由 blockId + 块内文本偏移 + quote/context 组成；跨块选区按块顺序保存多个 range。
 */
export interface SelectionAnnotation {
  id: string;
  bookId: string;
  chapterIndex: number;
  ranges: SelectionTextRange[];
  /** 选中原文（跨块以换行连接，已去除首尾空白） */
  quote: string;
  /** 选区前上下文（首个块内，最多 48 字符） */
  contextBefore: string;
  /** 选区后上下文（末个块内，最多 48 字符） */
  contextAfter: string;
  color: SelectionHighlightColor;
  /** 笔记正文（可选）；存在时视为带笔记的高亮 */
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export type VocabularyStatus = 'new' | 'learning' | 'mastered';

/** 持久生词本条目（DB v5 vocabulary store）；无释义也可收藏，不默认联网 */
export interface VocabularyEntry {
  id: string;
  word: string;
  normalizedWord: string;
  language: string;
  definition?: string;
  /** 原句 / 上下文（选区原文与前后文） */
  context?: string;
  contextBefore?: string;
  contextAfter?: string;
  source: 'selection' | 'manual' | 'import';
  bookId?: string;
  chapterIndex?: number;
  blockId?: number;
  bookTitle?: string;
  chapterTitle?: string;
  status: VocabularyStatus;
  createdAt: number;
  updatedAt: number;
  /** 可选缓存：最近一次显式单次 AI 释义结果（不覆盖手写 definition，除非用户主动采用） */
  aiDefinition?: string;
  aiDefinitionModel?: string;
  aiDefinitionAt?: number;
}

/** 本地导入词典包（read-ing-dictionary-v1）词条 */
export interface DictionaryEntry {
  word: string;
  definitions: string[];
  ipa?: string;
  examples?: string[];
}

/** 本地导入词典包；必须带可核验许可、来源与归属信息，仅保存在本机 */
export interface DictionaryPackage {
  schema: 'read-ing-dictionary-v1';
  id: string;
  name: string;
  language: string;
  license: string;
  sourceUrl: string;
  attribution: string;
  version: string;
  importedAt?: number;
  entries: DictionaryEntry[];
}

/** AI 服务商预设 */
export interface AIProvider {
  id: string;
  name: string;
  baseUrl: string;
  models: string[];
  /** 是否本地服务（无需 API Key） */
  local?: boolean;
  /** 展示给用户的提示 */
  hint?: string;
}

/** OpenAI 兼容 Chat Completions 的消息体 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** 构造翻译提示词的入参（纯函数 buildTranslationMessages） */
export interface TranslationPromptInput {
  text: string;
  bookTitle?: string;
  chapterTitle?: string;
  targetLanguage: string;
  customPrompt?: string;
  contextBefore?: string;
  contextAfter?: string;
}

/** translateText 的可选参数 */
export interface TranslateOptions {
  bookTitle?: string;
  chapterTitle?: string;
  targetLanguage?: string;
  customPrompt?: string;
  contextBefore?: string;
  contextAfter?: string;
  signal?: AbortSignal;
  /** 流式输出时回调：参数为截至目前的完整译文 */
  onDelta?: (fullText: string) => void;
}

/** testAIConnection 的返回（永不抛异常） */
export interface AIConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  model?: string;
}

// ---------------------------------------------------------------------------
// 阅读统计
// ---------------------------------------------------------------------------

export interface PeriodStats {
  activeMs: number;
  wordsRead: number;
  sessions: number;
  books: number;
  /** 新读完字词数 ÷ 活跃分钟数；活跃不足 1 秒或字数为 0 时为 0 */
  avgSpeed: number;
  /** 约当页数 = 四舍五入(字词数 ÷ 300) */
  pagesApprox: number;
  /** 该区间内有阅读的自然日数量 */
  daysRead?: number;
}

export interface DailyStat {
  /** 本地日期 YYYY-MM-DD */
  date: string;
  /** 图表轴标签，如 12/28 */
  label: string;
  activeMs: number;
  wordsRead: number;
  sessions: number;
  avgSpeed: number;
}

export interface StreakInfo {
  /** 当前连续天数（今天未读但昨天有阅读时从昨天往前数） */
  current: number;
  /** 历史最长连续天数 */
  longest: number;
}

export interface BookStats {
  bookId: string;
  bookTitle: string;
  activeMs: number;
  wordsRead: number;
  sessions: number;
  avgSpeed: number;
  /** 最近一次阅读结束时间（endedAt，兜底 startedAt） */
  lastReadAt: number;
}

export interface HourBucket {
  /** 0..23 */
  hour: number;
  /** 如 00:00 .. 23:00 */
  label: string;
  activeMs: number;
  wordsRead: number;
}

export interface ReadingStats {
  today: PeriodStats;
  /** 最近 7 天（含今天） */
  week: PeriodStats;
  allTime: PeriodStats;
  streak: StreakInfo;
  /** 最近 rangeDays（默认 14，含今天）连续日期，无阅读补零 */
  daily: DailyStat[];
  /** 24 个小时桶（按 startedAt 所属本地小时累计，全量会话） */
  hourly: HourBucket[];
  /** 按书聚合，按累计活跃时长倒序 */
  byBook: BookStats[];
  /** 最近会话，按 startedAt 倒序，最多 50 条 */
  recentSessions: ReadingSession[];
  /** 历史最佳单日速度（字/分钟） */
  bestDailySpeed: number;
  /** 平均单次会话活跃时长（毫秒） */
  avgSessionMs: number;
}

export interface StatsOptions {
  now?: number;
  /** daily 覆盖的天数，默认 14（含今天） */
  rangeDays?: number;
}

// ---------------------------------------------------------------------------
// 数据导出（脱敏：不包含 apiKey）
// 对外显示品牌为 Read I.N.G；技术标识（readest-db 等）保持不变。
// ---------------------------------------------------------------------------

export interface ExportBookMeta {
  id: string;
  title: string;
  author: string;
  description: string;
  language: BookLanguage;
  format: BookFormat;
  coverStyle: number;
  totalWords: number;
  chapterCount: number;
  pageCount?: number;
  addedAt: number;
  lastOpenedAt?: number;
  sourceFileName?: string;
  builtin?: boolean;
}

export interface ExportData {
  /** 对外品牌展示名：Read I.N.G */
  app: 'Read I.N.G';
  version: 1;
  exportedAt: string;
  settings: Omit<AppSettings, 'ai'> & { ai: Omit<AIConfig, 'apiKey'> };
  books: ExportBookMeta[];
  progress: ReadingProgress[];
  sessions: ReadingSession[];
  annotations: Annotation[];
  /** 选区标注（旧备份可能缺省该字段） */
  selectionAnnotations?: SelectionAnnotation[];
  /** 生词本（可备份可缺省字段） */
  vocabulary?: VocabularyEntry[];
  stats: ReadingStats;
}
