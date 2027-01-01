# Readest 全功能对标与差距 Backlog

> **调研对象**：[readest/readest](https://github.com/readest/readest)（许可证 **AGPL-3.0**；GitHub API 观测：`pushed_at 2026-12-29T15:09:40Z`、约 27,914 stars、仓库约 634 MB；最新 Release **v0.12.26**，发布于 `2026-11-26T18:33:38Z`）。
> **调研日期**：2026-12-29（所有 URL 均为当日访问；2026-12-31 按 v1.8.0 交付更新状态；上游功能迭代很快，实施前需按最新 Release/文档复核）。
> **对标基线**：Read I.N.G `1.8.0`（交互修复切片：移动底部导航 4 项同一行、书库全文搜索 CJK/IME 组合输入即时更新与旧查询取消、可见功能说明文案精简；**D/E/F 仅完成评估与 handoff，未实现**；上一基线 `1.7.0` L1 核心切片：书库离线全文搜索；`1.6.0` F5 粘贴文本 + DOCX/RTF；`1.5.0` 标注中心/完整本地 ZIP 备份/生词本/预翻译）。本文只把**当前仓库中真实存在并经验证**的能力标为「已实现」，其余一律「部分实现 / 未实现」。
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

状态口径：**已实现**＝代码存在且有本地单测/真实浏览器 QA 证据；**部分实现**＝已有可用子集但明确缺项；**未实现**＝无可用实现。基线为 v1.10.0 工作区（在 v1.9.0 之上交付无 DRM MOBI 6 导入：原创 PalmDB/MOBI 6/EXTH/NCX/PalmDOC 解析、原始字节备份往返、DRM/KF8 明确拒绝与安全夹具；**KF8/AZW3 与 HUFF/CDIC 仍不支持**；未真机验证项单独标注）。

| 领域 | 已实现 | 部分实现 | 未实现（上游已有或已计划） |
| --- | --- | --- | --- |
| 文件格式 / 导入 | EPUB、TXT（UTF-8/UTF-16/GBK/GB18030/Big5 回退）、Markdown、HTML（静态导入）、FB2、CBZ（≤200 页/≤80 MiB）、PDF（PDF.js 单页 canvas，无文本层）、**v1.6.0 粘贴文本 + DOCX（OOXML 段落/标题/列表/粗斜体下划线/换行/表格/核心属性）+ RTF（分组/Unicode/代码页/标题/列表/粗斜体下划线，跳过字体表/图片/域指令）**、**v1.10.0 无 DRM MOBI 6（PalmDOC 压缩 1/2、UTF-8/Windows-1252/GBK/Big5、EXTH 元数据、NCX/标题切章、白名单内嵌位图、封面；原始字节入 bookFiles/备份往返）** | HTML 仅本地静态导入；DOCX/RTF 不导入图片（DOCX 忽略页眉页脚/批注/修订删除内容；RTF 不导入表格/图片/嵌入对象）；粘贴文本以 TXT 入库；MOBI 不支持 DRM、KF8/AZW3（version≥8）、HUFF/CDIC（17480）、字体/音视频/远程资源 | KF8/AZW3、固定版式 EPUB/DRM、PDF 文本选择/搜索/多页双栏、扫描 PDF OCR、网页剪藏/网页小说导入 |
| 阅读模式 / 版式 | 上下滚动；v1.3.0 左右翻页（单/双列自动、按容器/字号/字体/间距/字体加载重排、键盘/点击区/音量键/轻扫、锚点段落恢复）；8 字体、字重、字号、行距、段距、字距、缩进、对齐、版心、3 主题 | 双列阈值/版心为固定公式；翻页无纸页/卷曲动画；PDF 单页仅按钮缩放/适应宽度 | 自定义主题色/背景纹理、独立书库主题、e-ink 模式、忽略出版商字体、对话高亮、页眉页脚自定义、自动滚动/自动翻页、翻页手势/纸页动画、分栏间距设置、RTL/漫画页序、并排阅读双书、PDF 捏合缩放/对比度/跨页双栏 |
| 搜索 | 书内全文搜索（跨章节、最多 100 条、命中高亮/跳转）；书库按书名/作者/简介搜索；**v1.7.0 书库离线全文搜索（L1 核心：书目/全文切换、中英文跨书、命中摘要 `<mark>` 高亮、滚动/分页准确跳到原段、导入/删除/还原一致、无文本层 PDF 跳过并提示、全库 100/每本 20 上限、防抖 + AbortSignal 中止旧查询、分块让出主线程）** | 搜索仅普通字面子串（书内与书库一致）；索引为按 `chapters` 懒构建的内存小写缓存，非持久化倒排/Worker；不支持跨段整句 | 正则/近似词/模糊匹配、按章分组浏览、搜索历史、持久化倒排索引/Worker、PDF 文本层搜索 |
| 标注 / 笔记 | 旧版整段划线/笔记/书签；v1.3.0 任意选区标注（4 色、上下文笔记、编辑/删除、锚点、跨块、触屏）；**v1.5.0 标注中心**统一查阅选区/旧高亮/旧笔记/书签，按类型/书/颜色/关键词筛选、定位原文、编辑/删除；Markdown/CSV 可读导出；每段三按钮移除，整段操作迁入选区浮层 | 仍缺全屏 linked-writing Notebook、即时标注模式、工具栏自定义、跨页扩选、引文卡片/二维码/手写；无标注导入文件（整库 ZIP 备份可恢复） | Notebook 写作工作区（as-you-type 保存、笔记互链）、即时标注/双指/长按即时高亮、复制标注深链、公式/手写/笔输入、跨页扩选、全局重复文本笔记、朗读/单词高亮与标注样式统一、引文卡片、按样式导出、Readwise/Notion/Obsidian/CrossPoint 同步、Anki 卡片 |
| 词典 / 词汇 / 学习 | 英文单词透镜离线 CEFR 8,276 词（中文释义/音标/例句，A1–C2）、维基摘要；**v1.5.0 离线多语言词汇候选聚合**（Word Lens CEFR + 项目原创基础词表 + 本机生词本）、选区浮层收藏生词；**持久生词本（DB v5）**：词/释义/语言/原句上下文/来源/书章/日期/状态（新学/学习中/已掌握）、筛选/编辑/导出 MD·CSV/删书级联/旧库迁移；入选词可无释义保存，不默认联网；**v1.9.0** 新增 `read-ing-dictionary-v1` 本地 JSON 词典包导入（许可/来源/归属必填并展示、≤2 MiB、必填校验/重复拒绝，存 settings 独立 key、DB 仍 v5、可选备份 `data/dictionaries.json`）、候选合并顺序 生词本 > 内置可核源 > 导入包、「仅看无释义」筛选、离线补释义；生词编辑弹窗**显式单次 AI 补释义**（费用确认、仅发送单词/语言/上下文、取消/手动重试、候选不自动覆盖既有释义、可选缓存字段 `aiDefinition/aiDefinitionModel/aiDefinitionAt`、可手工编辑保存） | 仍缺 Yomitan/RDICT/MDX ZIP 词典包、词典发音/图片、独立全局 AI 语境词典、停靠 Notebook；多语言词表为小型原创基础词表，不声称完整词典；未内置新第三方词典数据 | Yomitan ZIP 词典包解析与恶意 ZIP 夹具、词典弹窗字号/发音/图片、独立全局 AI 语境词典、词典停靠 Notebook、Anki 同步、别名/屈折/派生词管理、体积更大的许可兼容词典数据源评估 |
| 翻译 / AI / 剪藏 | OpenAI 兼容多预设（DeepSeek/OpenAI/通义/Kimi/GLM/硅基流动/OpenRouter/Ollama/Command Code/自定义）、单段流式、整章翻译、缓存、取消/重试、多目标语言；**v1.5.0 选区多目标语言翻译**（复用同一端点）；**有界前向预翻译**（按字符：默认 600/上限 5000，手动确认/费用提示，暂停/取消/重试退避，按模型 token 预算分批 + ID 齐全唯一顺序校验 + 失败回退逐段，缓存）；**v1.9.0 AI 问书（书内局部 RAG）**：当前章/整本书本地字面检索（≤6 段/4,000 字符）、无命中 0 请求、显式勾选费用确认后单次发送、仅问题+摘录最小请求、数据边界防提示注入、[S#] 引用校验与可点击跨章跳转、取消/失败手动重试、换书/换范围/改配置取消、对话仅内存；导出移除 API Key | 仅 OpenAI Chat Completions 协议；问书为非流式 JSON、字面检索（非向量/语义）、对话不持久化；预翻译以字符窗口而非页/整书队列；长范围需用户显式启动；无真实模型质量评估（自动化仅本地 mock） | DeepL / Yandex / Azure 等原生翻译器、提示词库、译文保留行内格式、AI 对话持久化/章节摘要/全书摘要（上游仍 Building）、X-Ray、网页剪藏（From Browser / Web Novel）、引文卡片/二维码 |
| 书库管理 | 导入/删除/搜索/筛选/排序/继续阅读/恢复示例；删除确认；数据导出 | 列表搜索只覆盖元数据 | 书架合集/分组/标签、自定义拖拽排序、多字段优先级排序、按页数/系列等排序筛选、元数据编辑、批量操作、最近阅读架、按字段搜索、封面在线搜索/隐藏封面、原地阅读、书库与阅读器独立背景、导入页数统计、重复检测、二维码登录/礼品卡等账号功能（不打算照搬） |
| OPDS / Calibre | 无 | 无 | OPDS 目录浏览/搜索/分组/下载入库、Calibre 书库集成、Audiobookshelf/BookOrbit 集成、Calibre/CrossPoint 插件 |
| TTS / 朗读 | 系统 TTS（Android 原生 TextToSpeech 插件 + Web Speech）：播放/暂停/继续/停止、0.75×–2×、中/英文、段落高亮、章末续读、离开停止、无语音/仅在线音色提示 | 仅中文/英文；仅段落级高亮；无音色列表/选择 | 多语种与混合书内语言切换、音色列表/试听/收藏/过滤、每语言默认音色、逐词/逐句高亮粒度、A-B 循环、定时停止、桌面 Now Playing/Android Auto/CarPlay/后台播放、离线音色下载、Premium 在线音色与 OpenAI 兼容语音服务、歌词式视图、Edge 语音、跳过括号朗读、朗读时禁用音量翻页冲突 |
| 有声书 / 跟读 | 无 | 无 | 本地音频导入与播放（MP3/M4A/M4B）、有声书配对（EPUB+音频）、EPUB3 Media Overlays 定时高亮、Audiobookshelf/BookOrbit 流式与离线下载、睡眠定时（章末停止）、跟读定位 |
| 同步 / 生态 | 本地 IndexedDB；JSON 导出（脱敏）；**v1.5.0 完整本地 ZIP 备份/导入**（**v1.6.0 扩展至 EPUB/TXT/MD/HTML/FB2/CBZ/DOCX/RTF 原始字节 + PDF 字节**）：书籍/进度/会话/脱敏设置/旧 annotations/选区标注/书签/译文/生词本；manifest schema+相对路径+大小+SHA-256；路径穿越/重复条目/伪造大小/解压上限/压缩炸弹/哈希/引用完整性校验；事务写入；合并不覆盖现有书/数据，清空还原需显式确认；旧 JSON 合并兼容 | 无云端/WebDAV/KOSync 同步；无备份加密（本地文件由用户自行保管） | Readest Cloud/账号、WebDAV、Google Drive、OneDrive、iCloud、S3 自定义字体/主题同步、设备管理/登出、KOSync/KOReader 同步、CrossPoint、Notion/Readwise/Obsidian/Grimmory/BookOrbit/Hardcover/Pagebound、跨设备统计合并与冲突合并 |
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
| F1 | README：Multi-Format（EPUB/PDF/MOBI/KF8(AZW3)/FB2/CBZ/TXT/HTML/MD） | 已实现 EPUB/TXT/MD/HTML/FB2/CBZ/PDF/DOCX/RTF；**v1.10.0（部分实现）无 DRM MOBI 6**：PalmDOC 1/2、编码、EXTH、NCX/标题切章、封面与内嵌白名单位图、原始字节 bookFiles + 备份往返、阅读/搜索/进度、DRM/KF8/损坏拒绝 | **KF8/AZW3（version≥8）未支持**（明确拒绝，不宣称支持）；**HUFF/CDIC（17480）未支持**（明确拒绝）；不支持 DRM/字体/音视频/远程资源；无 DRM 绕过；foliate-js 1.0.1 MIT 仅审计未捆绑（`mobi.js` 已核源/许可/依赖） | P4 | MOBI 切片已验收：原创 PalmDOC/UTF-8/NCX/插图/Windows-1252 夹具 + 真实 Gutenberg MOBI 6 解析验证；DRM/损坏/越界/炸弹/KF8 全部拒绝且书库不变；原始字节备份往返一致；单测 + Edge QA + PWA/E2E/APK 核对；KF8/AZW3 待后续独立切片 |
| F2 | README：Scroll/Page View Modes；Release v0.12.26「Page turns are faster…two-page mode keeps spreads together」 | v1.3.0 已实现文本 scroll/page（单双列自动、重排、键盘/点击区/音量/轻扫、页码恢复）；PDF 仍固定单页 | 缺页眉页脚自定义、翻页动画（paper curl/Page Flip）、页脚进度条/章节刻度、双页跨页对齐策略设置、自动翻页/滚动 | P3/P4 | 现有分页验收保持通过；新增「纸页动画」开关时默认不影响性能：切换后翻页帧率不卡顿；双页模式跨页内容按整跨显示；均需 Edge 桌面 + 390 移动截图与断言 |
| F3 | README：Customize Font and Layout；Release v0.12.20「ignore publisher fonts…dialogue highlighting…column gap」；v0.12.8「separate theme modes and colors / e-ink」 | 部分实现：8 字体/字重/字号/行距/段距/字距/缩进/对齐/版心/3 主题 | 缺自定义主题色与背景纹理、书库/阅读器独立主题、e-ink、忽略出版商字体、对话高亮、分栏间距可调、自定义字体导入（含 OFL/许可校验） | P3 | 设置项均有 `data-*` 钩子；PDF 除外，文本书切换任一主题/字体/分栏间距后分页重排且锚点段落仍在当前页；主题配置刷新后持久；单测覆盖默认值/钳制/旧数据迁移 |
| F4 | README：PDF 支持；Release v0.12.26（PDF 并排与拖拽分隔）、v0.12.16（隐藏 PDF 目录缩略图）、v0.12.12（主题混合/缩略图/扫描 PDF 选区）、v0.12.10（翻页动画） | 部分实现：PDF.js 单页 canvas，翻页/页码/缩放（50–300%）/适应宽度/进度/音量键；加密提示、无解密 | 缺 PDF 文本层选区/复制/高亮、跨页选择、扫描 PDF 选区、缩略图目录、对比度/主题混合、捏合缩放/平移、并排 PDF、翻页动画、表单/注释 | P4（高优先扫描/文本层需先评估 PDF.js text layer 许可/性能） | 含文本层 PDF 可选词/句、复制；扫描 PDF 不声称可搜索 OCR；并排 PDF 可拖拽分隔且内存上限有提示；单测/真实 PDF fixture/Edge + 移动端验证 + APK 资源核对 |
| F5 | Release v0.12.10（HTML 文件作为书）、v0.12.20（粘贴文本、Word/RTF 导入） | **已实现（v1.6.0）**：书库「粘贴文本」弹窗（标题/作者可选，正文必填，自动按章节标题分章，本地入库为 TXT 且原文写入 `bookFiles`）；**DOCX**（复用既有 MIT JSZip，自写 OOXML 解析：段落/Heading 1–6 与 outlineLvl 切章/列表/粗斜体下划线/换行/表格/核心属性；路径穿越/重复条目/大小/压缩比 ZIP 校验）；**RTF**（自写单遍解析：分组、`\uN` Unicode 含负值代理对、`\'hh` 与 `\ansicpg` 代码页、标题/列表/粗斜体下划线、跳过字体表/图片/域指令）；ZIP 完整备份纳入 docx/rtf 原始字节；无新增第三方依赖（JSZip 为既有依赖，已记入 THIRD_PARTY_NOTICES） | DOCX/RTF 暂不导入图片（DOCX 还忽略页眉页脚/批注/修订删除；RTF 不导入表格/嵌入对象）；不支持旧版 `.doc` / 加密 DOCX，给出可读错误 | 加密 DOCX/旧 `.doc` 支持（需额外解析方案与许可核验）；图片与富媒体导入 | P3（已完成） | 粘贴 2 万字文本生成可读书并持久；导入含标题/粗体/列表/表格的 DOCX；RTF 段落/Unicode/代码页；不支持/损坏/恶意 ZIP 提示且不改书库；单测解析/安全/备份 + Edge E2E（`scripts/qa-v160.mjs`）|
| F6 | README：Web Page Clipping / From Web Browser / Web Novel；Release v0.12.6、v0.12.8 | 未实现 | 浏览器 CORS/登录态限制；需用户主动触发的 URL 拉取或浏览器扩展/Share 目标；不静默联网、不内置代理；需 Readability 类正文提取库（许可证核验） | P4 | 用户输入 URL 后明确提示将联网，可取消；正文/标题/图片入库并可读；失败/CORS 有可读提示；不在后台自行抓取；提供本地 HTML 粘贴作为离线替代 |
| F7 | README：File Association and Open With；Release v0.12.6（Nearby BookDrop）、v0.12.26 等 | 未实现 | Android Manifest intent-filter / 分享接收；PWA File Handling API 仅 Chromium 桌面支持有限 | P4 | Android 静态校验 Manifest intent-filter（EPUB/PDF/TXT 等）与 aapt2 badging；Web 端 share_target/file_handlers 不破坏 SW 校验；真机限制如实记录 |
| F8 | README：Parallel Read；Release v0.12.26 PDF 并排 | 未实现 | 需双阅读器实例（各含分页/进度/TTS 冲突）；平板/桌面横屏 | P4 | 桌面 ≥1024 宽可开启双书分屏；两书独立翻页/主题/进度；刷新恢复；390 宽禁用并提示；E2E 断言两栏几何与独立页码 |

### 4.2 标注、Notebook、词典与词汇（A）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| A1 | README：Annotations and Highlighting（instant mode）；Release v0.12.20（highlight toolbar）、v0.12.12（全局重复文本笔记、导出上下文句）、v0.12.26（自定义标注工具栏、按颜色/样式导出） | **已实现核心子集（v1.5.0）**：选区 4 色高亮/笔记、旧整段批注/书签、标注中心筛选（类型/书/颜色/关键词）、定位/编辑/删除、Markdown/CSV 按颜色导出（含 quote/context/笔记/章节）与 JSON 导出；阅读器已移除每段下方三钮，整段划线/整段笔记/翻译/复制/生词/多语翻译统一到选区浮层；删书级联 | 缺即时标注模式、选区浮层按钮自定义排序、全局重复文本笔记、引文卡片/二维码、标注文件独立导入 | P4 | 新增即时模式在触屏长按/鼠标双击后落高亮且可撤销；浮层按钮顺序可配置并跨书生效；引文卡片异步生成不阻塞；现有标注中心/导出/旧标注回归保持通过 |
| A2 | README：Notebook（docs/designs/notebook-linked-writing-workspace.md 存在）；Release v0.12.6（全屏写作工作区，as-you-type 保存，笔记回链段落）、v0.12.26（词典可停靠 Notebook） | **部分实现（v1.5.0）**：标注中心统一列出选区/旧高亮/旧笔记/书签，可按书/类型/颜色/关键词筛选，定位、编辑、删除；生词本视图支持状态/语言/关键词筛选与导出 | 缺全屏写作工作区、笔记互链、as-you-type 独立笔记模型、词典停靠 Notebook | P4/P5 | 独立笔记模型与互链可编辑、防抖保存、刷新不丢；现有标注中心/生词本与旧表回归保持通过；写作为可选入口不替换阅读布局 |
| A3 | Release v0.12.1（标注导入/导出文件、公式）、v0.12.16（手写/绘图、引文卡片）、v0.12.20（Anki/词汇同步）、v0.12.26（Anki 富卡片） | 未实现 | 手写/公式需 canvas/KaTeX/MathJax 类库许可评估；引文卡片需本地渲染导出图片；标注导入需严格 schema 校验与白名单字段 | P4（手写为低优先/长期） | 手写仅平板/触控笔启用，导出/导入保留 strokes 坐标与缩放；公式笔记可编辑渲染；标注文件导入拒绝非法字段且不破坏现有 DB |
| A4 | Release v0.12.12（global note）、v0.12.20（dialogue highlighting）等 | 未实现 | 依赖 A1/A2 锚点模型与全书文本索引 | P4 | 全局笔记在每次出现处渲染且不会重复嵌套；删除任一处后其余保留；仅作用于完全匹配文本且有单测覆盖 |
| A5 | README：Dictionary/Wikipedia Lookup（built-in sources、Yomitan ZIP/RDICT、Custom Dictionaries）；Release v0.12.6（Yomitan）、v0.12.8（发音/图片）、v0.12.12（AI 语境词典）、v0.12.20（词条提示编辑） | **部分实现（v1.5.0 + v1.9.0）**：Word Lens CEFR 8,276 词 + 维基摘要保留；离线多语言词汇候选聚合（Word Lens/CEFR + 项目原创多语言基础词表 + 本机生词本）；**v1.9.0** 新增 `read-ing-dictionary-v1` JSON 词典包导入（许可/来源/归属必填、2 MiB/条目/重复校验、界面展示来源与移除）并纳入离线候选（生词本 > 内置 > 导入包）；生词编辑弹窗显式单次 AI 补释义（不自动覆盖、可编辑）；未新增第三方词典数据 | 缺 Yomitan ZIP/RDICT/MDX 词典包导入、任意词选区即查的独立面板、发音/图片、独立全局 AI 语境词典；多语言词表仅项目原创小型基础词表 | P4 | 导入 Yomitan ZIP 后离线可查且拒绝路径穿越/ZIP 炸弹；词典包卸载不影响其他数据；每个新数据源在 THIRD_PARTY_NOTICES 有 LICENSE/来源核验；现有 CEFR 与生词本回归通过（v1.9.0 已交付 JSON 包导入与单次 AI 释义，Yomitan ZIP 仍待补） |
| A6 | Release v0.12.20（词汇表 Learning/Mastered、Anki 同步）、v0.12.8（词典音频/跳词性/图片） | **已实现核心（v1.5.0 + v1.9.0）**：持久生词本（DB v5，`vocabulary` store）：词、释义、语言、原句/上下文、来源、书/章、日期、学习状态（新学/学习中/已掌握）；选区浮层一键收藏（无释义可存，不联网）；词表筛选/状态调整/编辑/删除/Markdown·CSV 导出；**v1.9.0** 新增「仅看无释义」、离线/单次 AI 补释义、可选手工保存与 `aiDefinition` 缓存字段（备份/旧 JSON 兼容）；删书级联、旧库 v4→v5 迁移；完整 ZIP 备份包含生词本且脱敏 | 缺 Anki 同步/apkg 导出；无词典音频/图片；无独立全局词汇文件导入 | P4/P5 | 导出 Anki 兼容 CSV/TSV 并在 Anki 导入验证字段映射；生词本现有视图/备份/级联/迁移回归通过；任何同步须用户显式配置 |
| A7 | README：X-Ray；Release v0.12.26 | 未实现 | 依赖 AI 配置或本地实体抽取；上游也在演进中（v0.12.26 新特性） | P4/P5 | 仅在用户已配置 AI 且主动触发时生成；严格限定在「当前进度之前」的内容（防剧透）；失败/无 Key 有提示；结果缓存可按书清除 |
| A8 | Release v0.12.1/0.12.8/0.12.20（Notion/Readwise/Obsidian/CrossPoint 高亮同步） | 未实现 | 需 OAuth/Token/网络同步设计；避免内置云密钥；优先做标注文件导出而非强绑第三方云 | P5 | 至少实现本地标注导出文件可被第三方工具导入的格式（Markdown/JSON）；任何第三方连接须用户自配、可撤销、失败不丢本地数据 |

### 4.3 书库、搜索与元数据（L）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| L1 | README：Full-Text Search（书内 + across current library shelf）；Release v0.12.1（全库全文模糊/近似词）、v0.11.16（regex/nearby modes） | **已实现核心（v1.7.0；v1.8.0 修复 IME）**：书库「书目 / 全文」清晰切换；**v1.8.0 组合输入期间输入框即时更新，`compositionend` 通过 `searchCommit` 跳过防抖立即搜索最终值，旧查询 cleanup 立即取消并隐藏旧结果**；离线跨书中英文全文搜索（字面子串，与书内搜索同一规则）、按书分组、命中摘要 `<mark>` 高亮、点击经 `?chapter=&block=` 在滚动/分页布局精确跳到原段并闪亮；直接读取既有 `books.chapters`（DB 仍 v5、无迁移、无联网），导入/删除/恢复示例书后自动一致；无文本层 PDF 跳过并在入口/空态/结果明确提示；全库最多 100 条/每本最多 20 条并提示截断；140ms 防抖 + `AbortController` 中止旧查询，每 160 段让出主线程；实测 4 本 / 10,104 段 / 952,362 字符（含 10,000 段大型 TXT）全量扫描纯耗时 4.6ms、输入到渲染 300ms，万段单测冷查询约 4–11ms | 仍缺正则/近似/模糊匹配、搜索历史、按章分组折叠、持久化倒排/Worker；PDF 无文本层不可搜（仅提示跳过）；旧查询中止在单测确定性覆盖（预中止与扫描中 onChunk 中止）+ v1.8.0 新增 `core-library-search-ui` 防抖/取消单测 + Edge 快速切换验证；IME 仅 Chromium CDP 合成 composition，真实系统输入法/Android 真机未验证 | P3/P4 | 核心验收已满足（v1.7.0：单测 17 项 + Edge `qa-v170` 8 步/39 断言；v1.8.0：`qa-v180` 6 步/21 断言 + 3 项 UI 单测）；后续增项：正则模式（非法表达式可读提示）、近似/模糊匹配、搜索历史、十万段级持久化索引/Worker |
| L2 | README：Library Management；Release v0.12.26（多字段优先级排序、拖拽排序、按字段搜索）、v0.12.20（合集 bundle、封面搜索）、v0.12.10（bookshelves、批量标签）、v0.11.16（Recently Read shelf） | 部分实现：导入/删除/搜索/筛选/排序/继续阅读/恢复示例；删除确认 | 缺合集/分组/标签、批量操作、元数据编辑、自定义排序、按字段（作者/系列/页数）搜索、封面搜索/隐藏、最近阅读架、页数统计（非 PDF 书）、独立书库背景、重复检测 | P3 | 可建合集并拖拽排序、批量加标签；刷新/重开持久；删合集不删书；页面无横向溢出；旧书库 UI 回归无损；单测筛选/排序纯函数 + Edge E2E |
| L3 | Release v0.12.1（page counts in book details）、v0.12.16（Pages sort/filter） | 部分实现：PDF 显示总页数；文本书仅字数/约当页数 | 需要 EPUB 分页页数或按引擎估算；与分页模式页数口径说明一致 | P3 | 书详情显示真实/估算页数并标注口径；按页数排序与筛选可用；不同字号下不误导（说明为估算或按当前排版） |
| L4 | Release v0.12.20（import pasted text / Word / RTF）、v0.12.8（Web Imports） | **已实现粘贴文本 / DOCX / RTF（v1.6.0，同 F5）**；Web Imports 仍未实现（同 F6） | Web 剪藏同 F6 | P3/P4 | 粘贴/DOCX/RTF 验收见 F5；Web Imports 见 F6 |
| L5 | README：OPDS/Calibre Integration；Release v0.12.10（OPDS 有声书流）、v0.11.16（OPDS self link） | 未实现 | 需 OPDS 1/2 Atom/JSON 解析、认证（Basic/自定义 header）与下载入库；Calibre 内容服务器/OPDS 兼容；网络失败提示；不内置目录 | P4 | 添加 OPDS 目录（可指向本地 mock server）→ 浏览分组/搜索/下载 EPUB 入书架；凭据只存本机并可清除；证书错误/超时提示；mock OPDS 服务单测 + Edge E2E；真机网络限制写明 |
| L6 | README：Download / 多平台 | 已实现本地 APK + PWA；无账号/云书架 | 不照搬付费账号/礼品卡/二维码登录 | 不纳入 | — |

### 4.4 翻译、AI 与剪藏（T）

| ID | 上游依据 | Read I.N.G 当前状态 | 差距与依赖 | 阶段 | 可验证验收定义 |
| --- | --- | --- | --- | --- | --- |
| T1 | README：Translate with DeepL and Yandex；Release v0.12.12（自定义翻译器/提示词库/行内格式）、v0.12.1（译文保留粗体斜体） | **部分实现（v1.5.0）**：OpenAI 兼容多预设 + 单段流式/整章/缓存/取消/重试/多目标语言；选区浮层多目标语言翻译（复用现有端点，可复制译文）；有界前向预翻译（按原文字符窗口：默认 600、上限 5000，需勾选确认手动启动并提示可能产生费用；暂停/取消/失败重试退避；按模型上下文估算分批、响应 ID 齐全唯一顺序校验后写缓存；批次失败回退现有逐段翻译；离开书/改 AI 配置/切目标语言自动取消） | 缺 DeepL/Yandex/Azure 原生翻译器、提示词库、译文保留行内格式；仅 OpenAI Chat Completions；预翻译按字符窗口，不是整书后台任务 | P4 | 新增服务商预设能在设置中选择并测试连接（本地 mock 或用户 Key）；译文保留原文粗体/斜体/行内代码；无 Key 不发起请求；预翻译在 mock 下可验证显式启动、暂停/取消、批量与失败回退；无自动后台计费 |
| T2 | README Planned：AI-Powered Summarization（Building）；Release v0.12.20（AI context lookups） | **部分实现（v1.9.0）**：AI 问书（当前章/整本书本地局部检索 + 显式确认单次问答 + [S#] 引用校验/跨章跳转 + 取消/重试 + 提示注入数据边界）；显式单次 AI 查词；章节/全书摘要仍未实现 | 章节/全书摘要、对话持久化、语义检索；仅非流式 JSON 与本地 mock 验证；上游仍 Building，验收以本项目定义为准 | P3 | 在已配置 AI 时生成章节摘要并缓存；未配置时引导而非报错；取消/失败重试可用；清楚标注 AI 生成、不可当成原文；请求仅发往用户配置端点；单测 prompt/分块/E2E mock（问书核心已按此验收） |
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
| Y1 | README：Sync across Platforms；Release v0.12.26（自定义字体同步、设备管理、免费 3 设备）、v0.12.8（可选是否用 Readest Cloud）、v0.12.16（删除书不同步回来） | **部分实现（v1.5.0）**：本地完整 ZIP 备份/导入已交付——覆盖 EPUB/TXT/MD/HTML/FB2/CBZ 原始字节与 PDF 字节、书籍/进度/设置（脱敏）/会话（统计）/旧 annotations/选区标注/书签/译文/生词本；manifest 记录 schema、相对路径、大小与 SHA-256；导入前校验路径穿越、重复条目、伪造大小、解压总量/压缩比、哈希、schema 与引用完整性；暂存校验后单事务写入；合并永不覆盖现有书籍/设置/数据，清空还原需显式确认；旧版 JSON（缺失新字段）合并兼容；AI Key/token/credentials 不导出不导入 | 缺 WebDAV/KOSync/第三方云同步、设备管理与加密备份；ZIP 备份无加密（用户自行保管） | P4 | 可选 WebDAV 自建/用户自配，mock 服务验证双向同步、冲突/删除策略与失败回滚；备份加密需明确口令派生/忘记口令风险；不改用需账号专有云；现有 ZIP/旧 JSON/脱敏回归保持通过 |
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

### P2.5 · v1.3.0（已发布基线）
- 已交付：文本 scroll/page 分页；选区高亮/笔记；DB v3 `selectionAnnotations`；版本单一来源。

### v1.10.0（D 切片 · 无 DRM MOBI 6 导入；KF8/AZW3 与 HUFF/CDIC 明确不支持）
- **解析器（原创，无新增运行时依赖）**：`src/lib/parsers/mobi.ts` 自写受限 PalmDB/MOBI 6 解析：PalmDOC 压缩 1（未压缩）/2（LZ77，含尾部附加数据与多字节尾部处理）、文本编码 UTF-8/Windows-1252/GBK/Big5、MOBI 头/EXTH 元数据（书名/作者/简介/语言/封面偏移）、NCX 目录（INDX/TAGX/CNCX，按标签字节偏移）与标题切章兜底、白名单位图（PNG/JPEG/GIF/WebP，data URL 内联，封面+正文共享 ≤64 张/≤12 MiB/单图 ≤4 MiB）。大小/记录数/文本记录/单记录/解压总量/章节/段落/字符上限；记录偏移单调与边界、LZ77 回指越界、HUFF/CDIC（17480）明确拒绝、DRM/加密字段拒绝、KF8/AZW3（version≥8）明确拒绝；HTML 复用现有 `extractBlocksFromElement` → DOMPurify 白名单净化，不执行脚本，不加载远程图片/危险 SVG。
- **格式支持边界（准确口径）**：`BookFormat` 仅新增 `mobi`（共 11 种）；支持无 DRM **MOBI 6**（`.mobi`/`.prc`）；**不支持 KF8/AZW3**（`.azw3`/`.azw`/`.kf8` 与 version≥8 均给可读中文错误）与 **HUFF/CDIC 压缩（17480）**；不提供 DRM 绕过。
- **集成/兼容**：`AppContext.importBook` 原始字节写入 `bookFiles`（sha256/size/fileName/mediaType=application/x-mobipocket-ebook）；备份白名单/扩展名/文件头（`BOOKMOBI`）扩展 `mobi`；删除级联清理；DB 仍 v5（10 stores）、备份 schema 1、旧库/旧备份兼容；BookCard 角标、书库导入选择器、设置关于页文案更新；无新增第三方数据或依赖。
- **许可审计**：候选 `foliate-js@1.0.1`（MIT，Copyright (c) 2022 John Factotum；tarball SHA-256 `e8f55b3d…43b9`）的 `mobi.js` 已核验为自包含（SHA-256 `ad291b8d…ec84`），包级运行时依赖仅 `construct-style-sheets-polyfill`（`mobi.js` 未使用，未安装/未打包）；因其缺少严格长度/解压预算，本轮未安装、未复制、未执行其代码，详见 `THIRD_PARTY_NOTICES.md`。
- **夹具**：`tests/fixtures/sample-original-zh.mobi`（PalmDOC/UTF-8/NCX/封面/内嵌 PNG + XSS 载荷）、`sample-original-cp1252.mobi`（Windows-1252/标题切章）、`sample-original-raw.mobi`（压缩 1）、`sample-kf8-reject.azw3`（版本 8 拒绝）；全部原创 CC0-1.0，生成脚本 `scripts/generate-mobi-fixtures.mjs`。另以本地临时 Gutenberg #1342 MOBI 6（1,827,576 字节）验证 64 章/130,940 词/封面，KF8 版本被拒绝（未入库）。
- **验证（详见 `docs/qa-v1100-report.md`、`docs/release-notes-v1.10.0.md`）**：Vitest 31 文件/442 项（新增 `core-mobi` 12 项）；`qa-v1100` 7/7 步 29/29 断言；回归、PWA、E2E 与签名 APK 结果见报告；**Android 真机/模拟器仍未验证**。

### v1.9.0（E/F 切片交付：AI 问书局部 RAG + 逐词 AI 释义 + 本地词典包导入；D · MOBI/KF8 仍未实现并为下一独立切片）
- **AI 问书（`src/lib/bookChat.ts` / `src/lib/aiChat.ts` / `src/components/reader/BookChatPanel.tsx`）**：阅读器 AI 面板新增「问书」标签；纯本地检索当前章（默认）或整本书，字面打分返回 ≤6 段 / ≤4,000 字符摘录；无命中直接提示「书中未找到依据」且 0 请求；展示服务商/模型/摘录数/字符数与可能产生费用，勾选确认后点击「发送给 AI（1 次请求）」才发起调用；请求体仅 `model/messages/stream`，Key 仅在 `Authorization` 头；系统提示明确摘录是数据而非指令并忽略提示注入；回答必须含有效 `[S#]`，否则提示「回答未通过引用校验，请重试」且不作为事实展示；引用可点击跳转到对应章节/段落；关闭面板/换书/换范围/改配置即取消，失败/取消可手动重试不自动重试；对话仅组件内存。
- **本地词典包（`src/lib/dictionaryPackages.ts`）**：原创 `read-ing-dictionary-v1` JSON schema（≤2 MiB、≤50,000 词、必填许可/来源/归属、重复词/占位许可/无效 URL/超限拒绝）；生词本「词典包」导入、展示来源/许可/词数、可移除；存 settings store 独立 key（DB 仍 v5 无新 store）；完整 ZIP 备份可选 `data/dictionaries.json`，旧备份缺省为空。
- **逐词 AI 释义与生词本（`src/lib/vocabAi.ts` / `VocabularyPanel.tsx` / `lexicon.ts`）**：候选合并顺序改为生词本 > 内置可核源词表 > 导入包；新增「仅看无释义」；编辑弹窗显式单次 AI 补释义（费用确认、只发单词/语言/可选上下文、无后台批量、可取消/手动重试）；AI 候选标注模型与「可能出错/未自动覆盖」，可「采用为释义/替换现有释义」并手工编辑；未采用时既有 `definition` 保留，结果写入可选缓存 `aiDefinition/aiDefinitionModel/aiDefinitionAt`；`VocabularyEntry` 仅新增可选字段，旧库/旧备份/旧 JSON 兼容。
- **D · MOBI/KF8 仍未实现**：本轮未安装/复制/执行 foliate-js 或任何 MOBI 解析器，未解析 MOBI/AZW3；设置关于页仍写「MOBI/AZW3 后续支持」；无 DRM MOBI 导入、保留原始文件与备份往返恢复列为紧接下一独立切片，本轮不并行写入。
- **验证**：DB v5 / 备份 schema 1 / `BookFormat` 仍 10 种；版本 1.9.0 / versionCode 13 / SW v1.9.0。Vitest 30 文件/430 项（新增 `core-book-chat`、`core-vocab-ai`、`core-ai-chat-server`、`core-dictionary` 26 项）；`qa-v190` 7/7 步 28/28 断言；回归 `qa-v180` 21/21、`qa-v170` 39/39、`qa-v160` 30/30、`qa-v140` 97/97、`qa-v130` 78/78、`qa-v120` 71/71、offline 5/5、PWA 39/39；E2E 28/28 步 283/283 断言（441.7s，0 未预期异常，30 次本地 mock AI）；APK `release/Read-ING-Android-v1.9.0.apk`（41,768,792 字节 / 39.83 MB，SHA-256 `acdd28699460d036ce72412987a61a88852fa9f9e1c8fb48ce901ea368cad594`，v1/v2 签名与 zipalign 通过，`assets/public` 528/528 与 dist 一致）。详见 `docs/qa-v190-report.md`、`release/verify-apk-v1.9.0.txt`、`docs/release-notes-v1.9.0.md`。**未验证**：Android 真机/模拟器、真实系统输入法/软键盘、真实计费模型。

### v1.8.0（交互修复切片：移动底部导航 + IME 搜索 + 可见文案整理；D/E/F 仅评估）
- **A 底部导航**：`layout.css` 四列等分（390px 每项 93×50、320px 76×50，无溢出/截断），触摸 ≥44px、`focus-visible` 2px 内描边，`qa-v180` 触摸 4 项与键盘 Tab/Enter 均通过。
- **B IME 全文搜索**：`LibraryPage` 组合输入继续受控更新，`compositionend` 递增 `searchCommit`；`LibrarySearchPanel` 普通输入 140ms 防抖、提交序号变化立即搜索，旧查询 cleanup 中止且旧结果隐藏；单测 3 项 + `qa-v180` CDP 真实 composition 事件（g→guang→光，上屏 51ms 内出 9 条高亮结果）与快速切词验证。真实系统输入法/Android 真机仍未验证。
- **C 文案**：精简书库/全文/标注/生词本/报告/设置/阅读器空态与设置卡片的重复功能说明；保留搜索范围/PDF 限制/统计口径/费用确认/密钥本地保存/无释义保存/所有用户标注与笔记。
- **D/E/F 未实现**：MOBI/KF8 仅核验候选 `foliate-js` 1.0.1 MIT 元数据，未引入；AI 就本书 RAG 与词典包/逐词 AI 释义未实现（无新付费/后台请求、无新词典数据）。详细切片计划见 `docs/next-phase-handoff.md` 第 6 节。
- **兼容性与验证**：DB 仍 v5、备份 schema 1、`BookFormat` 仍 10 种、无 schema/迁移变更；版本 1.8.0 / versionCode 12 / SW v1.8.0。单测 26 文件/404 项；`qa-v180` 6/6 步 21/21 断言；`qa-v170` 39/39；`qa-v160` 30/30；`qa-v140` 97/97；`qa-v130` 78/78；`qa-v120` 71/71；offline 5/5；PWA 39/39；E2E 28/28 步 283/283 断言（441.4s）；APK 41,756,615 字节，SHA-256 `d2d7c4b1…5fb1c`，v1/v2 签名与 zipalign 通过，`assets/public` 528/528 与 dist 一致。详见 README、`docs/qa-v180-report.md`、`release/verify-apk-v1.8.0.txt`。

### v1.7.0（L1 核心切片：书库离线全文搜索）
- **入口与体验**：书库搜索框上方新增「书目 / 全文」分段切换（默认书目保持既有按书名/作者/简介筛选）；全文模式空态展示可搜索书籍/段落/字符规模、离线说明、上限规则、无文本层 PDF 暂不支持提示与示例词；结果按书分组，摘要以 `<mark class="lib-search-mark">` 高亮关键词，显示章序号/章名、命中条数、扫描段落/字符/耗时。
- **实现（独立原创，无新增依赖）**：`src/lib/search.ts` 新增 `searchLibrary` / `getLibrarySearchScope` 与共享摘要截取；`src/components/LibrarySearchPanel.tsx` 负责防抖 140ms、`AbortController` 中止旧查询、分组渲染与状态提示；`src/components/SnippetMark.tsx` 与书内 `BookSearchPanel` 共用安全纯文本高亮；`src/pages/LibraryPage.tsx` 接入模式切换与搜索面板；`src/styles/library.css` 响应式样式。直接扫描 IndexedDB `books` 中已有正文，按 `chapters` 数组用 `WeakMap` 缓存小写文本；无新 store、DB 保持 v5、旧库/旧备份零迁移。
- **跳转复用**：结果链接为 `/read/:bookId?chapter=&block=`，复用阅读器既有 `parseReaderTarget` → `jumpToBlock`（`scrollContainerToBlock` / `PagedBridge.goToBlock`）与 `flashSourceBlock`，滚动与左右翻页布局均定位到原段落/所在页，跨章可正确切章。
- **大库保护**：全书库默认最多 100 条（上限 200）、每本最多 20 条，达到上限提前停止扫描并提示；每扫描 160 段经 `MessageChannel`（回退 `setTimeout`）让出主线程，段落/书/分块间检查 `AbortSignal`；单本达到上限后跳过该书剩余段落。
- **验证**：单测 `tests/core-library-search.test.ts` 17 项（中英文跨书、大小写/高亮索引、每本/全库上限与提前停止、预中止与扫描中中止、PDF 跳过/异常书容错、缓存失效、10,000 段 / 928,040 字符性能预算）；Edge `scripts/qa-v170.mjs` 8 步 / 39 断言（入口/旧库 v5、中文跨书 + 滚动跳转、英文 + 分页跳转、PDF 提示、导入/删除/恢复一致、大库性能与限制、移动端 390×844）；回归 `qa-v140` 97/97、`qa-v130` 78/78、`qa-v120` 71/71、断网 `qa-v120-offline` 5/5、PWA 39/39、完整 E2E 与签名 APK 结果见 README / `release/verify-apk-v1.7.0.txt`。**未验证**：Android 真机（含 IME 组合输入/取消体验、WebView 深链跳转与大书库内存）。
- **限制**：仅字面子串匹配（与书内搜索一致），不支持正则、近似/模糊、分词、跨段整句、搜索历史或持久化倒排索引；无文本层 PDF 暂不支持（跳过并提示）；结果上限 100/20（超出截断）。

### v1.6.0（F5 / L4 切片交付：粘贴文本 + DOCX + RTF 导入；历史记录）
- **粘贴文本**：书库工具栏入口 + 弹窗（标题/作者可选、正文必填、字符计数与 2,000,000 字符上限），本地入库为 TXT（`bookFiles` 保存原文与 SHA-256），自动按「第X章 / Chapter N / # 标题」分章；390px 移动端按钮仅图标、弹窗无横向溢出。
- **DOCX**：`src/lib/parsers/docx.ts`（复用既有 JSZip 与 `inspectZipContainer` 安全校验）；识别 `word/document.xml`、`word/styles.xml`（Heading 样式映射）与 `docProps/core.xml`（书名/作者/简介）；支持段落、Heading 1 切章、outlineLvl、列表、粗体/斜体/下划线、换行、表格（行转段落）、超链接文本；不导入图片/页眉页脚/批注/修订删除文本；限制：ZIP ≤ 40 MiB、解压总量 ≤ 80 MiB、XML ≤ 16 MiB、≤ 50,000 段。
- **RTF**：`src/lib/parsers/rtf.ts`（自写单遍扫描，无新依赖）；支持分组与忽略目标（字体表/颜色表/样式表/图片/域指令/页眉页脚等）、`\uN` Unicode 含负值代理对、`\'hh` + `\ansicpg` 代码页（内置 windows-1252 精确映射；GBK/GB18030/Big5 等经 TextDecoder）、`\outlinelevel` 与 Heading 样式切章、列表段落、粗体/斜体/下划线、`\line`、`\tab`、`\bin` 跳过；限制 ≤ 20 MiB、嵌套 ≤ 200、≤ 50,000 段；不导入图片/表格/嵌入对象。
- **备份/兼容**：`BookFormat` 增加 `docx`/`rtf`，ZIP 完整备份白名单、扩展名、原始文件头校验（PK / `{\rtf`）同步扩展；旧备份与 DB v5 数据零迁移；无新增 DB store。
- **验证**：`tests/core-import-formats.test.ts`（12 项：DOCX/RTF/粘贴/恶意 ZIP/错误边界）、`core-app.test.tsx`（`importPastedText` 持久化）、`scripts/qa-v160.mjs`（真实 Edge 7 步：粘贴/导入/阅读器渲染/XSS 不执行/损坏提示/备份删除还原/移动端）；完整回归与 APK 结果见 README 与 `docs/verify-apk-v1.6.0.txt`。**未验证**：Android 真机/模拟器导入与渲染。

### P3 · v1.5.0（已交付：标注工作台 + 完整本地备份 + 生词本 + 阅读器整理）
**本轮已交付（可验收）**：
- **A1/A2 标注中心**：标注 / 生词本双视图；按类型/书籍/颜色/关键词筛选与排序；定位原文并自动打开选区编辑浮层；编辑选区颜色/笔记、编辑整段笔记、删除新旧标注/书签；Markdown/CSV 可读导出（含 quote/context/颜色/时间/状态）；旧 `annotations`/书签零回归。
- **Y1 本地完整 ZIP 备份/导入**：覆盖全部支持格式原始字节（EPUB/TXT/MD/HTML/FB2/CBZ + PDF）、书籍/进度/会话/脱敏设置/旧 annotations/选区标注/书签/译文/生词本；manifest（schema、相对路径、size、SHA-256）；ZIP 路径穿越/重复条目/伪造大小/解压上限/压缩比/CRC/哈希/schema/引用完整性校验；暂存校验后单事务写入；合并永不覆盖现有书籍与设置；清空还原需显式确认；旧 JSON 合并兼容；secrets 全排除。
- **A5/A6 离线词典候选 + 持久生词本（DB v5）**：仅复用既有许可清晰的 Word Lens 数据 + 项目原创多语言基础词表，不引入新第三方词典数据；保留 CEFR；离线聚合候选；选区浮层收藏（可无释义、不联网）；学习状态/筛选/编辑/导出/删书级联/旧库迁移；生词本与译文纳入备份。
- **T1 翻译增强**：选区浮层多目标语言翻译（复用现有端点）；有界前向预翻译（按字符默认 600 / 上限 5000，显式勾选确认 + 费用提示，暂停/取消/重试退避，按模型 token 预算分批 + ID 齐全唯一顺序校验 + 失败回退逐段，缓存，离开书/改配置/切目标语言自动取消）。
- **阅读器整理与 Android 选区**：移除每段下方 sparkle/划线/备注三钮，入口整理到选区浮层；重排段距；Android 原生 ActionMode 在阅读器路由清空菜单项（保留选择）+ JS `contextmenu` 抑制 + 浮层显式复制；移动视口验证（Android 真机未实测）。

**下轮可交付候选（按依赖排序，尚未实现；v1.7.0 已完成 L1 核心书库离线全文搜索，v1.6.0 已完成 F5/L4 粘贴文本 + DOCX + RTF）**：
1. **L1 后续**（正则/近似/模糊、搜索历史、持久化倒排/Worker）；**V1 TTS 增强**（音色列表/逐块语种/定时，后台播放需真机）。
2. **A5 Yomitan ZIP 词典包导入**（复用 JSZip，先补齐 ZIP 恶意输入与许可核验）；**L2/L3 书库合集/标签/页数口径**；**T2 章节摘要**；**S4 自定义快捷键**。
3. **S3 无障碍审计、S1 统计月历、T3 引文卡片/二维码（纯 Canvas 自绘优先）**；**A1 即时标注模式/工具栏自定义**；**Y1 WebDAV 可选同步**。
4. 更重/强依赖：F1 MOBI/KF8、F4 PDF 文本层/跨页、F8 平行阅读、F6 网页剪藏、L5 OPDS、V2/V3 有声书与 Read-Along、A3 手写/公式、A7 X-Ray、A8 第三方标注生态、P2 原生小组件等。

### P4 · 重型格式、阅读辅助、音频与可选同步（后续）
- **F1 MOBI/KF8(AZW3)**：**v1.10.0 已交付无 DRM MOBI 6 切片**（原创解析器、原始字节备份往返、安全边界与 QA）；剩余 **KF8/AZW3**（需独立解析器或以 MIT 兼容组件固定版本/许可证并加同样安全边界）与 HUFF/CDIC 压缩支持列为后续独立切片，不在本版声称支持。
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
- 2026-12-30（v1.5.0）：合并 P3 交付（v1.5.0 本地构建，未 Android 真机验证）：标注中心、完整本地 ZIP 备份/导入、离线词典候选与生词本（DB v5）、选区多目标翻译、有界前向预翻译、移除每段三钮与 Android 选择菜单抑制；状态总览/A1/A2/A5/A6/T1/Y1 与阶段 5 更新为「本轮已交付 / 下轮候选」。未进行新的上游代码抓取，AGPL 独立实现结论不变。
- 2026-12-30（v1.6.0）：交付 F5/L4 切片——书库粘贴文本导入 + DOCX / RTF 导入（独立实现，无新增依赖；复用既有 JSZip，已更新 THIRD_PARTY_NOTICES）；ZIP 完整备份扩展 DOCX/RTF 原始字节；DB 仍为 v5（无迁移）。更新状态总览、F5/L4、Y1、阶段 5 与下轮候选（移除 F5）。未做新的上游代码抓取；DOCX/RTF 图片与旧 `.doc`/加密 DOCX 仍为后续项；Android 真机未验证。
- 2026-12-30（v1.7.0）：交付 L1 核心切片——书库离线全文搜索（独立原创，无新增依赖、无新增数据源、无 DB 迁移仍 v5；未复制 Readest AGPL 代码）：书目/全文切换、中英文跨书查询、摘要 `<mark>` 高亮、滚动/分页精确跳转、导入/删除/还原一致、无文本层 PDF 跳过并提示、全库 100/每本 20 上限截断、防抖 + AbortSignal 中止旧查询、分块让出主线程；实测规模与响应见 README、`docs/qa-v170-report.md` 与 `release/verify-apk-v1.7.0.txt`。更新状态总览搜索行、L1、阶段 5（新增 v1.7.0 交付段，v1.6.0 记为历史）与下轮候选（L1 仅剩正则/近似/历史/持久化索引等后续项）。未做新的上游代码抓取；Android 真机仍未验证。
- 2027-01-01（v1.10.0）：交付 D 切片——无 DRM MOBI 6 导入（原创解析器，无新增运行时依赖；PalmDOC 1/2、UTF-8/Windows-1252/GBK/Big5、EXTH、NCX/标题切章、封面/内嵌白名单位图、HTML 净化、DRM/KF8/越界/炸弹拒绝、原始字节 bookFiles + 备份逐字节往返、全文搜索/进度/删除级联、旧库 v5 兼容）。foliate-js 1.0.1 MIT 仅核源/许可/依赖审计未捆绑；KF8/AZW3 与 HUFF/CDIC 明确不支持。未推送远端；Android 真机未验证。
- 2026-12-31（v1.9.0）：交付 E/F 切片——AI 问书（书内局部 RAG：当前章/整本书本地检索 ≤6 段/≤4000 字符、无命中 0 请求、显式费用确认单次发送、最小请求、数据边界、[S#] 引用校验与跨章跳转、取消/重试）、逐词显式单次 AI 释义（不覆盖既有释义、可选缓存字段、可手工编辑保存）、本地 `read-ing-dictionary-v1` JSON 词典包导入（许可/来源/归属必填）与「仅看无释义」筛选；备份可选 `data/dictionaries.json`、DB 仍 v5、备份 schema 1；未新增第三方依赖/词典数据，未复制 Readest AGPL 代码。更新状态总览词典与翻译行、A5/A6/T2、阶段 5（新增 v1.9.0 交付段）与 MOBI/KF8 仍为下一独立切片。未做新的上游代码抓取；Android 真机与真实付费 AI 未验证。
