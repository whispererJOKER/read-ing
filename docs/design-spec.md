# Readest · 产品与体验设计基线

> 版本：v1.0.1 · 2026-12-29（基线 v1.0 · 2026-12-28）
> 定位：本地优先的 AI 双语精读与阅读科学工作台。读得深，也读得明白。
>
> **v1.0.1 变更**：阅读界面移除底部阅读仪表 / 计时条 / 暂停按钮与 `p` 快捷键（后台计时、字数进度、空闲自动暂停与统计保持不变）；服务商新增 Command Code（并自动附带 `CommandCode-Session-Id` 请求头）；AI 表单未保存输入不再被其他偏好保存覆盖；修复桌面悬停书卡时点击封面无法进入阅读页的问题。排版扩展：8 种字体（思源宋体/思源黑体/霞鹜文楷/系统默认/Lora/Inter/Instrument Serif/JetBrains Mono）、字重 300–700、字间距 0–0.20em、段间距 0.4–2.4em、首行缩进、左对齐/两端对齐，默认两端对齐；英文书启用 `lang="en"` + 自动断词的两端对齐。英文阅读新增**单词透镜**：按设置中的英语水平（初级/中级/高级）在英文单词上方显示中文释义（ruby 注音样式），点击弹出离线悬浮词典（216 词，含音标、级别、词性释义与例句），可在「设置 → 英语阅读」切换水平或关闭。以下 5.2 等章节中关于底部阅读仪表与 `p` 键的描述为 v1.0 基线，以本变更为准。

## 1. 产品目标

Readest 把三件事放进同一个阅读现场：

1. **沉浸阅读**：书库、EPUB / TXT / Markdown 导入、目录、书签、划线、笔记、主题与排版。
2. **可配置 AI 翻译**：用户自带 OpenAI 兼容 API；段落级 / 整章翻译；译文内联在原文下方，双语对照；缓存复用。
3. **阅读科学**：基于真实活跃时长与新读完字词数，统计阅读速度（字/分钟）、时长、趋势、连续天数、时段、每本书明细；空闲自动暂停，绝不在无阅读活动时编造数据。

非目标（v1 不做）：账号与云同步、DRM 破解、PDF 重排、多人协作、强制在线服务。

**交付形态（用户补充）：最终产品是 app。** v1 交付为可安装的 Android App（Capacitor 打包 APK，应用名 Readest，包名 `com.readest.reader`），同时保留可安装 PWA / 静态 Web 版。路由使用 `HashRouter`，以兼容 WebView 与静态托管。数据仍全部保存在设备本地（WebView IndexedDB），无需后端。

## 2. 信息架构

| 路由 | 页面 | 核心内容 |
| --- | --- | --- |
| `/` | 书库 | 继续阅读 Hero、今日阅读脉搏、书架网格、搜索/筛选、导入（按钮 + 拖放）、恢复示例书 |
| `/read/:bookId` | 阅读器（全屏） | 顶栏工具、目录/书签抽屉、排版抽屉、正文、段落操作（翻译/划线/笔记）、内联译文、底部阅读仪表 |
| `/stats` | 阅读报告 | 今日目标、核心指标、速度趋势、每日时长、时段分布、热力图、书籍明细、最近记录、导出/重置 |
| `/settings` | 设置 | AI 翻译配置（可复用面板）、阅读与统计偏好、数据与隐私 |
| `/read/:bookId?ai=1` 或阅读器内弹层 | AI 快速配置 | 未配置时点击翻译，在阅读器内直接完成配置并测试 |

桌面左侧固定侧边栏（248px）：品牌、书库 / 阅读报告 / 设置、底部一句品牌短句或当前在读。移动端底部 Tab 栏（书库 / 报告 / 设置）。阅读器不使用外层导航。

## 3. 视觉语言：温暖纸张 + 编辑感

关键词：象牙纸、墨黑、赤陶强调色、鼠尾草绿点缀、衬线大标题、克制细线、书籍封面般的色块、轻微纸纹与柔和投影。不要玻璃拟态、不要霓虹紫、不要通用 SaaS 蓝白后台感。

### 3.1 色板（全局浅色）

```css
--bg: #F3EEE4;
--bg-deep: #E9E2D4;
--surface: #FBF8F2;
--surface-raised: #FFFDF9;
--surface-tint: #F0E8DA;
--ink: #221F1A;
--ink-soft: #4C463D;
--muted: #7D7466;
--line: rgba(34, 31, 26, 0.10);
--line-strong: rgba(34, 31, 26, 0.18);
--accent: #C35A3A;
--accent-strong: #A3452A;
--accent-soft: #F4DDD3;
--accent-wash: #FAEDE6;
--sage: #5E7464;
--sage-soft: #E3EAE1;
--gold: #D7A84A;
--navy: #24364B;
--danger: #B3403A;
--danger-soft: #F6E0DC;
--success: #3E7A5B;
--success-soft: #E3EFE6;
--shadow-sm: 0 1px 2px rgba(34, 31, 26, 0.05), 0 2px 8px rgba(34, 31, 26, 0.04);
--shadow-md: 0 10px 30px rgba(34, 31, 26, 0.08), 0 2px 6px rgba(34, 31, 26, 0.04);
--shadow-lg: 0 28px 60px rgba(34, 31, 26, 0.16);
--radius-sm: 10px;
--radius-md: 16px;
--radius-lg: 24px;
--radius-xl: 32px;
--font-ui: "Manrope Variable", "Noto Sans SC Variable", "PingFang SC", "Microsoft YaHei", sans-serif;
--font-display: "Noto Serif SC Variable", "Songti SC", Georgia, serif;
--font-serif: "Noto Serif SC Variable", "Songti SC", Georgia, serif;
--font-num: "Instrument Serif", "Noto Serif SC Variable", Georgia, serif;
```

阅读器主题（挂在阅读器根节点，用 `data-reader-theme`）：

| 主题 | 背景 | 文字 | 次级文字 | 表面 | 强调 |
| --- | --- | --- | --- | --- | --- |
| `paper` 纸张 | `#FAF6EE` | `#2B2620` | `#83796B` | `#FFFDF8` | `#B9552F` |
| `sepia` 护眼 | `#F2E4C9` | `#3B2F21` | `#8A765D` | `#F8EDD8` | `#9D4E2C` |
| `dark` 夜间 | `#15171A` | `#E7E1D6` | `#989184` | `#1D2024` | `#E08A63` |

字体通过 npm 本地打包：`@fontsource-variable/manrope`、`@fontsource-variable/noto-sans-sc`、`@fontsource-variable/noto-serif-sc`、`@fontsource/instrument-serif`，在 `main.tsx` 或 `styles/index.css` 引入，不依赖运行时外网字体。

### 3.2 版式与组件气质

- 页面标题用衬线体（32–44px），正文 UI 用 Manrope / Noto Sans SC；数字指标优先使用 `Instrument Serif` 展示，带大号衬线数字的编辑感。
- 卡片圆角 16–24px，1px 细边框 + 柔影；按钮胶囊或 12–14px 圆角；强调按钮赤陶底白字；次按钮纸白底细边。
- 图标统一使用 `lucide-react`，线宽 1.75–2，尺寸 16–20。
- 动效克制：150–250ms ease；hover 抬升 2–4px；页面进入轻微上浮淡入；尊重 `prefers-reduced-motion`。
- 焦点可见（`:focus-visible` 2px accent outline + offset），所有可点区域有中文 `aria-label`/title。

### 3.3 书籍封面

`BookCover` 统一渲染 2:3 比例封面：

- 若 `book.coverUrl` 存在，显示图片并叠加轻微书脊高光与内阴影。
- 否则按 `coverStyle`（0–7）生成编辑感文字封面：渐变或实色底 + 装饰几何纹样（圆弧、星点、平行线等）+ 衬线书名 + 作者 + 顶部小字 “READEST EDITION”。不能看起来像随机色块；书名排版必须清晰、可读、有层级。
- 尺寸：`xs` 48px 宽、`sm` 96px、`md` 150px、`lg` 210px、`xl` 280px（或通过 className 控制）。

## 4. 数据模型与核心契约

所有类型集中在 `src/types.ts`，lib 不依赖 React。时间统一毫秒时间戳。

```ts
export type BookFormat = 'epub' | 'txt' | 'md' | 'sample';
export type BookLanguage = 'zh' | 'en' | 'mixed';
export type BlockType = 'paragraph' | 'heading' | 'quote' | 'list-item' | 'image' | 'divider' | 'code';
export type ReaderTheme = 'paper' | 'sepia' | 'dark';
export type ReaderFont = 'serif' | 'sans';
export type AnnotationType = 'highlight' | 'note' | 'bookmark';

export interface Block {
  id: number;            // 章内唯一，从 0 递增
  type: BlockType;
  level?: number;        // heading 1-6
  html: string;          // 已净化、可直接渲染的 HTML；图片已内联
  text: string;          // 纯文本，用于计数与翻译
  words: number;         // 按 countWords 计算
  wordStart: number;     // 章内累计起始
  wordEnd: number;       // 章内累计结束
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
  coverUrl?: string;     // 内嵌封面 data URL
  coverStyle: number;    // 0-7，生成封面样式
  chapters: Chapter[];
  totalWords: number;
  addedAt: number;
  lastOpenedAt?: number;
  sourceFileName?: string;
  builtin?: boolean;
}

export interface ReadingProgress {
  bookId: string;
  chapterIndex: number;
  anchorBlockId: number;   // 恢复位置：该段位于视口上方
  scrollRatio: number;     // 章内滚动比例 0..1，兜底
  chapterWords: Record<number, number>; // 每章已读完字数（累计、非负）
  totalWordsRead: number;
  percent: number;         // 0..100，totalWordsRead / totalWords
  lastReadAt: number;
  finishedAt?: number;
}

export interface ReadingSession {
  id: string;
  bookId: string;
  bookTitle: string;
  startedAt: number;
  endedAt: number;
  activeMs: number;       // 仅活跃阅读时间
  wordsRead: number;      // 本次新读完字数（回看/重读不重复计）
  language: BookLanguage;
  targetLanguage?: string; // 该次阅读使用的译文语言（若开启翻译）
}

export interface AIConfig {
  provider: string;       // 预设 id 或 'custom'
  baseUrl: string;
  apiKey: string;
  model: string;
  targetLanguage: string; // 如 '简体中文'
  customPrompt: string;   // 额外风格要求，可空
  temperature: number;    // 0..1，默认 0.2
  stream: boolean;
  enabled: boolean;
}

export interface ReaderPreferences {
  theme: ReaderTheme;
  fontFamily: ReaderFont;
  fontSize: number;       // px，默认 19，范围 15..30
  lineHeight: number;     // 默认 1.9，范围 1.4..2.4
  contentWidth: number;   // px，默认 720，范围 560..900
  showTranslations: boolean;
}

export interface AppSettings {
  ai: AIConfig;
  reader: ReaderPreferences;
  dailyGoalMinutes: number;   // 默认 30
  idleTimeoutSeconds: number; // 默认 90，范围 30..600
  seeded: boolean;
}

export interface TranslationEntry {
  key: string;               // `${bookId}:${chapterIndex}:${targetLanguage}:${blockId}`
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
  blockId: number;           // bookmark 时为锚点段
  type: AnnotationType;
  text: string;              // 划线/笔记对应的原文摘录
  note?: string;
  createdAt: number;
}
```

`src/types.ts` 还需导出 `ReadingStats`、`PeriodStats`、`DailyStat`、`StreakInfo`、`BookStats`、`HourBucket` 等统计类型，字段见 `src/lib/stats.ts` 实现；UI 以实际导出为准。

### 4.1 字数口径 `src/lib/words.ts`

- `countWords(text)`：CJK 字符（`\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff` 及扩展基本区常用字）逐字计 1；连续的拉丁字母/数字词（`[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*`）计 1；忽略标点、空白、纯符号。中英混排相加。
- 对外文案统一称“字词”或按书籍语言显示“字 / 词”；速度单位中文书显示“字/分钟”，英文书显示“词/分钟”。
- 其他工具：`detectLanguage(text): BookLanguage`（CJK 占比 > 0.15 为 zh，拉丁词为主为 en，否则 mixed）、`stripHtml(html)`、`formatDuration(ms)`（`<1 分钟`、`12 分钟`、`1 小时 08 分`）、`formatCompactNumber`。

### 4.2 解析 `src/lib/parsers/`

- `parseBookFile(file: File): Promise<Book>`（`src/lib/parsers/index.ts` 导出）：按扩展名/MIME 分派；id 用 `crypto.randomUUID()`，`addedAt = Date.now()`，`coverStyle` 由标题 hash 取 0–7。
- EPUB：`jszip` 解包；优先 `META-INF/container.xml` 定位 OPF；读取 metadata（title / creator / description / language / cover）；spine 顺序遍历 XHTML，递归抽取块级元素（p、h1–h6、li、blockquote、pre、hr、img），`DOMPurify` 净化；移除脚本/样式/事件属性；`img` 与封面转 data URL 内联；目录优先 EPUB3 nav，其次 NCX；章节标题取目录或首个标题；空章节跳过；无有效章节时抛出中文错误。不复制任何第三方代码。
- TXT：识别中文章节标题（`第X章/节/回/卷/部/篇`）或 `Chapter N` / `# 标题`，按标题分章，无标题则单章“正文”；空行分段；转义 HTML。
- Markdown：`marked` 转 HTML → 净化 → 复用 HTML 块抽取；`#` 标题作为章内 heading 或章标题。
- 错误信息必须可读（如“未能解析该 EPUB：未找到正文内容”），UI 用 toast 展示。

### 4.3 示例书（原创内容，不涉及版权）

放在 `src/lib/samples/`，至少三本，首次启动自动入库（`seeded` 标记，删除后不重复自动写入，书库空状态可“恢复示例书”）：

1. `sample-slow-reading`《慢读的艺术》林知远（中文随笔，6 章，合计约 6,000–8,000 字，coverStyle 0）。章目建议：把注意力放回句子 / 阅读的呼吸 / 笔记不是抄写 / 重读的勇气 / 在碎片时代读完一本书 / 慢读者的日常。
2. `sample-lantern-library` "The Lantern Library" by Eleanor Hart（英文小说，5 章，合计约 2,500–3,500 词，coverStyle 2）。适合英文书阅读速度与英译中演示。
3. `sample-paper-stars`《纸上星空》顾遥（中文诗集/手记，4 辑，约 1,200–1,800 字，coverStyle 4）。

正文必须是真的可读、有文学质量的原创文字，段落长度适合阅读统计与段落翻译（每段 2–5 句，不要整章只有一段）。

### 4.4 本地存储 `src/lib/db.ts`

使用 `idb` 打开 `readest-db`（version 1），stores：

- `books`（keyPath `id`）
- `progress`（keyPath `bookId`）
- `sessions`（keyPath `id`）
- `translations`（keyPath `key`，index `byBook` on `[bookId, chapterIndex, targetLanguage]`，复合索引或普通索引均可）
- `annotations`（keyPath `id`，index `byBook` on `bookId`）
- `settings`（keyPath `key`，单条 `key: 'app'`，value 为 AppSettings）

导出 CRUD 函数（全部 async）：`getAllBooks, getBook, putBook, deleteBook, getAllProgress, getProgress, putProgress, getAllSessions, putSession, deleteAllSessions, getSettings, putSettings, getAnnotationsByBook, putAnnotation, deleteAnnotation, getTranslations, putTranslation, deleteTranslations, deleteAllTranslations`。`settings` 读取时与默认设置深合并、容错缺字段。

### 4.5 AI 翻译服务 `src/lib/ai.ts`

- 协议：OpenAI 兼容 `POST {baseUrl}/chat/completions`（若 `baseUrl` 已以 `/chat/completions` 结尾则直接使用；否则去尾部斜杠后追加 `/chat/completions`）。
- 预设 `AI_PROVIDERS`（含 id、名称、baseUrl、推荐模型列表、是否本地/提示）：
  - DeepSeek：`https://api.deepseek.com/v1`，模型 `deepseek-chat`、`deepseek-reasoner`
  - OpenAI：`https://api.openai.com/v1`，`gpt-4o-mini`、`gpt-4o`、`gpt-4.1-mini`
  - 通义千问：`https://dashscope.aliyuncs.com/compatible-mode/v1`，`qwen-plus`、`qwen-turbo`、`qwen-max`
  - Kimi：`https://api.moonshot.cn/v1`，`moonshot-v1-8k`、`kimi-latest`
  - 智谱 GLM：`https://open.bigmodel.cn/api/paas/v4`，`glm-4-flash`、`glm-4-plus`
  - 硅基流动：`https://api.siliconflow.cn/v1`，`Qwen/Qwen2.5-7B-Instruct`、`deepseek-ai/DeepSeek-V3`
  - OpenRouter：`https://openrouter.ai/api/v1`，`openai/gpt-4o-mini`、`deepseek/deepseek-chat`
  - Ollama（本地）：`http://localhost:11434/v1`，`qwen2.5:7b`、`llama3.1:8b`（Key 可留空）
  - 自定义：空 baseUrl / 空模型，供用户填写
- 目标语言 `TARGET_LANGUAGES`：简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español。
- `isAIConfigured(ai)`：`enabled && baseUrl && model && (apiKey 非空 或 baseUrl 指向 localhost/127.0.0.1/0.0.0.0)`；key 仅保存在浏览器 IndexedDB，不上传第三方，UI 显示时默认掩码并支持显示切换。
- `buildTranslationMessages({text, bookTitle, chapterTitle, targetLanguage, customPrompt, contextBefore, contextAfter})`：system 提示要求“你是文学译者，只输出译文，不解释、不加引号、保留段落与语气”；user 附书名/章节/目标语言/可选上下文/原文。纯函数，便于测试。
- `translateText(ai, text, opts)`：支持流式 SSE（`stream: true`，逐行解析 `data:`，`delta.content` 累加并回调 `onDelta(full)`）与非流式；支持 `AbortSignal`；401/404/429/网络/CORS 错误转可读中文；返回 trim 后译文，空译文抛错。
- `testAIConnection(ai)`：发一条极短请求（`max_tokens: 8` 左右），返回 `{ ok, latencyMs, message, model? }`；不抛异常，失败也返回 `ok:false` + 可读信息。
- `scripts/mock-ai-server.mjs`：本地 Node HTTP mock，默认 `127.0.0.1:8788`，路径 `/v1/chat/completions`，支持 OPTIONS/CORS、`stream: true/false`、简单 `ping` 测试回复；翻译请求返回可辨识的模拟译文（对示例书 *The Lantern Library* 第一章开头几句可内置较自然的中文译文，其余用 `【模拟译文】` + 原文），仅供开发/E2E 使用。

### 4.6 阅读统计引擎 `src/lib/stats.ts`（纯函数）

口径：

- **活跃阅读时间** = 阅读器可见且用户有交互、未暂停、距上次交互未超过空闲阈值的时间。仅计时器累计的活跃毫秒计入。
- **新读完字词数** = 当前章阅读前沿（已滚过阅读线的段落）对应的 `block.wordEnd` 增量；翻回重读、跳章不重复计。章节读完时计整章。每章保留历史最大前沿。
- **阅读速度** = 本次（或区间）新读完字词数 ÷ 活跃分钟数；活跃不足 1 秒或字数为 0 时速度记为 0，不参与“最佳速度”。
- **约当页数** = 字词数 ÷ 300（四舍五入），UI 标注“约 X 页（按 300 字/页估算）”。
- 连续天数按本地日期；当天有活跃阅读（activeMs > 0）即算；当前连续天数：今天有阅读则从今天往前数，今天尚无阅读但昨天有则从昨天往前数（不因今天还没读就断签），否则 0。最长连续天数按历史所有有阅读的日期计算。

推荐导出：

```ts
export interface PeriodStats { activeMs: number; wordsRead: number; sessions: number; books: number; avgSpeed: number; pagesApprox: number; daysRead?: number; }
export interface DailyStat { date: string; label: string; activeMs: number; wordsRead: number; sessions: number; avgSpeed: number; }
export interface StreakInfo { current: number; longest: number; }
export interface BookStats { bookId: string; bookTitle: string; activeMs: number; wordsRead: number; sessions: number; avgSpeed: number; lastReadAt: number; }
export interface HourBucket { hour: number; label: string; activeMs: number; wordsRead: number; } // 24 个小时桶
export interface ReadingStats {
  today: PeriodStats; week: PeriodStats; allTime: PeriodStats;
  streak: StreakInfo; daily: DailyStat[]; hourly: HourBucket[]; byBook: BookStats[];
  recentSessions: ReadingSession[]; bestDailySpeed: number; avgSessionMs: number;
}
export function computeStats(sessions: ReadingSession[], opts?: { now?: number; rangeDays?: number }): ReadingStats;
export function localDateKey(ts: number): string;
```

`daily` 为最近 `rangeDays`（默认 14，含今天）连续日期，无阅读补零；`recentSessions` 按 `startedAt` 倒序（最多 50 条）；`week` 为最近 7 天；`hourly` 按 `startedAt` 所属小时累计。单条 session 的 `speed` 可提供辅助函数 `sessionSpeed(s) = s.activeMs >= 1000 ? s.wordsRead / (s.activeMs / 60000) : 0`。

### 4.7 应用状态 `src/store/AppContext.tsx`

`AppProvider` 启动时并行加载 settings / books / progress / sessions / annotations，首次运行写入示例书并设置 `seeded: true`。导出 `useApp()`，至少包含：

```ts
{
  ready: boolean;
  books: Book[];                  // 按 lastOpenedAt 倒序，其次 addedAt 倒序
  progress: Record<string, ReadingProgress>;
  settings: AppSettings;
  sessions: ReadingSession[];
  annotations: Annotation[];      // 全部或按书过滤由页面处理
  importBook(file: File): Promise<Book>;
  deleteBook(bookId: string): Promise<void>;
  restoreSamples(): Promise<void>;
  updateSettings(patch: Partial<AppSettings> | ((s: AppSettings) => AppSettings)): Promise<void>;
  // 深合并使用方注意：saveAIConfig(ai) / updateReaderPrefs(patch) 可另设便捷方法
  saveAIConfig(ai: AIConfig): Promise<void>;
  saveReaderPrefs(patch: Partial<ReaderPreferences>): Promise<void>;
  saveProgress(progress: ReadingProgress): Promise<void>;
  saveSession(session: ReadingSession): Promise<void>;
  addAnnotation(a: Annotation): Promise<void>;
  removeAnnotation(id: string): Promise<void>;
  loadChapterTranslations(bookId: string, chapterIndex: number, targetLanguage: string): Promise<Record<number, string>>;
  saveChapterTranslation(entry: TranslationEntry): Promise<void>;
  clearChapterTranslations(bookId: string, chapterIndex: number, targetLanguage: string): Promise<void>;
  resetStats(): Promise<void>;     // 清空 sessions 并刷新状态
  exportData(): Promise<Blob>;     // 导出 stats/book progress/settings（脱敏：不含 apiKey）JSON
  error?: string;
}
```

读取书籍时用 `getBook` 或在 books 中查找（ReaderPage 直接用 `books.find`，深链刷新需等 `ready`）。

### 4.8 阅读计时与进度（阅读器 Agent 所有，`src/hooks/useReadingTracker.ts`）

- 活跃判定：`document.visibilityState === 'visible'`、未手动暂停、距最近用户交互（scroll / wheel / touchstart / keydown / pointerdown，节流）≤ `idleTimeoutSeconds`。计时器每 500ms/1s tick，按真实时间差累加 `activeMs`（用 `performance.now()` 或 `Date.now()` 差值；切后台期间不计）。空闲超时自动暂停，任何交互自动恢复。
- 会话：进入阅读器即创建新 `ReadingSession`（`crypto.randomUUID()`，`startedAt`）；每 3–5 秒节流持久化一次，暂停/切后台/离开/章节切换时立即持久化 `endedAt`。`activeMs` 很小（<1s）且无字数时不落库，避免垃圾记录。同一书重新进入即新 session，允许。
- 字数增量：阅读前沿 = 视口阅读线（约视口高度 72%）之上已越过的段落（用 `block.wordEnd`）；章末触底则整章算读完。章节内增量 = `max(0, 新前沿 - 历史最大前沿)`，历史最大前沿来自 `ReadingProgress.chapterWords[chapterIndex]` 与本次会话；只有**未暂停且可见**时滚动才计入字数。跳章/选目录进入新章节时不把前面跳过的章节算作已读。切章时先 flush 旧章进度，再定位新章。
- 每次前沿变化节流（约 600ms）持久化 `ReadingProgress`：更新 `chapterWords[chapterIndex]`、`totalWordsRead`（各章之和）、`percent`（`min(100, totalWordsRead/totalWords * 100)`）、`anchorBlockId`、`scrollRatio`、`lastReadAt`；读完全书设 `finishedAt`。恢复位置：加载章后依据 `anchorBlockId` 对应元素定位（若为 0 或缺失则用 `scrollRatio`）。
- 对外暴露：`activeMs`（本次）、`sessionWords`、`wpm`、`paused`、`autoPaused`、`togglePause()`、`registerWordProgress(globalChapterProgress: {chapterWords: number; anchorBlockId: number; scrollRatio: number})` 或由 hook 直接接收 `chapter` / 容器 ref 并计算。阅读器实现可自定接口，但必须保证统计真实、空闲暂停、切后台不计时、离开时落库。
- 底部阅读仪表显示：本次时长 mm:ss、当前速度（字/分钟，字数不足时显示 `--` 或 `计时中`）、暂停/继续按钮、自动暂停提示（“已自动暂停计时，滚动后继续”）。

## 5. 页面设计细则

### 5.1 书库 `/`

- 顶部：左问候（“下午好，欢迎回来” + 日期/星期），右侧搜索框（按书名/作者过滤书架）与“导入书籍”主按钮。
- Hero「继续阅读」：有进度最大的在读（或最近打开）书时展示该书封面（大）、书名、作者、当前章节、进度条与百分比、已读约 X 字、继续阅读按钮；没有进度时展示最近添加的示例书并显示“开始阅读”。深墨绿/深墨色纸感背景 + 装饰线条/圆弧，文字米白。
- 今日脉搏：四张小指标卡：今日阅读时长（目标环或进度条）、当前平均速度、连续阅读天数、已读完本数；无数据时显示 0 与温和引导，不造假。点击可去 `/stats`。
- 书架：标题“我的书架”+ 数量；筛选 tabs（全部 / 在读 / 未读 / 已读完）+ 排序（最近阅读 / 最近添加 / 书名）；响应式封面网格（桌面 4–5 列，中屏 3 列，手机 2 列）。每张卡片：封面、书名、作者、进度条与百分比、格式小标（EPUB/TXT/MD/示例）、hover 出现“继续阅读 / 删除”按钮；点击封面进入阅读。内置示例书可删除（不提供编辑）。导入的书删除前需确认弹窗。
- 导入：按钮选择文件 + 整个页面/书架区域支持拖放（拖入时显示虚线蒙层）；接受 `.epub,.txt,.md,.markdown`；解析时显示进度/加载态；成功后 toast 并刷新书架，失败展示可读错误；导入后不自动跳转阅读（可 toast 带“去阅读”？简单 toast 即可）。
- 空书架：插画感图案 + “书架还是空的” + 导入按钮 + “恢复示例书”。

### 5.2 阅读器 `/read/:bookId`

全屏、无外部侧栏，根节点设置 `data-reader-theme={settings.reader.theme}`。结构建议：

- 顶部固定/吸顶工具栏（高 56–64px，半透明纸色 + 细底边）：返回书库、书名/章节（截断）、当前进度百分比；右侧：目录按钮（PanelLeft/List）、笔记与书签、AI 双语按钮（高亮态 + 小圆点/状态）、Aa 排版、全屏/专注（可选）。
- 顶部 2px 阅读进度条（整体进度）。
- 正文：居中内容列（宽度 `contentWidth`），章节眉题（“第 N 章”或“CHAPTER N”）、大号衬线章节标题、预计阅读时间（按 countWords/300 字每分钟粗估），段间距舒适；首段首字下沉或首段首行缩进可选；字体/字号/行距由 settings.reader 控制（在内容容器上设置 CSS 变量 `--reader-font-size` 等）。
- 段落 hover（桌面）/ 长按或选中（移动端无需复杂，可保留 hover）：在段落右侧出现三个小图标按钮：翻译（Sparkles）、划线（Highlighter）、笔记（StickyNote/MessageSquare）。划线：切换该段高亮样式（背景淡黄/赤陶 wash），保存为 `highlight` annotation（同步到笔记抽屉，可取消）。笔记：展开内联小编辑框（textarea + 保存/取消），保存为 `note` annotation，并在段落旁显示笔记内容卡片；可删除/编辑。移动端这些按钮可在段落末尾常显或通过工具栏的“笔记”模式，至少保证触摸可用。
- 翻译显示：每段译文渲染在**原文段落正下方**，同一内容列，样式明显区隔：淡赤陶/淡绿背景或左侧 2px 强调线、小号“AI 译文 · 简体中文”眉题、衬线/无衬线小一号正文、微弱进入动效。流式时显示脉冲光标；加载中显示三点/骨架行；失败在该段下方显示错误与“重试”。已缓存译文切章返回仍在；可在 AI 面板或双击？提供“隐藏译文 / 显示译文”切换（`settings.reader.showTranslations` 或阅读器状态）以及“清除本章译文”。若 `isAIConfigured` 为 false：点击 AI 按钮打开配置弹层（复用 `AISettingsPanel`，保存后可继续），不要报错。
- 译文请求：单段翻译用 `translateText` 流式渲染；整章翻译按块顺序、并发 2（可取消），跳过纯图片/分隔线/字数 <1 的块、跳过已有缓存；显示进度（已完成/总数）与取消按钮；完成后写入 translation 缓存（`put` via store），失败块保留错误可重试。翻译请求上下文带书名、章节名、前一段原文（截断 300 字）、语言、customPrompt。切换章节/卸载时中止进行中的请求（AbortController）。同一块重复点击翻译不应并发重复请求。
- 目录与书签抽屉（左侧滑出，纸色面板 + 遮罩）：顶部 tabs「目录 / 笔记与书签」。目录列出章节标题与字数/当前章高亮，点击跳转；笔记与书签按时间或章节列出摘录、笔记内容、类型图标，点击跳转到对应章节与段落；支持删除笔记/划线/书签。书签按钮（工具栏或抽屉内）为当前阅读位置添加 `bookmark`（保存当前 anchorBlockId、该块原文摘录），重复位置避免重复，再次点击可移除当前章最近的书签（简单可用优先）。没有标注时给出友好空状态。
- 排版抽屉（右侧滑出或弹出 popover）：主题三选一（带色块预览）、字体（衬线/无衬线）、字号滑杆/步进（15–30）、行距（1.4–2.4 步进 0.1）、版心宽度（560–900，步进 20/40）、双语译文显示开关；修改即时生效并通过 `saveReaderPrefs` 持久化（可防抖）。
- 底部阅读仪表：固定在底部中央或贴底的细长胶囊（纸色/深色表面 + 柔影 + 细边），包含：本次阅读 mm:ss、速度（`-- 字/分` 或 `312 字/分`，按书籍语言显示单位）、暂停/继续按钮；自动暂停时显示柔和提示。不得遮挡正文（正文底部留白 ≥ 96px）。鼠标静止时可淡化但保持可读。
- 键盘：`Esc` 关闭抽屉/弹层；`j/k` 或 `Space/Shift+Space` 滚动；`←/→` 或 `[ / ]` 跳转上/下一章；`b` 书签；`t` 切换 AI 翻译面板/翻译当前可见首段（简单实现即可）；`p` 暂停/继续。输入框聚焦时不触发快捷键。
- 加载与错误：book 不存在时展示“未找到这本书”+ 返回书库；未 ready 显示优雅加载态。

### 5.3 AI 翻译配置面板 `src/components/AISettingsPanel.tsx`（阅读器 Agent 所有，设置页复用）

通过 `useApp()` 读写 settings.ai；`<AISettingsPanel compact?: boolean onSaved?: (ai: AIConfig) => void />`。功能：

- 服务商预设选择（卡片/药丸或下拉，带图标/首字母即可），切换预设自动填入 baseUrl 与推荐模型（不覆盖用户已填的 apiKey，除非切换后清空模型等合理行为）。
- 字段：Base URL、API Key（password 输入 + 眼睛切换，占位提示仅存本地）、模型（可输入 + 预设模型 datalist/chips 快速选择）、目标语言选择、额外翻译要求（textarea，可选，如“保留术语原文，语气克制”）、温度（滑杆或数字，0–1，默认 0.2）、流式输出开关、启用 AI 翻译开关（或保存即启用）。
- 校验：缺 baseUrl/模型/（非本地时）Key 时禁用测试并提示；Base URL 需以 http:// 或 https:// 开头。
- 操作：「测试连接」显示加载、成功（延迟 ms + 模型）或失败原因；「保存设置」写入 store 并 toast/回调；保存后保持输入不清空。显示当前状态徽章（已配置 / 未配置）。
- 安全说明文案：密钥仅保存在此浏览器的 IndexedDB，翻译时原文会发送到所配置的接口。
- 样式与设置页整体统一；紧凑模式在弹层中使用，宽度自适应。

### 5.4 阅读报告 `/stats`

- 页头：标题“阅读报告”，副标题说明“基于真实活跃阅读时间与新读完字词”，可选范围切换（近 7 天 / 近 14 天 / 近 30 天）影响每日图表；右侧「导出数据」按钮（下载 JSON，不含 apiKey）与「重置统计」（确认弹窗）。
- 第一屏：
  - 今日目标大卡：环形进度（`today.activeMs / (dailyGoalMinutes*60000)`）、今日时长、目标分钟、连续天数；超出/达成时文案。
  - 核心指标：平均阅读速度（大号 `--` 或 312 字/分，副文案口径说明 + 最佳单日速度）、累计阅读时长、累计读完字词（约当页数）、阅读天数/已读书本。
- 图表（用 `recharts`，颜色取设计 token，响应式容器）：
  - 阅读速度趋势（AreaChart/LineChart）：按日平均速度（字/分），近 7/14/30 天，tooltip 中文格式化；速度全为 0 时显示空状态叠层。
  - 每日阅读时长（BarChart）：时长（分钟）柱子，今日高亮；与速度图可并排或上下。
  - 阅读时段分布（BarChart 24 小时或 6 个时段桶：凌晨/清晨/上午/午后/傍晚/深夜）：突出用户最常阅读的时段。
  - 阅读热力图：最近 12 周（84 天）按日强度（activeMs 四档 + 今日描边），周一起始排列为 7 行 × 12 列或 12 列网格，附图例“少 → 多”。
- 书籍明细：每本书卡片/行：迷你封面、书名、累计时长、读完字词、平均速度、阅读次数、最近阅读时间、当前进度条；按累计时长倒序，只列有阅读记录的书。
- 最近阅读记录：表格/列表（开始时间、书、时长、读完字词、速度），最多 10–50 条；无记录时整页数据区用设计过的空状态 + “去书库开始阅读”。
- 所有空数据必须优雅：0 值、`--`、空状态卡，不出现 `NaN`、`Infinity`、`-` 破版。
- 响应式：手机单列，图表横向可滚或自适应。

### 5.5 设置 `/settings`

- 页头“设置”。
- 分区：「AI 翻译」嵌入 `<AISettingsPanel />`，卡片化容器，附“支持的接口”说明与隐私提示。
- 「阅读与统计」：每日目标（分钟，数字步进或滑杆 5–240，默认 30）、空闲自动暂停阈值（秒，30–600，默认 90）；说明口径；重置统计（确认）；导出全部数据（JSON，不含密钥）。
- 「关于 Readest」：品牌故事/版本 v1.0、本地优先说明、支持格式 EPUB / TXT / Markdown、快捷键小抄或隐私承诺。
- 所有保存有即时反馈（toast / 状态文字）。

## 6. 工程结构、命令与分工

```
D:\AI\app\reading
├─ .tools\node\           便携 Node 22（.gitignore，不提交）
├─ docs\design-spec.md, screenshots\
├─ scripts\mock-ai-server.mjs, e2e.mjs, ...
├─ src\
│  ├─ main.tsx, App.tsx, types.ts, index.css?
│  ├─ lib\ (words.ts, stats.ts, ai.ts, db.ts, samples\, parsers\)
│  ├─ store\AppContext.tsx
│  ├─ hooks\useReadingTracker.ts
│  ├─ components\ (Layout, BookCover, Modal, Toast, AISettingsPanel, charts\, reader\)
│  ├─ pages\ (LibraryPage, ReaderPage, StatsPage, SettingsPage, NotFoundPage)
│  └─ styles\ (tokens.css, base.css, layout.css, pages.css, reader.css 或等价组织)
├─ tests\ (vitest)
├─ package.json, vite.config.ts, tsconfig.json, index.html, README.md
```

命令（每次 shell 先 `$env:Path="D:\AI\app\reading\.tools\node;$env:Path"`，并用 `npm.cmd` 或 `npx.cmd` 避免 PowerShell 执行策略拦截）：

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd install
npm.cmd run dev -- --host 127.0.0.1 --port 5173
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1 --port 4173
npm.cmd test
```

依赖建议：runtime `react react-dom react-router-dom lucide-react jszip dompurify marked idb recharts clsx`，字体 `@fontsource-variable/manrope @fontsource-variable/noto-sans-sc @fontsource-variable/noto-serif-sc @fontsource/instrument-serif`，dev `typescript vite @vitejs/plugin-react @types/react @types/react-dom vitest jsdom playwright-core`（如需要可加 `@types/dompurify` 不用加，dompurify 自带类型）。目录为空，可自由初始化，但遵循本契约命名。

### 6.1 所有权与文件边界（避免冲突）

- **基础设施 Agent**：根配置、`src/main.tsx`、`src/App.tsx`、`src/types.ts`、`src/lib/**`、`src/store/AppContext.tsx`、`scripts/mock-ai-server.mjs`、核心单测 `tests/core-*.test.ts`、占位 UI 文件（随后会被替换）。完成后其他 Agent 才启动。
- **书库/报告/设置 UI Agent**：`src/components/Layout.tsx`、`BookCover.tsx`、`Modal.tsx`、`ToastProvider.tsx`、`BookCard.tsx`、`StatCard.tsx`、`EmptyState.tsx` 等通用 UI、`src/pages/LibraryPage.tsx`、`StatsPage.tsx`、`SettingsPage.tsx`、`NotFoundPage.tsx`、`src/styles/**`（tokens/base/layout/pages）。不改 `src/lib/**`、`types.ts`、`AppContext`、`ReaderPage`。可读 `AISettingsPanel` 的接口并按契约将其嵌入设置页。
- **阅读器与 AI 交互 Agent**：`src/pages/ReaderPage.tsx`、`src/hooks/useReadingTracker.ts`、`src/components/reader/**`、`src/components/AISettingsPanel.tsx`、`src/styles/reader.css`、相关单测（如 `tests/tracker-*.test.ts`，纯逻辑部分）。不改 `src/lib/**`、`types.ts`、`AppContext`、其它页面/通用组件；如发现核心层缺陷，回报 lead，由 lead 协调基础设施 Agent 修复。
- **质检 Agent**：`scripts/e2e.mjs`、`scripts/mock-ai-server.mjs`（可完善）、`docs/screenshots/**`、`docs/qa-report.md`、`tests/e2e*`；不改产品代码，发现缺陷回传给对应 Agent 或 lead。
- **Lead**：本设计文档、验收、最终 README/交付说明、跨 Agent 协调。

### 6.2 E2E 与真实数据

- 使用 `playwright-core` 启动系统 Edge：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`，`headless: true`；如遇依赖问题可试 `channel: 'msedge'` 或 `executablePath`。
- 端口建议：dev 5173 或 preview 4173；mock AI 8788；避免与父项目 8787 冲突。
- E2E 流程：打开书库看到 3 本示例书与封面 → 打开《慢读的艺术》 → 滚动阅读 20–40 秒（真实滚动触发字数与计时）→ 观察底部仪表速度/时长增长 → 打开《The Lantern Library》配置 mock AI 并测试连接 → 翻译当前段落/整章 → 刷新后进度/译文/书签仍在 → 打开阅读报告看到真实时长、速度、每日图、书籍明细 → 导出数据并检查不含 apiKey → 导入自建 TXT 与 EPUB（可用脚本生成测试文件）→ 检查移动端视口截图。
- 截图存放 `docs/screenshots/`，至少：`library.png`、`reader.png`、`reader-translation.png`、`stats.png`、`settings-ai.png`、`mobile-library.png`（1440×1000 或 1440×900 桌面；390×844 手机），并在 `docs/qa-report.md` 记录测试环境（本地 mock AI）、步骤、结果与已知问题。
- 绝不在生产代码或统计中塞入假会话/假速度；截图里的数据必须由 E2E 真实交互产生（翻译可用 mock 接口并在报告中注明）。

## 7. 验收清单（Lead 最终核对）

- [ ] 首次打开有 3 本可读示例书、封面、书架、空状态与恢复示例书；可拖放/选择导入 EPUB、TXT、MD 并持久化。
- [ ] 阅读器主题/字体/字号/行距/版心可调并持久化；目录跳转、书签、划线、笔记可用；刷新恢复章节与位置。
- [ ] 底部仪表真实计时，滚动产生字数与速度；空闲自动暂停、手动暂停、切后台不计时；速度口径经单测验证。
- [ ] AI 配置支持预设/自定义、测试连接、保存、脱敏；未配置不报错而是引导；配置后可单段流式/整章翻译、取消、重试、缓存、隐藏/清除；刷新后译文缓存仍在；不泄露 Key。
- [ ] 阅读报告：今日目标、平均速度、时长、字词、连续天数、速度趋势、每日时长、时段、热力图、书籍明细、最近记录均来自真实 sessions；无数据/有数据都好看；导出不含密钥；重置需确认。
- [ ] 桌面与手机布局不破版，无横向溢出（除设计允许的图表容器）；键盘快捷键与焦点态可用。
- [ ] `npm test`、`npm run build` 通过；E2E 实测通过；截图与 QA 报告齐全；README 含运行方式、AI 配置、数据口径、限制与目录结构。

## 7.5 Android App（Capacitor）与 PWA

- 依赖：`@capacitor/core`、`@capacitor/cli`、`@capacitor/android`；可选 `@capacitor/app`（处理返回键）、`@capacitor/filesystem` + `@capacitor/share`（导出文件在原生端更顺滑）、`@capacitor/status-bar`（状态栏配色）。添加脚本：`npm run android:sync`（build + `npx cap sync android`）、`npm run android:apk`（Gradle assembleDebug/Release）。
- `capacitor.config`：`appId: "com.readest.reader"`，`appName: "Readest"`，`webDir: "dist"`，背景色 `#F3EEE4`，`android.adjustMarginsForEdgeToEdge: "force"`（或合理 safe-area 处理），允许 WebView 内 IndexedDB 与 HTTPS 请求。
- 安全区：页面/阅读器/底部仪表使用 `env(safe-area-inset-top/bottom)` 留白，Android 状态栏与手势条不遮挡内容。移动端点击目标 ≥ 40px，段落操作在触摸端可访问。
- 构建环境（本机临时工具，不提交）：JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`，Android SDK `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`，Gradle 缓存 `C:\Users\guan0\.gradle`。可在 `android/local.properties` 写 `sdk.dir`（Windows 路径需转义）并设置 `JAVA_HOME` / `ANDROID_HOME` 后执行 `gradlew.bat assembleDebug`（或复用父项目 keystore 生成 release，但不得改动父项目）。APK 产出复制到 `release/Readest-Android-v1.0.0.apk`。
- PWA：`public/manifest.webmanifest`（name Readest、display standalone、theme_color #C35A3A、background_color #F3EEE4、icons 192/512/maskable）、`public/icons/*`、`index.html` 引入 manifest 与 theme-color；可选极简 service worker 仅缓存静态壳（不缓存 AI 请求），或在 README 说明需 `npm run preview` 静态托管。图标风格与设计语言一致（赤陶底 + 米白打开的书/星芒标记）。
- WebView 验收：`npm run build` 后用 `npx cap add android` / `cap sync android`，Gradle 构建成功并产出可安装 APK；若本机无模拟器/真机，至少用 `aapt2`/APK 解包检查包名、应用名、入口 Activity、assets 中的前端产物与图标，并在报告说明未在真机安装。

## 8. 已知边界（写入 README）

- v1 支持无 DRM 的 EPUB（重排小说/非虚构为主）、UTF-8 TXT、Markdown；复杂固定版式、漫画、DRM、PDF 不支持。
- AI 翻译依赖浏览器直连用户配置的接口，需该接口允许 CORS；v1 仅支持 OpenAI 兼容 Chat Completions（含流式），不含 Anthropic 原生协议。
- 所有数据存于当前浏览器（IndexedDB），换浏览器/清除站点数据会丢失；导出为 JSON 备份，不含 API Key。
- 阅读速度为“新读完字词 / 活跃分钟”的近似口径，适合自我量化，不是神经科学测量。
