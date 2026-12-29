# Readest 全功能对标与差距 Backlog

> **调研对象**：[readest/readest](https://github.com/readest/readest)（许可证 **AGPL-3.0**；GitHub API 观测：`pushed_at 2026-12-29T15:09:40Z`、约 27,914 stars、仓库约 634 MB；最新 Release **v0.12.26**，发布于 `2026-11-26T18:33:38Z`）。
> **调研日期**：2026-12-29（所有 URL 均为当日访问；上游功能迭代很快，实施前需按最新 Release/文档复核）。
> **对标基线**：Read I.N.G `1.3.0` 工作区（v1.2.0 已发布；v1.3.0 的分页与选区标注为本轮在研交付物，尚未发布）。本文只把**当前仓库中真实存在并经验证**的能力标为「已实现」，其余一律「部分实现 / 未实现」。
> **口径说明**：上游能力来自官方 README、GitHub Releases 正文与官方文档目录（见第 1 节来源）。除明确注明外，**未安装/拆解上游应用进行实测**；上游 README/Release 的描述不等于 Read I.N.G 已完成，也不等于上游每个细节都已核实。

---

## 1. 来源与版本记录

| 来源 | URL | 访问日期 | 用途 / 可信度 |
| --- | --- | --- | --- |
| GitHub 仓库 README（Features / Planned Features / License） | <https://github.com/readest/readest> | 2026-12-29 | 官方功能清单；该页面同时给出 AGPL-3.0 与第三方库列表（foliate-js MIT、zip.js BSD-3-Clause、fflate MIT、PDF.js Apache-2.0 等） |
| 仓库元数据（GitHub API） | <https://api.github.com/repos/readest/readest> | 2026-12-29 | 许可证 `AGPL-3.0`、stars 27,914、默认分支 `main`、`pushed_at 2026-12-29T15:09:40Z`、仓库体积字段 `size=649939` KB |
| Releases 列表（GitHub API，前 8 个 Release 正文） | <https://api.github.com/repos/readest/readest/releases?per_page=8> | 2026-12-29 | 最新 v0.12.26（2026-11-26）；逐版 Highlights：v0.12.26 / v0.12.20 / v0.12.16 / v0.12.12 / v0.12.10 / v0.12.8 / v0.12.6 / v0.12.1；tags 前 15 个自 v0.12.26 至 v0.11.4 |
| Release 页面（正文） | <https://github.com/readest/readest/releases/tag/v0.12.26> · [v0.12.20](https://github.com/readest/readest/releases/tag/v0.12.20) · [v0.12.16](https://github.com/readest/readest/releases/tag/v0.12.16) · [v0.12.12](https://github.com/readest/readest/releases/tag/v0.12.12) · [v0.12.10](https://github.com/readest/readest/releases/tag/v0.12.10) · [v0.12.8](https://github.com/readest/readest/releases/tag/v0.12.8) · [v0.12.6](https://github.com/readest/readest/releases/tag/v0.12.6) · [v0.12.1](https://github.com/readest/readest/releases/tag/v0.12.1) | 2026-12-29 | Release Highlights 摘要来自 API 返回的正文；v0.12.26 正文在 API 中读到 X-Ray / 并排 PDF / 排序 / 统计 / TTS / 词典 / 同步等条目 |
| 官方文档索引（sitemap 中的 `/docs` 页面） | <https://readest.com/docs> · [/getting-started](https://readest.com/docs/getting-started) · [/reading](https://readest.com/docs/reading) · [/parallel-read](https://readest.com/docs/parallel-read) · [/customization](https://readest.com/docs/customization) · [/read-aloud](https://readest.com/docs/read-aloud) · [/translate](https://readest.com/docs/translate) · [/library](https://readest.com/docs/library) · [/sync](https://readest.com/docs/sync) · [/crosspoint](https://readest.com/docs/crosspoint) · [/advanced](https://readest.com/docs/advanced) · [/troubleshooting](https://readest.com/docs/troubleshooting) | 2026-12-29 | 仅确认了官方文档页面清单；**本次未逐页精读正文**，页面内细节未作为事实引用 |
| 仓库文档清单（GitHub Contents API） | <https://api.github.com/repos/readest/readest/contents/docs/designs> · <https://api.github.com/repos/readest/readest/contents/apps/readest-app/docs> | 2026-12-29 | 仅确认存在：`notebook-linked-writing-workspace.md`；`read-along-narration.md`、`view-settings.md`、`bookshelves.md`、`stats-archive.md`、`mcp.md` 等（正文未抓取成功，未引用其中细节） |
| 上游第三方库与许可声明 | 仓库 README 的 License 段（同上） | 2026-12-29 | 仅作为「可评估的独立组件线索」；任何引入都需重新核验其自身 LICENSE 与 NOTICE |

> 版本备注：上游在 v0.12.26 之后 `main` 仍有新提交（`pushed_at` 2026-12-29）；README 的功能表与 Release 正文可能早于 `main` 的最新改动。本文所有「上游」描述均以 v0.12.26 及此前 Release 正文为准，不把 `main` 未发布内容当作既有功能。

---

## 2. AGPL-3.0 影响与独立实现选择

- **Readest 的许可**：AGPL-3.0（README「License」段 + GitHub API `license.spdx_id = AGPL-3.0`）。AGPL 是强著佐权许可：复制、修改其应用源码，或基于其代码制作衍生作品并通过网络向用户提供，会触发提供对应源码、保留版权与许可声明、不得附加额外限制等义务。**即使只参考其界面/结构后重写，也应保持独立实现并留存设计来源记录。**
- **本项目的决定（已获用户确认）**：
  1. **维持 Read I.N.G 独立实现，不复制 Readest 的 AGPL 应用代码、界面文本、素材或数据库迁移脚本。**「允许照搬」仅适用于**许可证兼容的独立组件/公开协议/开放标准**，不扩及 AGPL 应用本体。
  2. **不改 Read I.N.G 自身许可证**；不引入 AGPL/强 copyleft 依赖，除非未来单独决策并完成合规评审。
  3. **组件级复用规则**：只复用可独立分发、许可证清晰（MIT / BSD-2/3-Clause / Apache-2.0 / ISC 等）的库或标准（如 PDF.js Apache-2.0 已使用、highlight.js BSD-3-Clause 已使用、marked MIT 已使用、foliate-js MIT、zip.js BSD-3-Clause、fflate MIT 作为未来候选）。引入前逐项核验：包名与版本、LICENSE 原文、NOTICE/署名要求、传递依赖许可，并更新 `THIRD_PARTY_NOTICES.md`；不复制上游 README 的列表当作已核验结论。
  4. **功能对标而非代码对标**：按本文验收定义在现有 React + TypeScript + Capacitor 架构内原创实现；需要参考行为时只观察公开文档/公开 Release 说明或自行设计测试用例。
  5. **不照搬上游云服务/付费依赖**：不内置第三方云凭据、不强制 Supabase/Stripe/付费账号；需要联网的能力一律用户自配、默认关闭、离线时提示。

---

## 3. 状态总览（按领域）

状态口径：**已实现**＝代码存在且有本地单测/真实浏览器 QA 证据；**部分实现**＝已有可用子集但明确缺项；**未实现**＝无可用实现。基线为 v1.3.0 工作区（v1.2.0 已发布 + 本轮在研）。

| 领域 | 已实现 | 部分实现 | 未实现（上游已有或已计划） |
| --- | --- | --- | --- |
| 文件格式 / 导入 | EPUB、TXT（UTF-8/UTF-16/GBK/GB18030/Big5 回退）、Markdown、HTML（静态导入）、FB2、CBZ（≤200 页/≤80 MiB）、PDF（PDF.js 单页 canvas，无文本层） | HTML 仅本地静态导入 | MOBI/KF8(AZW3)、固定版式 EPUB/DRM、PDF 文本选择/搜索/多页双栏、扫描 PDF OCR、粘贴文本/Word/RTF 导入、网页剪藏/网页小说导入 |
| 阅读模式 / 版式 | 上下滚动；v1.3.0 左右翻页（单/双列自动、按容器/字号/字体/间距/字体加载重排、键盘/点击区/音量键/轻扫、锚点段落恢复）；8 字体、字重、字号、行距、段距、字距、缩进、对齐、版心、3 主题 | 双列阈值/版心为固定公式；翻页无纸页/卷曲动画；PDF 单页仅按钮缩放/适应宽度 | 自定义主题色/背景纹理、独立书库主题、e-ink 模式、忽略出版商字体、对话高亮、页眉页脚自定义、自动滚动/自动翻页、翻页手势/纸页动画、分栏间距设置、RTL/漫画页序、并排阅读双书、PDF 捏合缩放/对比度/跨页双栏 |
| 搜索 | 书内全文搜索（跨章节、最多 100 条、命中高亮/跳转）；书库按书名/作者/简介搜索 | 搜索仅普通子串 | 书库/全库全文索引与模糊/近似词搜索、正则搜索、按章节分组浏览、搜索历史 |
| 标注 / 笔记 | 旧版整段划线/笔记/书签；v1.3.0 任意选区标注（4 色高亮、带上下文笔记、点击再编辑/改色/删除、blockId+DOM 偏移+quote/context 锚点、跨块、触屏与鼠标、旧数据兼容、DB v3 独立表、导出含 `selectionAnnotations`、删书级联） | 选区标注尚无独立「笔记/标注中心」列表；仅整段批注出现在目录抽屉；仅 JSON 导出（无备份导入 UI）；无撤销/重做 | Notebook 工作区（as-you-type 保存、笔记互链）、即时标注/双指/长按即时高亮、标注导出/导入文件、复制标注深链、公式/手写/笔输入、跨页扩选（选区跨页边界）、全局重复文本笔记、朗读/单词高亮与标注样式统一、引文卡片、标注按颜色/样式导出、Readwise/Notion/Obsidian/CrossPoint 同步、Anki 卡片 |
| 词典 / 词汇 / 学习 | 英文单词透镜离线 CEFR 8,276 词（中文释义/音标/例句，A1–C2 阈值）、维基百科摘要查询（点击触发） | 仅透镜词条；无任意词查词浮层 | 划线/选词查任意词、词典弹窗字号缩放、内置多语词典、自定义词典导入（Yomitan ZIP / RDICT / MDX）、词典发音/图片、词典停靠 Notebook、AI 语境词典、词汇表/掌握度（Learning/Mastered）、Anki 同步、别名/屈折/派生词管理 |
| 翻译 / AI / 剪藏 | OpenAI 兼容多预设（DeepSeek/OpenAI/通义/Kimi/GLM/硅基流动/OpenRouter/Ollama/Command Code/自定义）、单段流式、整章翻译、缓存、取消/重试、多目标语言；导出移除 API Key | 仅 OpenAI Chat Completions 协议 | DeepL / Yandex / Azure 等原生翻译器、自定义翻译器与提示词库、译文保留行内格式、AI 对话/章节摘要/全书摘要（上游仍为 Building）、X-Ray（人物/地点/术语）、AI 语境词典、网页剪藏（From Web Browser / Web Novel 登录态）、引文卡片分享/二维码 |
| 书库管理 | 导入/删除/搜索/筛选/排序/继续阅读/恢复示例；删除确认；数据导出 | 列表搜索只覆盖元数据 | 书架合集/分组/标签、自定义拖拽排序、多字段优先级排序、按页数/系列等排序筛选、元数据编辑、批量操作、最近阅读架、按字段搜索、封面在线搜索/隐藏封面、原地阅读、书库与阅读器独立背景、导入页数统计、重复检测、二维码登录/礼品卡等账号功能（不打算照搬） |
| OPDS / Calibre | 无 | 无 | OPDS 目录浏览/搜索/分组/下载入库、Calibre 书库集成、Audiobookshelf/BookOrbit 集成、Calibre/CrossPoint 插件 |
| TTS / 朗读 | 系统 TTS（Android 原生 TextToSpeech 插件 + Web Speech）：播放/暂停/继续/停止、0.75×–2×、中/英文、段落高亮、章末续读、离开停止、无语音/仅在线音色提示 | 仅中文/英文；仅段落级高亮；无音色列表/选择 | 多语种与混合书内语言切换、音色列表/试听/收藏/过滤、每语言默认音色、逐词/逐句高亮粒度、A-B 循环、定时停止、桌面 Now Playing/Android Auto/CarPlay/后台播放、离线音色下载、Premium 在线音色与 OpenAI 兼容语音服务、歌词式视图、Edge 语音、跳过括号朗读、朗读时禁用音量翻页冲突 |
| 有声书 / 跟读 | 无 | 无 | 本地音频导入与播放（MP3/M4A/M4B）、有声书配对（EPUB+音频）、EPUB3 Media Overlays 定时高亮、Audiobookshelf/BookOrbit 流式与离线下载、睡眠定时（章末停止）、跟读定位 |
| 同步 / 生态 | 本地 IndexedDB；JSON 导出（脱敏） | 无备份导入 UI/无同步 | Readest Cloud/账号、WebDAV、Google Drive、OneDrive、iCloud、S3 自定义字体/主题同步、设备管理/登出、KOSync/KOReader 进度与标注同步、CrossPoint、Notion/Readwise/Obsidian/Grimmory/BookOrbit/Hardcover/Pagebound、阅读统计合并/删除跨设备同步、自定义字体/主题同步、同步冲突合并 |
| 无障碍 | 基本键盘快捷键（方向键/空格/j/k/b/t 等）、ARIA 标签、Esc 关闭弹层、焦点样式 | 未做系统化读屏/全键盘审计 | 完整键盘导航与读屏支持（VoiceOver/TalkBack/NVDA/Orca）、键盘扩展文本选择（Shift/Ctrl/Option+方向键）、自选键盘/鼠标快捷键、页面级 aria-live 与焦点陷阱完备性 |
| 辅助 / 专注 | 无 | 无 | 阅读标尺（直线/可调）、逐段专注模式（paragraph mode）、速读（RSVP/Word Runner）、自动滚动滚轮式翻页、e-ink 刷新、翻页动画、页脚进度条/章节刻度、页数跳转条、下拉书签 |
| 平台原生 / 其他 | Capacitor Android：音量键翻页、返回键、系统分享导出、状态持久化；PWA 离线壳 + PDF.js 预缓存 | Android 仅基础壳 | 文件关联 / Open With / Intent filter、系统分享面板接收文件、主屏小组件、Apple Pencil/Android 手写笔手势翻页、E-ink 设备优化、iOS/macOS/Windows/Linux 原生壳（Tauri 生态，非本项目当前平台）、MCP 服务、国际化界面（上游 53%+ 语言覆盖；本项目基本为中文）、引文卡片/二维码/附近 BookDrop 传书 |

---

## 4. 详细差距 Backlog（逐项验收定义）

编号规则：`F` 格式/模式、`A` 标注/词典、`L` 书库/搜索、`T` 翻译/AI/剪藏、`S` 辅助/无障碍、`V` 语音/音频、`Y` 同步/生态、`P` 平台/其他。  
验收定义（Acceptance）均要求：**实现 + 单测 + 真实浏览器（Edge/Chromium）+ 必要时 Android 静态核验**，并且不破坏既有 PWA/APK 构建；离线/无权限/失败场景必须有可读中文提示；新增数据必须有导出、删书级联与旧数据兼容测试。

### 4.1 格式、导入与阅读模式（F）

| ID | 上游依据（来源） | Read I.N.G 当前状态 | 差距与依赖 / 平台 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| F1 | README：Multi-Format（EPUB/PDF/MOBI/KF8(AZW3)/FB2/CBZ/TXT/HTML/MD） | 已实现 EPUB/TXT/MD/HTML/FB2/CBZ/PDF | 缺 MOBI/KF8（AZW3）；需先选定许可证兼容的解析/渲染方案（可评估 foliate-js MIT 或独立解析器），不复制 AGPL 代码 | P4 | 导入真实 MOBI 与 AZW3 样例各 1 本：目录/章节/图片/进度/搜索可用；损坏与 DRM 文件给出可读错误且不改书库；单测 + Edge E2E + APK 核对 |
| F2 | README：Scroll/Page View Modes；Release v0.12.26「Page turns are faster…two-page mode keeps spreads together」 | v1.3.0 已实现文本 scroll/page（单双列自动、重排、键盘/点击区/音量/轻扫、页码恢复）；PDF 仍固定单页 | 缺页眉页脚自定义、翻页动画（paper curl/Page Flip）、页脚进度条/章节刻度、双页跨页对齐策略设置、自动翻页/滚动 | P3/P4 | 现有分页验收保持通过；新增「纸页动画」开关时默认不影响性能：切换后翻页帧率不卡顿；双页模式跨页内容按整跨显示；均需 Edge 桌面 + 390 移动截图与断言 |
| F3 | README：Customize Font and Layout；Release v0.12.20「ignore publisher fonts…dialogue highlighting…column gap」；v0.12.8「separate theme modes and colors / e-ink」 | 部分实现：8 字体/字重/字号/行距/段距/字距/缩进/对齐/版心/3 主题 | 缺自定义主题色与背景纹理、书库/阅读器独立主题、e-ink、忽略出版商字体、对话高亮、分栏间距可调、自定义字体导入（含 OFL/许可校验） | P3 | 设置项均有 `data-*` 钩子；PDF 除外，文本书切换任一主题/字体/分栏间距后分页重排且锚点段落仍在当前页；主题配置刷新后持久；单测覆盖默认值/钳制/旧数据迁移 |
| F4 | README：PDF 支持；Release v0.12.26（PDF 并排与拖拽分隔）、v0.12.16（隐藏 PDF 目录缩略图）、v0.12.12（主题混合/缩略图/扫描 PDF 选区）、v0.12.10（翻页动画） | 部分实现：PDF.js 单页 canvas，翻页/页码/缩放（50–300%）/适应宽度/进度/音量键；加密提示、无解密 | 缺 PDF 文本层选区/复制/高亮、跨页选择、扫描 PDF 选区、缩略图目录、对比度/主题混合、捏合缩放/平移、并排 PDF、翻页动画、表单/注释 | P4（高优先扫描/文本层需先评估 PDF.js text layer 许可/性能） | 含文本层 PDF 可选词/句、复制；扫描 PDF 不声称可搜索 OCR；并排 PDF 可拖拽分隔且内存上限有提示；单测/真实 PDF fixture/Edge + 移动端验证 + APK 资源核对 |
| F5 | Release v0.12.10（HTML 文件作为书）、v0.12.20（粘贴文本、Word/RTF 导入） | 部分实现：本地 HTML 静态导入（去脚本/样式）；无粘贴/Word/RTF | 缺粘贴正文创建书、DOCX/RTF 解析（OOXML 解析可用既有 JSZip；需许可核验） | P3 | 粘贴 2 万字文本生成可读书并持久；导入含标题/粗体/列表的 DOCX；RTF 基本段落；不支持项提示且不崩溃；单测解析 + 书库导入 E2E |
| F6 | README：Web Page Clipping / From Web Browser / Web Novel；Release v0.12.6、v0.12.8 | 未实现 | 浏览器 CORS/登录态限制；需用户主动触发的 URL 拉取或浏览器扩展/Share 目标；不静默联网、不内置代理；需 Readability 类正文提取库（许可证核验） | P4 | 用户输入 URL 后明确提示将联网，可取消；正文/标题/图片入库并可读；失败/CORS 有可读提示；不在后台自行抓取；提供本地 HTML 粘贴作为离线替代 |
| F7 | README：File Association and Open With；Release v0.12.6（Nearby BookDrop）、v0.12.26 等 | 未实现 | Android Manifest intent-filter / 分享接收；PWA File Handling API 仅 Chromium 桌面支持有限 | P4 | Android 静态校验 Manifest intent-filter（EPUB/PDF/TXT 等）与 aapt2 badging；Web 端 share_target/file_handlers 不破坏 SW 校验；真机限制如实记录 |
| F8 | README：Parallel Read；Release v0.12.26 PDF 并排 | 未实现 | 需双阅读器实例（各含分页/进度/TTS 冲突）；平板/桌面横屏 | P4 | 桌面 ≥1024 宽可开启双书分屏；两书独立翻页/主题/进度；刷新恢复；390 宽禁用并提示；E2E 断言两栏几何与独立页码 |

### 4.2 标注、Notebook、词典与词汇（A）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| A1 | README：Annotations and Highlighting（instant mode）；Release v0.12.20（highlight toolbar）、v0.12.12（全局重复文本笔记、导出上下文句）、v0.12.26（自定义标注工具栏、按颜色/样式导出） | 部分实现：v1.3.0 选区高亮 4 色/笔记/编辑/删除/持久/跨块；旧版整段批注与书签 | 缺即时标注模式、标注工具栏自定义与排序、按颜色/样式筛选导出、全局重复文本笔记、上下文句导出、引文卡片/二维码、复制标注链接（本地路由锚点） | P3 | 选区浮层可配置按钮顺序并跨书生效；即时模式在触屏长按/鼠标双击后可直接落高亮（可撤销）；导出 JSON/Markdown 含 quote/context/颜色/笔记/章节；删除书籍级联清理；旧整段标注与书签零回归 |
| A2 | README：Notebook（docs/designs/notebook-linked-writing-workspace.md 存在）；Release v0.12.6（全屏写作工作区，as-you-type 保存，笔记回链段落）、v0.12.26（词典可停靠 Notebook） | 未实现（仅有旧版逐段笔记卡片） | 需独立的笔记数据模型/列表/编辑器/回链；选区标注需在标注中心列出（当前 v1.3.0 未接入目录抽屉列表） | P3 | 笔记中心可按书/章/颜色/有无笔记筛选；选区/整段笔记可跳转并编辑删除；输入防抖自动保存、刷新不丢；导出/删书级联覆盖新旧表 |
| A3 | Release v0.12.1（标注导入/导出文件、公式）、v0.12.16（手写/绘图、引文卡片）、v0.12.20（Anki/词汇同步）、v0.12.26（Anki 富卡片） | 未实现 | 手写/公式需 canvas/KaTeX/MathJax 类库许可评估；引文卡片需本地渲染导出图片；标注导入需严格 schema 校验与白名单字段 | P4（手写为低优先/长期） | 手写仅平板/触控笔启用，导出/导入保留 strokes 坐标与缩放；公式笔记可编辑渲染；标注文件导入拒绝非法字段且不破坏现有 DB |
| A4 | Release v0.12.12（global note）、v0.12.20（dialogue highlighting）等 | 未实现 | 依赖 A1/A2 锚点模型与全书文本索引 | P4 | 全局笔记在每次出现处渲染且不会重复嵌套；删除任一处后其余保留；仅作用于完全匹配文本且有单测覆盖 |
| A5 | README：Dictionary/Wikipedia Lookup（built-in sources、Yomitan ZIP/RDICT、Custom Dictionaries）；Release v0.12.6（Yomitan）、v0.12.8（发音/图片）、v0.12.12（AI 语境词典）、v0.12.20（词条提示编辑） | 部分实现：单词透镜离线 CEFR 8,276 词 + 维基摘要；无任意词选择查词、无自定义词典包 | 需选词触发查词浮层、词典包解析（Yomitan ZIP 可评估 zip.js BSD-3 / fflate MIT；RDICT/MDX 需独立解析并核验许可）；不内置受版权保护词典 | P3 | 任意选词/双击词可查已内置透镜与已导入词典包；导入 Yomitan ZIP 后离线可查；卸载词典包不影响其他数据；词典解析单测含恶意路径/ZIP 炸弹限制/大小上限；无网络时提示离线 |
| A6 | Release v0.12.20（词汇表 Learning/Mastered、Anki 同步）、v0.12.8（词典音频/跳词性/图片） | 未实现 | 需词汇状态存储 + 导出 Anki（apkg/CSV 均可先做）；音频依赖词典数据/系统 TTS | P4 | 单词可标记 Learning/Mastered 并影响透镜显示；词汇表可按书/等级筛选并导出 CSV/Anki；刷新持久；删除书籍时词汇与书关联策略明确（全局词汇不误删） |
| A7 | README：X-Ray；Release v0.12.26 | 未实现 | 依赖 AI 配置或本地实体抽取；上游也在演进中（v0.12.26 新特性） | P4/P5 | 仅在用户已配置 AI 且主动触发时生成；严格限定在「当前进度之前」的内容（防剧透）；失败/无 Key 有提示；结果缓存可按书清除 |
| A8 | Release v0.12.1/0.12.8/0.12.20（Notion/Readwise/Obsidian/CrossPoint 高亮同步） | 未实现 | 需 OAuth/Token/网络同步设计；避免内置云密钥；优先做标注文件导出而非强绑第三方云 | P5 | 至少实现本地标注导出文件可被第三方工具导入的格式（Markdown/JSON）；任何第三方连接须用户自配、可撤销、失败不丢本地数据 |

### 4.3 书库、搜索与元数据（L）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| L1 | README：Full-Text Search（书内 + across current library shelf）；Release v0.12.1（全库全文模糊/近似词）、v0.11.16（regex/nearby modes） | 部分实现：书内全文搜索可用（v1.3.0 分页模式跳转正常）；书库仅搜元数据 | 缺书库全文索引（跨书正文）、正则/近似词/模糊匹配、结果按章分组、搜索历史；超大书库需增量索引/worker 避免卡 UI | P3 | 书库输入关键词可命中 3 本示例书正文并跳转到书内命中位置；正则模式非法表达式给出可读提示；索引在导入/删除后一致更新；单测搜索纯函数 + Edge E2E + 性能预算（万段文本搜索 <1s） |
| L2 | README：Library Management；Release v0.12.26（多字段优先级排序、拖拽排序、按字段搜索）、v0.12.20（合集 bundle、封面搜索）、v0.12.10（bookshelves、批量标签）、v0.11.16（Recently Read shelf） | 部分实现：导入/删除/搜索/筛选/排序/继续阅读/恢复示例；删除确认 | 缺合集/分组/标签、批量操作、元数据编辑、自定义排序、按字段（作者/系列/页数）搜索、封面搜索/隐藏、最近阅读架、页数统计（非 PDF 书）、独立书库背景、重复检测 | P3 | 可建合集并拖拽排序、批量加标签；刷新/重开持久；删合集不删书；页面无横向溢出；旧书库 UI 回归无损；单测筛选/排序纯函数 + Edge E2E |
| L3 | Release v0.12.1（page counts in book details）、v0.12.16（Pages sort/filter） | 部分实现：PDF 显示总页数；文本书仅字数/约当页数 | 需要 EPUB 分页页数或按引擎估算；与分页模式页数口径说明一致 | P3 | 书详情显示真实/估算页数并标注口径；按页数排序与筛选可用；不同字号下不误导（说明为估算或按当前排版） |
| L4 | Release v0.12.20（import pasted text / Word / RTF）、v0.12.8（Web Imports） | 未实现 | 同 F5/F6 | P3/P4 | 同 F5/F6 |
| L5 | README：OPDS/Calibre Integration；Release v0.12.10（OPDS 有声书流）、v0.11.16（OPDS self link） | 未实现 | 需 OPDS 1/2 Atom/JSON 解析、认证（Basic/自定义 header）与下载入库；Calibre 内容服务器/OPDS 兼容；网络失败提示；不内置目录 | P4 | 添加 OPDS 目录（可指向本地 mock server）→ 浏览分组/搜索/下载 EPUB 入书架；凭据只存本机并可清除；证书错误/超时提示；mock OPDS 服务单测 + Edge E2E；真机网络限制写明 |
| L6 | README：Download / 多平台 | 已实现本地 APK + PWA；无账号/云书架 | 不照搬付费账号/礼品卡/二维码登录 | 不纳入 | — |

### 4.4 翻译、AI 与剪藏（T）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| T1 | README：Translate with DeepL and Yandex；Release v0.12.12（自定义翻译器/提示词库/行内格式）、v0.12.1（译文保留粗体斜体） | 部分实现：OpenAI 兼容多预设 + 单段/整章/缓存/重试/取消，译文纯文本 | 缺 DeepL/Yandex/Azure 直连、提示词库、译文行内格式保留；需各服务 Key 用户自配、注意 CORS 与计费提示 | P3/P4 | 新增服务商预设能在设置中选择并测试连接（用本地 mock 或用户 Key）；译文保留原文粗体/斜体/行内代码（至少不丢格式标记）；无 Key 不发起请求；单测 + mock E2E |
| T2 | README Planned：AI-Powered Summarization（Building）；Release v0.12.20（AI context lookups） | 未实现（已有 AI 配置/翻译引擎可复用） | 章节/全书摘要、就本书提问、AI 查词；需长上下文分块、缓存、取消、防幻觉提示；上游仍 Building，验收以本项目定义为准 | P3 | 在已配置 AI 时生成章节摘要并缓存；未配置时引导而非报错；取消/失败重试可用；清楚标注 AI 生成、不可当成原文；请求仅发往用户配置端点；单测 prompt/分块/E2E mock |
| T3 | Release v0.12.1（注释导出/深链）、v0.12.16（引文卡片）、v0.12.26（QR 分享段落） | 未实现 | 本地渲染引文卡片需 Canvas/HTML-to-image（许可核验）或纯 Canvas 自绘；QR 需 QR 编码库（MIT/BSD 评估）或自绘；不静默上传 | P4 | 选中段落生成带书名/作者/章节的 PNG 卡片并可下载；二维码仅编码用户可复制的文本/本地链接，不联网；Edge E2E 下载/截图校验 |
| T4 | README：Web Page Clipping / Web Novel | 未实现 | 同 F6 | P4 | 同 F6 |

### 4.5 统计、辅助与无障碍（S）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| S1 | README Planned：Advanced Reading Stats（Building）；Release v0.12.20（统计仪表盘）、v0.12.26（月历、阅读速度、跨设备合并/删除书籍统计） | 部分实现：活跃时长/字数/速度/连续天数/时段/热力图/按书明细/导出/重置（既有，强于上游 planned 状态） | 缺月历视图、书籍统计合并（多设备）、按页数统计、更丰富仪表盘；本轮不修改既有统计口径 | P3/P4 | 新增月历与既有统计口径一致（同一 sessions 计算）；单测纯函数与 `docs/qa-report.md` 口径对得上；重置/删除书籍统计行为不破坏既有数据 |
| S2 | README：Visual & Focus Aids（reading ruler、paragraph-by-paragraph reading mode、speed reading）；Release v0.12.26（auto scroll speed）、v0.12.20（straight-line ruler、drag progress slider preview） | 未实现 | 需阅读标尺（可调）、逐段专注、自动滚动/自动翻页、速读（RSVP）；与分页模式/TTS/统计计时冲突需明确（专注/自动滚动仍计活跃时间） | P3/P4 | 标尺覆盖层可开关/调高度不拦截点击；逐段模式点击段落定位且键盘可用；自动滚动速度步进且交互可暂停；速读退出恢复位置；单测状态机 + Edge E2E |
| S3 | README：Accessibility（full keyboard navigation、VoiceOver/TalkBack/NVDA/Orca）；Release v0.12.20（keyboard-only text selection） | 部分实现：基本快捷键/ARIA/Esc/焦点样式；无系统化读屏审计 | 缺全键盘操作覆盖（弹层焦点陷阱/恢复）、键盘扩展选区、页眉/浮层层级语义、对比度检查 | P3 | Axe 类静态审计（若引入先核验许可）或人工清单 0 个严重问题；键盘可完成：打开书→翻页→选择文本→标注→改笔记→删除→返回；读屏标签全量检查；Edge + 390 移动检查 |
| S4 | Release v0.12.20（preview while dragging slider、sticky progress bar with chapter ticks）、v0.12.6（custom shortcuts、mouse shortcuts） | 未实现（已有顶部进度条与页码翻页栏） | 自定义键盘/鼠标快捷键、页码滑条预览、章节刻度进度条；需防与浏览器/系统快捷键冲突 | P3 | 设置页可重绑至少 6 个动作并持久/恢复默认；冲突时提示；滑条拖动显示预览不在中途写进度；单测键位映射 + E2E |

### 4.6 语音、TTS、有声书与跟读（V）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| V1 | README：TTS（multilingual narration even within a single book）；Release v0.12.26（voice favorite/filter/search、background/CarPlay）、v0.12.20（voice preview、per-language default）、v0.12.12（sentence/loop）、v0.11.16（highlight by word/sentence） | 部分实现：系统 TTS（Android 原生 TextToSpeech + Web Speech）、中/英、语速、段落高亮、章末续读；v1.2.0 已发布 | 缺口：书内混合语言按段自动切语种（当前按书籍语言/文本主体）、音色列表/试听/收藏/过滤、每语言默认音色、逐词/逐句高亮、A-B 循环、睡眠定时、后台/锁屏继续播放（需 Android Foreground Service）、车机/Now Playing；离线音色/在线 TTS 属平台/第三方，不默认联网 | P3（音色列表/定时/逐句/混合语种）/P4（后台与车机） | 中文/英文段混排时逐块选择正确 lang 并能在 mock speech 与本地 TTS 单测验证；音色列表过滤/收藏刷新持久；A-B 循环与睡眠定时单测 + Edge mock；Android 后台播放需真机复核并写明限制 |
| V2 | README：Audiobook Support；Release v0.12.10（Audiobookshelf 离线）、v0.12.6（流式、播客、与 EPUB 配对）、v0.12.16（网页端可播） | 未实现 | 需本地音频文件导入（Android 文件选择 + IndexedDB 或原生存储；大文件需分块/原生 URL）、音频播放器（HTMLAudio + 原生桥）、章节识别（M4B/MP3 ID3）、睡眠定时、后台播放；Audiobookshelf 需网络/凭据用户自配 | P4/P5 | 导入本地 M4B/MP3：显示章节、续播位置、播放/暂停/倍速/定时；刷新保持位置；与 EPUB 配对时按章节/时间映射高亮；大文件内存限制写明；单测 + Edge mock speech/audio（真实音频解码在 Edge 中验证） |
| V3 | README：Read-Along Narration（EPUB3 Media Overlays、本地音频配对 MP3/M4A/M4B）；Release v0.12.1（自带音频同步、章末睡眠定时） | 未实现 | 需解析 EPUB3 Media Overlays SMIL（文本-音频映射）、本地音频配对；这是格式解析 + 音频播放的组合工程，依赖 V2 与 EPUB 解析扩展；不能照搬 foliate-js 的 AGPL 应用逻辑；若复用 foliate-js（MIT）需核验其许可证与归属 | P5 | 带 Media Overlays 的 EPUB 能播放并按 SMIL 高亮当前文本；本地配对音频时可拖动/点击段落跳转音频；不支持的 EPUB 给出说明；fixture 单测 + Edge E2E + 许可记录 |

### 4.7 同步与生态集成（Y）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| Y1 | README：Sync across Platforms；Release v0.12.26（自定义字体同步、设备管理、免费 3 设备）、v0.12.8（可选是否用 Readest Cloud）、v0.12.16（删除书不同步回来） | 部分实现：本地 IndexedDB；仅 JSON 导出（无导入 UI/无同步） | 缺口まず备份 zip 导出/导入（含正文字节、设置、进度、新旧标注、选区标注、PDF 字节、会话），再可选 WebDAV（自建/用户自配）增量同步；不改用需账号的专有云；同步合并策略（Last-write-wins + 删除 tombstone）需单测 | P3（备份 zip 导入导出）/P4（WebDAV 可选同步） | 导出 zip 含全部数据（PDF 字节/选区标注/旧批注/书签/会话/设置脱敏），导入到清空后的库可完整恢复，旧版本备份（无 selectionAnnotations）导入不报错；单测往返 + Edge 导入导出 E2E；WebDAV 用本地 mock 服务验证双向同步与冲突/删除 |
| Y2 | README：Sync with Koreader；Release v0.12.10/0.12.16/0.12.26（KOReader 进度/标注同步、后台同步、删除保持删除）、v0.12.20（Grimmory/Obsidian/CrossPoint 2.0） | 未实现 | 需 KOSync 协议（用户自备 KOReader Sync 服务 URL）与凭据本机存储；需防 SSRF/非 KOReader 服务 URL 校验；不做自动后台同步除非用户开启 | P4 | 配置自建/本地 mock KOSync 服务后可上传/拉取进度（页码/百分比映射到章节+块锚点）与标注；服务器 URL 校验拒绝非 http(s)/恶意地址；冲突给出可读提示；单测 + mock E2E |
| Y3 | Release v0.12.26（WebDAV/S3/Google Drive/OneDrive/iCloud 同步）、v0.12.1（iCloud/BookOrbit）、v0.12.8（Notion/ReadEra 导入）、v0.12.12（Pagebound/Hardcover/CrossPoint）、v0.12.6（Nearby BookDrop） | 未实现 | 第三方云 OAuth/凭据与隐私合规复杂，且上游部分为付费/闭源服务依赖；不内置密钥；仅在用户明确配置时启用 | P5（按需） | 任一新增集成必须：默认关闭、凭据仅存本机且可清除、导出数据不含凭据、网络失败不丢本地数据、有 mock/沙箱验证与许可/隐私说明；未实现前不得在界面或文档宣称支持 |
| Y4 | README：Handwriting / Sync 等 Planned 或云扩展 | 未实现 | 不承诺时间表 | 长期 | 同上原则 |

### 4.8 平台原生与其他（P）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| P1 | README：File Association / Open With；Release v0.11.16/v0.12.6（Open with 导入默认） | 未实现 | 同 F7 | P4 | 同 F7 |
| P2 | Release v0.12.26（Android 手写笔手势翻页）、v0.12.12（Android 主屏小组件、e-ink 刷新）、v0.12.10（页码翻页动画）、v0.12.16（Android 链接 APK） | 未实现 | 需原生 Android 插件/kotlin/java 代码 + Capacitor；小组件需原生 RemoteViews；无模拟器/真机时只能静态校验，必须写明限制 | P5 | 静态编译 + dexdump/Manifest 断言 + 真机验证清单（无真机则标未验证，不称已可用） |
| P3 | Release v0.12.26（二维码登录/礼品卡/订阅）、v0.11.16（Google Drive 付费高级同步）等账号/商业化功能 | 不适用 | 与本地优先定位冲突；不做付费账号/订阅系统 | 不纳入 | — |
| P4 | README：多平台 Tauri（macOS/Windows/Linux/iOS/Web/Android）；本项目为 Capacitor Android + PWA | 部分实现：Android + PWA | 不移植 Tauri 桌面壳（无 Rust 工具链且不是当前目标）；优先保证 Android/PWA 全功能对等，桌面 Web 作为主要验收环境 | 长期 | 每个功能在 Edge 桌面 + 390 移动 + Android WebView 约束内验收；平台特有功能列出限制 |
| P5 | README 多语言（locales 覆盖率截图）、docs/i18n.md | 未实现（界面中文） | 如需国际化，自建 i18n key 提取与翻译流程，不复制上游翻译文案（AGPL/文案版权）； | P5 | 至少抽取中/英两套界面字符串并持久化语言偏好；溢出/截断在 390 宽检查；不复制上游 locale 文件 |

---

## 5. 阶段顺序与迭代安排

> 排序原则：先补齐与现有架构贴近、可离线验证、数据模型收益大的能力；网络/账号/原生强依赖项后置，避免把未验证能力带入发布包。每个阶段都应保持：`tsc`、`vitest`、`vite build`、真实 Edge QA、PWA 校验与（发布时）Android 签名包核验全绿；不改变现有许可证。

### P2.5 · v1.3.0（本轮在研交付，收尾中）
- 已完成实现（待最终 E2E/APK 验收记录）：文本 scroll/page 分页（单/双列、重排、键盘/音量键/点击区/轻扫、锚点恢复）；选区高亮/笔记（4 色、上下文、跨块、触屏、编辑/删除、DB v3 独立 store、导出、级联删除、旧数据保留）；版本号单一来源（Sidebar/Settings/Android `versionName` 均读 `package.json`）。
- 本轮不做：其余下列 backlog 项目；不发布到 GitHub（本地交付）。

### P3 · v1.4「标注工作台、词典与书库检索」
顺序与依赖：
1. **A1/A2 标注中心与导出导入**（依赖已完成的 DB v3）：选区标注接入标注列表/筛选/跳转/删除；备份 zip 导出/导入（Y1 第一步）；即时标注模式开关；导出含 quote/context。
2. **F5 粘贴文本与 DOCX/RTF**（独立解析器；复用 fflate/JSZip 需先核验许可）；**L1 书库全文搜索**（先对已加载书建立分块倒排索引 + 正则/近似词；预算：1 万段 <1s，不阻塞 UI）。
3. **A5 任意词查词 + Yomitan ZIP 词典导入**（zip.js BSD-3 或 fflate MIT 核验 + `THIRD_PARTY_NOTICES.md`；词典解析上线前补 ZIP 炸弹/路径穿越测试）；**V1 TTS 增强**（多语种逐块切换、音色列表/试听/收藏、逐句高亮、A-B 循环、定时停止；后台播放留待 P4 原生）。
4. **L2/L3 书库管理**（合集/标签/批量/元数据编辑/拖拽排序/页数口径）；**T1 翻译器扩展 + T2 章节摘要**（复用现有 AI 配置，mock + 用户 Key 测试）；**S4 自定义快捷键与进度预览**。
5. **S3 无障碍审计与键盘选区**、**S1 统计月历**、**T3 引文卡片（先纯 Canvas 自绘，QR 库另评估）**。

### P4 · v1.5「重型格式、阅读辅助、音频与可选同步」
- **F1 MOBI/KF8(AZW3)**：先做解析 spike + 许可评审（候选 foliate-js MIT 或独立解析器），再接入统计/翻译/搜索/分页。
- **S2 阅读辅助**：阅读标尺、逐段专注、自动滚动/自动翻页、速读（RSVP）。
- **F4 PDF 文本层/选区/跨页**：基于 PDF.js 既有 Apache-2.0 依赖；扫描 PDF 明确不做 OCR。
- **F8 平行阅读**；**F6/T4 网页剪藏（用户主动触发）**；**L5 OPDS/Calibre**（mock server 先行）。
- **Y1 WebDAV 备份同步（可选）**、**Y2 KOSync（可选、仅用户自配服务器）**。
- **V2 有声书**、**V3 Read-Along**：音频播放/原生存储/Media Overlays；P4/P5 原生后台播放与车机能力视真机条件推进。
- **P1/F7 Android 文件关联**；**A6 词汇表/Anki 导出**；**S1 统计增强**。

### P5 · 长期/按需
- A3 手写/公式、A4 全局笔记、A7 X-Ray、A8 第三方标注生态、V2 流式 Audiobookshelf、Y3 第三方云同步（OAuth/付费服务，逐个评审）、P2 主屏小组件/手写笔/墨水屏、P5 国际化。上游仍为 Planned 的能力（AI 摘要、手写等）以本项目验收定义为准，不因上游标签宣称完成。

---

## 6. 共同风险与约束清单

1. **AGPL 污染风险**：禁止直接复制 Readest 源码/资源/翻译；新增依赖必须核验 LICENSE 与传递依赖，优先 MIT/BSD/Apache-2.0；PDF.js（Apache-2.0）与 highlight.js（BSD-3-Clause）继续保留 NOTICE。
2. **数据迁移风险**：DB 版本升级必须提供 v(N-1)→v(N) 的升级测试（已覆盖 v2→v3），旧 `annotations` 与书签不可回退；导入/导出必须双向兼容旧备份（缺失新字段时给默认值）。
3. **长文本/大文件性能**：分页依赖多栏布局，超长章节需分块/降级（当前以 `break-inside: avoid` + 块级分页控制）；书库全文索引、有声书大文件需分块/Worker/流式；每项设性能预算与降级方案。
4. **安全**：文本选择/标注不走 `innerHTML` 拼接；导入的备份/词典/OPDS/剪藏内容按不可信输入处理（白名单 schema、路径清洗、大小上限、超时）；不静默联网、不内置云密钥。
5. **平台限制**：本机无 Android 真机/模拟器；原生 TTS/音频后台/小组件/文件关联/同步等只能静态核验，文档必须如实写明「未真机验证」。浏览器 TTS 自动化使用 mock，不代表真实发声。
6. **上游不确定性**：Readest 迭代频繁且含付费/云服务；本文依据 v0.12.26 的 README/Release 摘要，实施前复核官方文档（`https://readest.com/docs`）与最新 Release，避免把上游已变更/已移除的功能当作固定需求。

---

## 7. 变更记录

- 2026-12-29：按上游 v0.12.26（2026-11-26）README/Release Highlights 与官方文档目录重写；补充 v1.3.0 工作区状态（分页与选区标注）；新增逐项验收定义、阶段顺序、AGPL 说明与风险清单。
