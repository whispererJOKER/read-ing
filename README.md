# Read I.N.G · 读懂每一页

> 本地优先的 **AI 双语精读与阅读科学工作台** —— 可安装 Android App + PWA / Web。

Read I.N.G 把三件事放进同一个安静的阅读现场：**沉浸阅读**、**可配置 AI 翻译**、**真实阅读统计**。它不要求账号、不依赖后端，书籍、进度、笔记、统计与 API Key 全部保存在你的设备上。

- GitHub 仓库：<https://github.com/whispererJOKER/read-ing>
- [v1.8.0 Release](https://github.com/whispererJOKER/read-ing/releases/tag/v1.8.0) · [Android APK](https://github.com/whispererJOKER/read-ing/releases/download/v1.8.0/Read-ING-Android-v1.8.0.apk) · [SHA-256 校验文件](https://github.com/whispererJOKER/read-ing/releases/download/v1.8.0/Read-ING-Android-v1.8.0.apk.sha256)
- 历史 [v1.7.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.7.0) · [v1.6.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.6.0) · [v1.5.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.5.0) · [v1.3.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.3.0) · [v1.2.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.2.0) · [v1.1.0](https://github.com/whispererJOKER/read-ing/releases/tag/v1.1.0) · [v1.0.2](https://github.com/whispererJOKER/read-ing/releases/tag/v1.0.2)

| 书库 | 阅读器 · 双语翻译 |
| --- | --- |
| ![书库](docs/screenshots/library.png) | ![阅读器与双语翻译](docs/screenshots/reader-translation.png) |
| **标注中心 · Notebook** | **生词本（离线词典候选）** |
| ![标注中心](docs/screenshots/v140-notebook.png) | ![生词本](docs/screenshots/v140-vocabulary.png) |
| **完整本地备份导入预览** | **阅读报告** |
| ![备份导入预览](docs/screenshots/v140-backup-preview.png) | ![阅读报告](docs/screenshots/stats.png) |
| **粘贴文本导入（v1.6.0）** | **DOCX 导入阅读（v1.6.0）** |
| ![粘贴文本导入](docs/screenshots/v160-paste-modal-empty.png) | ![DOCX 导入阅读](docs/screenshots/v160-docx-reader.png) |
| **书库离线全文搜索（v1.7.0）** | **全文搜索入口与范围说明（v1.7.0）** |
| ![书库全文搜索结果](docs/screenshots/v170-fulltext-zh-results.png) | ![全文搜索入口](docs/screenshots/v170-fulltext-intro.png) |
| **IME 组合输入上屏即搜（v1.8.0）** | **移动底部导航 4 项同一行（v1.8.0 · 320px）** |
| ![IME 候选上屏结果](docs/screenshots/v180-ime-committed-results.png) | ![移动底部导航](docs/screenshots/v180-mobile320-tabbar.png) |

> 截图来自真实运行的验收流程；阅读数据由测试期间真实滚动阅读产生，AI 译文由本地 mock 接口提供（见 `docs/qa-report.md`）。

## 亮点

- **书库与导入**：内置 3 本原创示例书（《慢读的艺术》6,164 字、*The Lantern Library* 3,090 词、《纸上星空》1,382 字），支持拖放/选择导入 **EPUB、TXT、Markdown、HTML、FB2、CBZ、PDF、DOCX、RTF**（TXT 自动识别 UTF-8 / UTF-16 BOM / GBK·GB18030 / Big5 回退），并可在书库直接**粘贴文本**创建本地 TXT 书籍；8 套编辑感生成封面，搜索、筛选、排序、继续阅读、导入错误提示与恢复示例书。
- **沉浸式阅读器**：纸感 / 护眼 / 夜间三主题；**8 种字体**、字号、字重（300–700）、字间距、行距、段间距、首行缩进、左对齐/两端对齐、版心宽度可调并自动持久化；目录、章节进度、恢复上次阅读位置、顶部阅读进度条；书签、段落划线、内联笔记；键盘快捷键。阅读界面不显示悬浮计时条或计时按钮，计时与统计在后台自动完成。
- **v1.1.0 阅读工具**：书内搜索可跨章节查找正文、高亮结果摘要中的关键词，并跳转到命中位置；代码块支持语法高亮和随阅读主题切换配色。英文单词透镜保留离线释义，点击「查询维基百科」可联网请求中文维基百科摘要（浏览器或 WebView 须能访问 `zh.wikipedia.org`，并允许跨域请求）。
- **v1.2.0 本地 PDF 与中英朗读**：**PDF** 可从书架导入并离线打开，原始文件保存在本机 IndexedDB 的 `pdfFiles`（DB v2，不整册渲染入库，删除书籍时一并清理）；按原始页面外观逐页渲染，支持翻页、页码跳转、缩放（50%–300% / 适应宽度）、恢复上次页码与音量键/键盘翻页。PDF 进度按页码记录，不参与字数统计；**不支持加密 PDF**（导入时提示已加密）、表单填写、注释编辑或文档内脚本；扫描版页面仅按图像显示、**不做 OCR**、无文本层。**朗读**位于文本阅读器顶栏：支持播放/暂停/继续/停止、0.75×–2× 语速、中文/英文自动选择、段落高亮与自动滚动、章末续读下一章，离开阅读器自动停止；Android App 使用系统自带 TTS（设备缺少对应语音包时提示），浏览器使用 Web Speech API，平台不支持或无可用语音时面板会提示，浏览器仅提供在线音色时会显示联网提示。TXT 导入同时修复了“仅由章名组成”与“连续硬折行超长段落”两类问题（原 v1.1.1 修复已并入本版）。应用版本号单一来源为 `package.json` 的 `version`：Web 端构建/测试时注入 `__APP_VERSION__`（侧栏与设置页“关于”），Android `versionName` 同样从根 `package.json` 读取，界面不再硬编码。
- **v1.3.0 分页与选区标注**：文本阅读器排版面板新增「阅读布局：上下滚动 / 左右翻页」——左右翻页按实际容器尺寸、字号、字体、间距与字体加载自动分页（宽屏双列、窄屏/移动端单列），支持方向键 / PageUp·PageDown / 空格 / 左右点击区 / 翻页栏按钮 / 触屏轻扫与 Android 音量键翻页，并在字号、版式、窗口尺寸变化后保持锚点段落所在页；PDF 保持固定页阅读不受影响。阅读正文支持鼠标或触屏任意选中文本后弹出浮层：4 种高亮色、带选区与前后文的笔记、点击高亮再编辑（改色/改笔记）与删除；锚点保存为块 ID + 块内文本偏移 + quote/前后文，跨文本节点、跨段（单页内）与单词透镜重排后仍保持，旧版整段划线/笔记/书签继续可用；IndexedDB 升级至 v3 新增独立 `selectionAnnotations`（旧数据保留），删书级联清理，导出 JSON 包含选区标注。
- **v1.8.0 移动底部导航 + IME 搜索修复 + 可见文案精简（交互修复切片）**：
  - **A · 底部导航 4 项同一行**：原 `repeat(3, 1fr)` 改为 `repeat(4, minmax(0, 1fr))`（gap 2px），书库 / 标注中心 / 阅读报告 / 设置 4 项在 390px 与 320px 窄屏均为同一行；实测每项 93×50px（390px）/ 76×50px（320px），标签单行无截断、无横向溢出，触摸高度 ≥44px；键盘 Tab 聚焦有 2px 内描边焦点环，Enter 可激活。
  - **B · 书库全文搜索 CJK/IME**：组合输入阶段输入框即时跟随（`onChange` 用 `currentTarget.value`），`compositionend` 读取最终值并递增 `searchCommit` 跳过 140ms 防抖立即搜索；普通键入仍防抖，关键词/书库/提交序号变化时 cleanup 立即清计时器并 `AbortController.abort()`，旧结果同步隐藏；点击示例词同样立即搜索。CDP 合成真实 `composition` 事件（g→guang→光）验证上屏后 51ms 内出 9 条高亮结果，无需删除/重输；真实中文系统输入法与 Android 真机仍未验证。
  - **C · 文案整理**：精简书库、全文空态/结果摘要、标注中心、生词本、阅读报告、设置卡片与阅读器空态中的重复功能说明/营销脚注；保留搜索范围与 PDF 限制、统计口径、预翻译费用确认与「不会自动启动」、API Key 仅存本机/仅向所配置接口发送原文、备份/重置作用、DRM/格式限制、「无释义也可保存」。**未改**用户标注/笔记/书签/生词的数据模型与读写逻辑，未清理源码注释。
  - **D/E/F 评估未实现**：MOBI/KF8 仅核验候选 `foliate-js` 1.0.1 MIT 元数据（未安装/未复制/未解析，DRM 明确不支持）；AI 就本书对话（RAG）与词典包/逐词 AI 释义未实现，无新增词典数据或外部付费 AI 调用；切片计划见 [`docs/next-phase-handoff.md`](docs/next-phase-handoff.md) 第 6 节。
  - **兼容性与验证**：DB 仍 v5、备份 schema 1、`BookFormat` 仍 10 种；`qa-v180` 6/6 步 21/21 断言、新增 3 项 UI 单测、既有 QA/E2E/PWA/APK 回归通过（详见下文与 [`docs/qa-v180-report.md`](docs/qa-v180-report.md)）。
- **v1.7.0 书库离线全文搜索（L1 核心切片）**：
  - **清晰入口**：书库搜索框上方新增「书目 / 全文」切换；默认仍是按书名/作者/简介筛选书架（既有行为不变），切到「全文」后输入框占位、焦点与主区切换为全库正文搜索面板；入口直接展示当前可搜索书籍/段落/字符规模、上限说明与「无文本层 PDF 暂不支持全文搜索」提示。
  - **跨书搜索与高亮**：完全离线扫描本机 IndexedDB `books` 中已保存的全部正文章节，支持中英文关键词、英文大小写不敏感，匹配规则与书内搜索一致（字面子串，每段首次命中）；结果按书分组，摘要用 `<mark>` 高亮命中词，并显示章序号/章名、命中数量、扫描范围与耗时。
  - **精确跳转**：点击结果通过 `/read/:bookId?chapter=&block=` 打开原书，复用现有书内搜索的导航链路（`parseReaderTarget` → `jumpToBlock` → 段落闪亮 `is-jump-flash`）；上下滚动与左右翻页两种布局都定位到命中段落所在页/视口，跨章结果可正确切章。
  - **旧库兼容与一致性**：不新增 IndexedDB store、**DB 保持 v5、零迁移**；不写持久化索引，直接读取现有书籍正文并懒构建内存小写缓存（`WeakMap` 按 `chapters` 数组缓存）。导入、删除、恢复示例书后 `books` 更新即自动重算；旧书库打开即可用。
  - **大库保护与可中止**：全书库最多显示 **100** 条、每本书最多 **20** 条（达到上限提前停止扫描并提示截断）；输入防抖 140ms，输入新关键词会 `abort()` 上一次查询；搜索每扫描 160 段通过 `MessageChannel`（回退 `setTimeout`）让出主线程并在段落/分块间检查 `AbortSignal`；达到单本上限后跳过该书剩余段落，避免高频词拖慢界面。
  - **实测响应与规模**：Edge 真实生产构建中，书库含 3 本示例书 + 1 本 10 章 / 10,000 段 / 927,824 字符大型 TXT（合计 4 本 / 10,104 段 / 952,362 字符）：命中末尾稀有词需全量扫描 10,104 段，搜索纯耗时 **4.6 ms**，从输入到结果渲染（含 140ms 防抖）**300 ms**；高频词「lantern」命中 22 条（大书按单本上限截断为 20 条），仅扫描 124 段、纯耗时约 0.2 ms；单测 10,000 段 / 928,040 字符冷查询约 4–11 ms、缓存命中约 2–5 ms（均 < 1s 预算）。
  - **明确限制**：当前仅字面子串匹配（与书内搜索一致），**不支持正则、近似/模糊匹配、分词或跨段落整句匹配**，也没有搜索历史或持久化倒排索引；无文本层 PDF 不参与搜索（入口/空态/结果处均明确提示已跳过 N 本 PDF）；Android 真机未实测，只验证了桌面 Edge 与 390×844 移动视口。
- **v1.6.0 粘贴文本与 DOCX / RTF 导入（F5/L4 切片）**：
  - **粘贴文本**：书库工具栏「粘贴文本」打开弹窗，标题/作者可选、正文必填（上限 2,000,000 字符，超限或空正文给出可读提示）；按 TXT 规则自动识别「第X章 / Chapter N / # 标题」分章，本地入库为 TXT 并保留原文到 `bookFiles`（随完整 ZIP 备份导出/还原），不联网。
  - **DOCX（Word 文档）**：导入 `.docx`（OOXML），解析书名/作者/简介，正文段落、Heading 1–6 样式与 `outlineLvl`（一级标题切章）、列表项、粗体/斜体/下划线、换行、表格（按行转为段落）、超链接文本；`<script>` 等标签按字面文本转义，不执行。复用已有 JSZip 与项目 ZIP 安全校验（路径穿越/重复条目/大小/压缩比），限制文件 ≤ 40 MiB、解压总量 ≤ 80 MiB、XML ≤ 16 MiB、≤ 50,000 段；**不导入图片/页眉页脚/批注/修订删除文本**，不支持加密 DOCX 与旧版 `.doc`（给出可读错误）。
  - **RTF**：导入 `.rtf`，自写单遍解析器（无新增依赖）支持分组与忽略目标（字体表/颜色表/样式表/图片/域指令/页眉页脚等）、`\uN` Unicode（含负值代理对）、`\'hh` 与 `\ansicpg` 代码页（内置 windows-1252 映射，GBK/GB18030/Big5 等经 `TextDecoder`）、标题/列表/粗体/斜体/下划线、`\line`、`\tab`、`\bin` 跳过；限制 ≤ 20 MiB、嵌套 ≤ 200 层、≤ 50,000 段；**不导入图片/表格/嵌入对象**。
  - **备份兼容**：完整 ZIP 备份与原始文件头校验同步支持 `docx` / `rtf`；旧备份、DB v5 数据与既有格式零迁移；新增格式书籍同样支持删除级联与合并/清空还原。
- **v1.5.0 标注中心、完整本地备份与生词本（P3 合并交付）**：
  - **标注中心 / Notebook**：统一查阅选区标注、旧版整段高亮/整段笔记/书签；按类型、书籍、高亮颜色、关键词筛选与排序；一键定位原文（选区自动打开编辑浮层）、编辑选区颜色/笔记与整段笔记、删除；可读 **Markdown / CSV** 导出（当前筛选结果，含摘录、上下文、颜色、笔记、章节、时间）。
  - **完整本地 ZIP 备份 / 导入**：打包全部支持格式的原始字节（EPUB/TXT/MD/HTML/FB2/CBZ + PDF）、书籍、进度、阅读会话（统计）、脱敏设置、旧 `annotations`、选区标注、书签、译文缓存与生词本；`manifest` 记录 schema、相对路径、大小与 SHA-256；导入前校验 ZIP 路径穿越/重复条目/伪造大小/解压上限/压缩比/CRC、哈希、schema 与引用完整性，全部暂存校验后单事务写入。**合并导入**绝不覆盖现有书籍、设置或数据；**清空还原**需显式确认（先移除当前书库后完整恢复）；兼容旧版 JSON（仅元数据）合并。**AI Key / token / credentials 全部排除**；同一服务商地址下清空还原仅保留本机 Key，不同地址不带入。**完整备份不是端到端加密备份**，请自行妥善保管文件。
  - **生词本与离线词典候选（DB v5）**：选区浮层「收藏生词」离线保存（无释义也可收藏，不默认联网）；`vocabulary` 表保存词、释义、语言、原句/上下文、来源、书/章、日期与学习状态（新学 / 学习中 / 已掌握）；生词本视图支持状态切换、按语言/状态/关键词筛选、手动添加、编辑、删除与 Markdown/CSV 导出；删除书籍级联清理，旧库自动从 v4 升级到 v5。释义候选仅聚合既有许可清晰的 Word Lens CEFR 数据、**项目原创小型多语言基础词表**与本机生词本，保留 CEFR 标注；不引入新的第三方词典数据，也**不声称完整或“最全”**。
  - **阅读器整理**：移除每段下方 sparkle/划线/备注三按钮（不再在移动端形成按钮空行），段距由排版设置统一控制；整段划线/整段笔记/翻译本段/复制/收藏生词/翻译选区等入口统一整理进选区浮层。**Android WebView 长按选区**：阅读器路由下原生 ActionMode 菜单项被清空（保留文本选择），页面抑制 `contextmenu`，复制由选区浮层「复制」按钮显式触发。
  - **翻译增强**：选区浮层支持长按/拖选后的**多目标语言翻译**（可多选语言，复用现有 OpenAI 兼容端点并分别展示/复制）；AI 面板新增**有界前向预翻译**（按原文字符窗口：默认 600、用户可设最多 5000，当前与紧随段落优先；**必须手动勾选确认后启动**并提示可能产生 API 费用，不自动启动；支持暂停/继续/取消、指数退避重试、失败回退现有逐段翻译；按模型上下文估算分批，响应校验 ID 齐全/唯一/顺序后写入译文缓存；离开书籍、修改 AI 配置或切目标语言自动取消，已完成缓存保留）。
- **英文排版与单词透镜**：英文书默认**两端对齐 + 自动断词**（左右边缘齐平，可切回左对齐）；英文单词上方按所选 **CEFR 英语水平（A1 / A2 / B1 / B2 / C1 / C2，默认 B1）**显示小号中文释义（离线标准 CEFR 词表 **8,276 词**），标注**当前等级及以上**的词汇（如 B1 会显示 B1–C2，包括较生僻的进阶词；等级越低越密，C2 只标 C2），点击单词弹出悬浮词典（音标、词汇自身级别、词性释义、英文例句与中文翻译），无需 AI 或网络，可在设置中开关；中文书不启用透镜。
- **可配置 AI 翻译**：支持 DeepSeek、OpenAI、通义千问、Kimi、智谱 GLM、硅基流动、OpenRouter、Ollama、**Command Code** 与任意自定义 **OpenAI 兼容**接口；可测试连接、保存配置；阅读中支持**单段流式翻译**、**整章翻译**、**选区多目标语言翻译**与**有界前向预翻译（600–5000 字符，手动确认，可暂停/取消/重试/缓存，按 token 预算分批与 ID 校验，失败回退逐段）**；译文内联显示形成双语对照，按「书 + 章 + 目标语言 + 段落」缓存，刷新后仍在；可隐藏/显示或清除本章译文；未配置时优雅引导而非报错。所有 AI 调用只发送到你自行配置的接口；预翻译不会在后台自动启动，可能产生的费用由你的 API 服务商按用量计收。
- **阅读速度与统计**：基于**真实活跃阅读时间**与**新读完字词数**计算字/分钟；空闲自动暂停（默认 90 秒，可调）、切后台不计时；报告包含今日目标环、平均速度、累计时长、读完字词/约当页数、连续与最长阅读天数、速度趋势、每日时长、24 小时/时段分布、12 周热力图、每本书明细、最近阅读记录；支持导出 JSON（不含 API Key、正文与译文）与重置统计。
- **Android App + PWA**：Capacitor 7 打包的 Release 签名 APK；**音量键翻页**（文本与 PDF 阅读器内音量下 = 下一页、音量上 = 上一页）；返回键优先关闭弹层/抽屉，再返回上一页，根路由退出；原生导出通过系统分享面板保存 JSON；PWA 支持安装与离线应用壳，安装时预缓存 PDF.js 运行时（worker / CMap / 标准字体）与按需代码分片，断网也能导入并打开 PDF。PDF.js 资源随应用内置，不加载外链或文档脚本。
- **优雅的设计与空状态**：温暖纸张、赤陶强调色、鼠尾草绿点缀、衬线大标题与 Instrument Serif 数字；所有页面均有空状态、加载态、错误态与移动端适配。

## 快速开始

### Web / PWA

需要 Node.js ≥ 20.19（推荐 22 LTS）与 npm。**当前工作区已自带便携 Node 22**，在 PowerShell 中先放入 PATH（脚本执行策略可能拦截 `npm.ps1`，请使用 `npm.cmd`）：

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"

npm.cmd install          # 首次
npm.cmd run dev          # 开发：http://127.0.0.1:5173
npm.cmd run build        # 类型检查 + 生产构建到 dist/
npm.cmd run preview -- --host 127.0.0.1 --port 4173   # 生产预览（PWA 生效）
```

打开 `http://127.0.0.1:4173`。生产预览下浏览器可将其安装为 PWA（Service Worker 仅在生产 Web 构建注册，Android 原生壳内不注册）。

### Android App（APK）

**直接安装 v1.8.0**（Release 签名包，本地最新构建）：

```powershell
adb install -r release\Read-ING-Android-v1.8.0.apk
```

或把 APK 传到 Android 手机点击安装（系统最低要求为 Android 6.0 / API 23，需允许安装未知来源应用）。应用名 **Read I.N.G**；包名 `com.readest.reader` 为兼容升级与保护本地数据而保留的技术标识。

**v1.8.0 本地签名包**：`release/Read-ING-Android-v1.8.0.apk` · **41,756,615 字节（39.82 MB）** · `versionCode 12` / `versionName 1.8.0`。

- **SHA-256**：`d2d7c4b1b4162cc9157cae52589f6592d5b68b279baa650faf5eb9cf21e5fb1c`（与同名 `.apk.sha256` 一致）。
- **A 移动导航**：底部 4 项（书库/标注中心/阅读报告/设置）同一行，390px 每项 93×50px、320px 每项 76×50px，无换行/截断/横向溢出；触摸目标 ≥44px，键盘 Tab focus-visible 2px 轮廓，Enter 可跳转。
- **B IME 全文搜索**：组合阶段输入框即时跟随（g→guang），`compositionend` 候选上屏后读取最终值并跳过 140ms 防抖立即搜索（CDP 合成真实 composition 事件实测 51ms 出 9 条高亮结果，无需删除/重输）；普通输入仍防抖，`AbortController.abort()` 取消旧查询且旧结果不串入。
- **C 文案精简**：移除书库/全文/标注/生词本/报告/设置/阅读器的重复功能说明；保留搜索范围与 PDF 限制、统计口径、费用确认与不会自动启动、API Key 仅存本机、备份/重置作用、格式与 DRM 限制、无释义保存；未改用户标注/笔记读写逻辑与源码注释。
- **D/E/F 仅评估未实现**：MOBI/KF8（仅核验候选 `foliate-js` 1.0.1 MIT 元数据，未捆绑；DRM/加密明确不支持）、AI 就本书对话（RAG）、词典包导入/逐词 AI 释义均未交付；无新增词典数据、无外部付费 AI 调用。切片计划见 [`docs/next-phase-handoff.md`](docs/next-phase-handoff.md) 第 6 节。
- **兼容与验证**：DB 保持 v5 零迁移、备份 schema 1、`BookFormat` 仍 10 种；单测 **26 文件 / 404 项**；`qa-v180` **6/6 步 21/21 断言**；`qa-v170` 39/39、`qa-v160` 30/30、`qa-v140` 97/97、`qa-v130` 78/78、`qa-v120` 71/71、offline 5/5、PWA 39/39；完整 E2E **28/28 步 283/283 断言**（441.4 秒；0 未预期异常；30 次本地 mock AI 请求）。APK 签名证书与 v1.0.2–v1.7.0 相同（`6f13d7f1…8266a`），v1/v2 签名与 zipalign 通过；包内 Web 资源与定版 `dist/` **528/528** 逐文件一致（另 2 个 0 字节 cordova 文件；含 PDF.js 189 个资源文件；入口 JS `index-B-kRrtGB.js` 含 IME/精简文案标记与注入的 `1.8.0`）。
- 校验记录：`release/verify-apk-v1.8.0.txt`、`release/build-info-v1.8.0.json`、`release/build-android-v1.8.0.log`。**Android 真机未实测**：底部导航触摸/安全区、IME 组合输入与软键盘、覆盖升级保留旧库 v5、既有 ActionMode/选区/PDF/TTS/音量键/返回键/分享面板均待设备复核；**IME 自动化使用 Chromium CDP 合成真实 composition 事件，不是实际中文系统输入法/软键盘测试**；触摸/点击为 Playwright 输入调度，AI 请求使用本地 mock，TTS 使用 mock 未真实发声。详见 [`docs/android.md`](docs/android.md) 与 [`docs/qa-v180-report.md`](docs/qa-v180-report.md)。
- 历史构建保留：**v1.7.0** `release/Read-ING-Android-v1.7.0.apk`（41,760,243 字节，SHA-256 `99959f184015b4cc3c6a2b42d38884f3f5b9591123f7987df6241c853b8becb1`，`versionCode 11`，`release/verify-apk-v1.7.0.txt`）；**v1.6.0** `release/Read-ING-Android-v1.6.0.apk`（41,755,969 字节，SHA-256 `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6`，`versionCode 10`，`release/verify-apk-v1.6.0.txt`）；**v1.5.0** `release/Read-ING-Android-v1.5.0.apk`（41,748,673 字节，SHA-256 `19dad4c27962f77786b2f22324bcc5610bc44e395a4961d21c0296404c21a1e7`，`versionCode 9`，`release/verify-apk-v1.5.0.txt`）；**v1.3.0** `release/Read-ING-Android-v1.3.0.apk`（41,708,124 字节，SHA-256 `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61`，`versionCode 7`，`release/verify-apk-v1.3.0.txt`）；**v1.2.0** `release/Read-ING-Android-v1.2.0.apk`（41,696,986 字节，SHA-256 `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`，`versionCode 6`，`release/verify-apk-v1.2.0.txt`）；**v1.1.0** `release/Read-ING-Android-v1.1.0.apk`（39,169,464 字节，`versionCode 4`，SHA-256 `caa00752c9cb08486f31e1fe83b9c2ce81dfce731844ef24bccd879e3c18b425`）；**v1.0.2** `release/Read-ING-Android-v1.0.2.apk`（39,102,636 字节，`versionCode 3`，校验记录 `release/verify-apk.txt`）。旧版 v1.0.0 / v1.0.1 继续保留在 GitHub Releases 与 `release/`。
- 原 v1.1.1（`versionCode 5`，未公开发布的本地 TXT 修复构建）的修复已并入后续版本：仅由章名组成的非空 TXT 不再被拒绝，连续硬折行形成的超长段落会按长度切分。已导入且打不开的同类长 TXT 需要从原文件重新导入；新版不会删除旧书或改写其段落 ID。v1.1.1 的 APK 仅保留在本地工作区，未纳入仓库。

**从源码重建**（会重新生成 `dist/`；本机工具链见 [`docs/android.md`](docs/android.md)）：

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
$env:ANDROID_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk"
npm.cmd run android:apk -- --release  # 构建 → cap sync → Gradle assembleRelease → 复制到 release/
```

如已收到 QA 定版的 `dist/`，改用 `npm.cmd run android:apk -- --release --skip-build`，保留同步步骤。Release 签名、校验和原生限制见 [`docs/android.md`](docs/android.md)。

### 30 秒体验路径

1. 打开书库，点击任意一本书的封面（或「开始阅读 / 继续阅读」）进入阅读；用滚轮 / 方向键向下阅读 20–30 秒，然后返回并打开「阅读报告」查看真实产生的时长、读完字词与速度。
2. 点击顶栏 **AI 双语（翻译图标）**：未配置时会弹出 AI 配置面板。填写你的接口并「测试连接」→「保存」。
3. 选中一段文字，在选区浮层中高亮/写笔记/收藏生词/复制/多目标语言翻译，或点「翻译本段」「整段划线/整段笔记」；也可打开 AI 面板执行「翻译整章」「翻译可见段落」或在勾选确认后手动启动限定字符数的**前向预翻译**。
4. 返回并打开 **阅读报告** 查看真实产生的速度、时长、趋势与热力图；打开 **标注中心** 筛选/定位/编辑/删除标注与生词，并导出 Markdown/CSV。
5. 打开 *The Lantern Library* 体验英文两端对齐与**单词透镜**：点击单词上方的小字或单词本身查看悬浮词典；在「设置 → 英语阅读」切换 CEFR 等级（A1–C2）或开关透镜。
6. 在阅读器点击 **Aa** 打开排版面板：切换主题与 8 种字体，调节字号、字重、字间距、行距、段间距、首行缩进、对齐方式与版心宽度。
7. 在 **设置 → 数据管理** 导出完整 ZIP 备份；换浏览器/清空库后可导入预览并合并或显式清空还原。
8. 没有真实 API Key？可用内置本地 mock 联调（见下）。

### 用本地 mock 接口体验 AI 翻译

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run mock:ai       # http://127.0.0.1:8788
```

在 AI 设置中选择「自定义」或直接修改：
- **Base URL**：`http://127.0.0.1:8788/v1`
- **API Key**：留空（本地地址允许为空）
- **模型**：`mock-translator`
- 打开「流式输出」，目标语言「简体中文」。

mock 服务仅用于开发 / 验收：对 *The Lantern Library* 第一章开头的部分句子内置了较自然的中文译文，其余返回 `【模拟译文】` + 原文；模型名以 `-401/-404/-429/-500` 结尾（如 `mock-401`）可模拟错误响应。**它不调用任何真实模型，也不用于生产**。

## AI 翻译配置说明

| 预设 | Base URL | 推荐模型 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat`、`deepseek-reasoner` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini`、`gpt-4o`、`gpt-4.1-mini` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus`、`qwen-turbo`、`qwen-max` |
| Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-8k`、`kimi-latest` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash`、`glm-4-plus` |
| 硅基流动 | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct`、`deepseek-ai/DeepSeek-V3` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini`、`deepseek/deepseek-chat` |
| Ollama（本地） | `http://localhost:11434/v1` | `qwen2.5:7b`、`llama3.1:8b`（Key 可留空） |
| Command Code | `https://api.commandcode.ai/provider/v1` | `deepseek/deepseek-v4-flash`、`deepseek/deepseek-v4.1-flash`、`deepseek/deepseek-v4.1-flash-fast`、`moonshotai/Kimi-K3`、`z-ai/glm-5.3-flash`、`gpt-5.6-sol` |
| 自定义 | 任意 OpenAI 兼容地址 | 任意模型名 |

- 请求走 OpenAI 兼容的 `POST {baseUrl}/chat/completions`（若 Base URL 已以 `/chat/completions` 结尾则直接使用），支持流式 SSE 与非流式。
- **Command Code**：GOAT / Pro / Max / Team 或按量付费包含 Provider API，Go 套餐不支持（会收到 `403 upgrade_required`）。应用会自动为 `api.commandcode.ai` 的请求附带 `CommandCode-Session-Id` 请求头（每次请求生成新的合法会话 ID），无需手动配置。Claude 系列模型只支持 Anthropic 的 `/v1/messages`，本应用仅支持 OpenAI 兼容的 `/chat/completions`，请选择 DeepSeek、Kimi、GLM、GPT、Gemini 等支持该端点的模型。
- **密钥只保存在当前浏览器的 IndexedDB**（Android App 为 WebView 本地存储）；不会上传到任何 Read I.N.G 服务器，只会在翻译时随请求发送到**你自己配置的接口**。导出数据时 `apiKey` 字段被完全移除。
- 目标语言支持：简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español；译文按目标语言分别缓存。
- 自定义额外要求（如「保留术语原文，语气克制」）会加入翻译提示词。
- **CORS**：AI 接口必须允许浏览器 / WebView 直连（返回 `Access-Control-Allow-Origin`）；若遇到跨域错误，可改用支持浏览器 CORS 的服务商或自建代理。Ollama 需配置 `OLLAMA_ORIGINS`；手机上的 `localhost` 指手机自身，访问电脑上的服务请填写电脑局域网 IP。

## 排版与英文阅读

- **Aa 排版面板**：阅读主题、8 种正文字体（思源宋体、思源黑体、霞鹜文楷、系统默认、Lora、Inter、Instrument Serif、JetBrains Mono）、字号 15–30px、字重 300–700、字间距 0–0.20em、行距 1.4–2.4、段间距 0.4–2.4em、首行缩进（2 字符，开启时自动关闭首字下沉）、左对齐/两端对齐、版心宽度 560–900px、显示 AI 译文开关。所有调整即时生效并自动保存。
- **字体回退**：英文类字体（Lora / Inter / Instrument Serif / JetBrains Mono）不包含中文字形，中文会自动回退到思源宋体/思源黑体；霞鹜文楷使用离线字体包；全部字体随应用打包，无需联网。
- **英文两端对齐**：英文书正文标记 `lang="en"`，`text-align: justify` + `hyphens: auto` 自动断词，左右边缘齐平、末行左对齐；可在 Aa 面板切换为左对齐。中文书两端对齐使用 `text-justify: inter-ideograph`。
- **单词透镜（Word Lens）**：内置离线 **标准 CEFR 词表**（`src/lib/wordLensData.json`，来自 CEFR-J Vocabulary Profile A1–B2 与 Octanove Vocabulary Profile C1/C2，经 WordMaster 提供中文释义、音标与例句；另加 57 条原创文学补词），合并 **8,276 词**（A1 861 / A2 1,143 / B1 2,072 / B2 2,392 / C1 924 / C2 884），支持常见屈折形式（复数、过去式、进行时、所有格等）。透镜标注**当前等级及以上**的词汇：选 B1 会显示 B1–C2（*The Lantern Library* 五章可标注不同词数约 138 个，包含 *irreplaceable*、*fathomless* 等生僻词），选 C1 只显示 C1–C2，选 C2 只显示 C2；等级越低标注越密（A1 约 453 个）。点击标注或键盘 Enter/Space 打开悬浮词典（徽章显示该词自身级别，如 `B1 词汇` / `C2 词汇`）；点击外部、Esc、滚动或切换章节自动关闭。
- **设置 → 英语阅读**：按 CEFR 选择英语水平（A1 / A2 / B1 / B2 / C1 / C2，默认 B1）与「显示单词透镜」开关，点击即保存；设置页不会因这些操作丢失 AI 面板里未保存的输入。旧版本存储的 beginner / intermediate / advanced 会自动映射为 A2 / B1 / C1。
- **数据来源与许可**：CEFR 分级数据来自 CEFR-J Vocabulary Profile（© Tono Laboratory, TUFS）与 Octanove Vocabulary Profile C1/C2（CC BY-SA 4.0），中文释义、音标与例句来自 WordMaster Word Lists（README 声明 MIT）；详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
- 词典是面向阅读辅助的精简文学/常用词表，不是完整英汉词典；可通过扩展 `src/lib/wordLens.ts` 继续增补词条。

## 阅读速度与统计口径

- **活跃阅读时间**：阅读器页面可见、未空闲超时且用户有滚动/触摸/按键等交互的时间。空闲超过设定阈值（默认 90 秒，可设 30–600 秒）自动暂停，再次交互恢复；切换后台/锁屏期间不计时。阅读界面不显示计时控件或手动暂停按钮，所有计时自动进行。
- **读完字词数**：按阅读前沿（视口约 72% 高度阅读线）越过的段落累计 `wordEnd`；每章记录历史最大前沿，**翻回重读、跳章、恢复位置都不会重复计入或补计**。CJK 字符逐字计 1，拉丁/数字词按词计 1。
- **阅读速度** = 区间内新读完字词数 ÷ 活跃阅读分钟数（`wordsRead / (activeMs / 60000)`）；活跃不足 1 秒或字数为 0 时记 0，不参与最佳速度。
- **约当页数** = 字词数 ÷ 300（四舍五入），页面标注「按 300 字/页估算」。
- **连续阅读天数**：当天有活跃阅读即算一天；如果今天尚未阅读但昨天读过，当前连续天数从昨天起算，不会提前断签；历史最长连续天数按全部日期计算。
- **报告口径**：速度趋势与每日时长随「近 7 / 14 / 30 天」切换；时段分布、12 周热力图、书籍明细、最近记录与最佳单日速度为全量口径；「本周」固定近 7 天。
- 所有统计均来自真实会话记录；没有阅读时显示 0 / `--` 与引导，不生成假数据。导出的 JSON 包含会话、进度、书库元数据与统计快照，不含 API Key、书籍正文和译文缓存。
- 该速度是面向自我量化的近似指标，不是眼动/神经科学测量。

## 音量键、返回键与原生能力（Android App）

| 操作 | 行为 |
| --- | --- |
| 音量下键（阅读器内） | **下一页**：向下翻一屏（视口高度 85%）；接近章末时进入下一章顶部 |
| 音量上键（阅读器内） | **上一页**：向上翻一屏；接近章首时回到上一章底部 |
| 音量键（书库 / 报告 / 设置） | 保留系统音量调节 |
| 返回键 | 有弹层/抽屉时先关闭（等价 Esc）；否则返回上一页；书库根路由退出 App |
| 导出数据（报告 / 设置） | 浏览器：下载 JSON；Android App：写入缓存并打开系统分享面板，可保存到文件或分享 |

- 音量键在阅读器内被原生层消费，不弹出系统音量条；长按不连续翻页，快速连按可连续翻页。弹层/抽屉/AI 面板打开或输入框聚焦时事件被忽略，不翻页。音量键事件视为真实交互，可恢复空闲自动暂停并正常计入字数与速度。
- 原生侧实现位于 `android/app/src/main/java/com/readest/reader/MainActivity.java`；Web 端监听事件 `readest:volume-key`（`detail.direction: 'next' | 'prev'`）。
- **未实机验证**：当前环境无 Android 真机/模拟器；v1.2.0 的 PDF 页面在 WebView 中的渲染与音量键翻页、原生系统 TTS、返回键、系统分享面板和覆盖升级仍需设备复核。

## 测试与验收

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"

npm.cmd test             # Vitest 单元/组件测试
npm.cmd run typecheck    # TypeScript 严格检查
npm.cmd run build        # 生产构建
npm.cmd run mock:ai      # 本地 mock AI（另开终端）
npm.cmd run preview -- --host 127.0.0.1 --port 4173
npm.cmd run pwa:verify   # 针对 preview 地址校验 PWA（脚本可传 URL）
node scripts/qa-v160.mjs # 粘贴文本 / DOCX / RTF 定向验收（自动启动 preview 4296）
node scripts/qa-v170.mjs # 书库离线全文搜索回归（自动启动 preview 4297）
node scripts/qa-v180.mjs # 新功能定向验收（移动导航 / IME 搜索 / 文案整理，自动启动 preview 4298）
npm.cmd run e2e          # 全链路浏览器验收（自动启动/关闭 preview 与 mock，全新 profile，约 7 分钟）
```

**v1.8.0 验收（本地交付）**：类型检查通过；Vitest 共 **26 个测试文件 / 404 项**（新增 `tests/core-library-search-ui.test.tsx` 3 项：提交序号跳过防抖、切词立即 abort 且隐藏旧结果、清空卸载 abort）。Edge 定向 QA `scripts/qa-v180.mjs` **6/6 步、21/21 断言**（版本 v1.8.0 / 旧库 DB v5 无迁移；CDP 真实 composition 事件 g→guang→光 上屏 51ms 出 9 条高亮结果、快速切词无旧结果；14 类旧冗长文案移除且范围/PDF/口径/密钥/无释义保存/空态提示保留；390px 4 列 93px、每项 93×50px，320px 4 列 75.5px、每项 76×50px，同一行无溢出/截断，触摸 4 项导航正确；键盘 Tab 聚焦「标注中心」focus-visible `solid 2px`、offset `-2px`，Enter 进 `#/notebook`；runtime 0 异常）。回归 `qa-v170` **8/8 步 39/39 断言**（大库 4 本 / 10,104 段 / 952,362 字符，稀有词纯耗时 3.3ms、输入到渲染 286ms）、`qa-v160` **7/7 步 30/30 断言**、`qa-v140` **14/14 步 97/97 断言**、`qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、PWA 校验 **39/39**（`read-ing-shell-v1.8.0`）；完整 E2E **28/28 步、283/283 断言通过**（441.4 秒；0 未预期 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新；E2E 的 A3/A4/C12b 旧文案断言随 C 更新为新精简文案，其余断言未放宽）。APK：`release/Read-ING-Android-v1.8.0.apk`（**41,756,615 字节 / 39.82 MB**，SHA-256 `d2d7c4b1b4162cc9157cae52589f6592d5b68b279baa650faf5eb9cf21e5fb1c`，`versionCode 12` / `versionName 1.8.0`，v1/v2 签名与 zipalign 通过，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`，`assets/public` 与定版 `dist/` 528/528 一致，dist 528 文件，`index.html` SHA-256 `8a70101225506a0cde03d787b2ca43d77bcf31eb369c742694eac7cdd5316ceb`，入口 JS `index-B-kRrtGB.js`，CSS `index-B3hQ_-0P.css`）。完整记录见 `release/verify-apk-v1.8.0.txt`、[`docs/qa-v180-report.md`](docs/qa-v180-report.md) 与 [`docs/android.md`](docs/android.md)。**Android 真机未实测；IME 为 Chromium CDP 合成 composition 事件而非实际系统输入法/软键盘；D/E/F 未实现（见 handoff）；自动化触摸/AI/TTS 使用模拟与本地 mock。**

**v1.7.0 验收（历史记录）**：类型检查通过；Vitest 共 **25 个测试文件 / 401 项**（新增 `tests/core-library-search.test.ts` 17 项，扩展 `core-version` 到 1.7.0 / versionCode 11 / SW v1.7.0）；Edge 定向 QA `scripts/qa-v170.mjs` **8/8 步、39/39 断言**（入口/旧库 DB v5、中文「光」跨书 9 条 + 滚动布局 `chapter=5&block=3` 定位 `top=83px`、英文 `LANTERN` 2 条 + 分页布局第 2 页包含目标块、PDF 跳过提示、导入/删除/恢复示例书一致、10 章 / 10,000 段大库性能与限制、快速切换 4 个关键词最终一致、390×844 移动无溢出与触摸跳转；0 运行期异常）；回归 `qa-v160` **7/7 步、30/30 断言**、`qa-v140` **14/14 步、97/97 断言**、`qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、PWA 校验 **39/39**（`read-ing-shell-v1.7.0`）；完整浏览器回归 `scripts/e2e.mjs` **28/28 步、283/283 断言通过**（433.6 秒，0 意外 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）。大库实测（3 本示例书 + 1 本 10 章大型 TXT：4 本 / 10,104 段 / 952,362 字符）：全量扫描稀有词纯耗时 **4.6ms**、输入到结果渲染 **300ms**（含 140ms 防抖）；高频词 `lantern` 命中 22 条（大书按单本上限截断为 20 条）、仅扫描 124 段、纯耗时约 0.2ms；单测 10,000 段 / 928,040 字符冷查询 4–11ms / 缓存命中 2–5ms。APK：`release/Read-ING-Android-v1.7.0.apk`（**41,760,243 字节 / 39.83 MB**，SHA-256 `99959f184015b4cc3c6a2b42d38884f3f5b9591123f7987df6241c853b8becb1`，`versionCode 11` / `versionName 1.7.0`，v1/v2 签名与 zipalign 通过，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`，`assets/public` 与定版 `dist/` 528/528 一致，dist 528 文件，`index.html` SHA-256 `08a3af136d62069a9daa0a6fc0d5c0d3607d3d2bb00875bf460dadec68437910`）。完整记录见 `release/verify-apk-v1.7.0.txt`、[`docs/qa-v170-report.md`](docs/qa-v170-report.md) 与 [`docs/android.md`](docs/android.md)。**Android 真机未实测；书库全文搜索仅在桌面 Edge + 390×844 移动视口验证；自动化触摸/AI/TTS 使用模拟与本地 mock（见已知边界）。**

**v1.6.0 验收（历史记录）**：类型检查通过；Vitest 共 **24 个测试文件 / 384 项**（新增 `core-import-formats` 12 项，扩展 `core-app`/`core-backup`/`core-parsers`/`core-version`）；Edge 定向 QA `scripts/qa-v160.mjs` **7/7 步、30/30 断言**（粘贴文本空正文报错与本地入库/阅读/字面标签转义；DOCX/RTF 导入与书卡角标、阅读器渲染/脚本不执行、原始字节哈希；损坏 DOCX 可读错误且书库不变；ZIP 备份含 DOCX/RTF 并删除后合并还原；390×844 移动端书库与弹窗无横向溢出）；回归 `qa-v140` **14/14 步、97/97 断言**、`qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、PWA 校验 **39/39**（`read-ing-shell-v1.6.0`）；完整浏览器回归 `scripts/e2e.mjs` **28/28 步、283/283 断言通过**（432.3 秒，0 意外 console/page/网络问题；30 次本地 mock AI 请求；截图刷新）。APK：`release/Read-ING-Android-v1.6.0.apk`（**41,755,969 字节 / 39.82 MB**，SHA-256 `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6`，`versionCode 10` / `versionName 1.6.0`，v1/v2 签名与 zipalign 通过，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`，`assets/public` 与定版 `dist/` 528/528 一致，dist 528 文件，`index.html` SHA-256 `ff1b9b5ab4827de252ab8681935a91794559bcbd27392c0f787047c138219361`）。完整记录见 `release/verify-apk-v1.6.0.txt` 与 [`docs/android.md`](docs/android.md)。**Android 真机未实测；DOCX/RTF 导入与粘贴文本仅在桌面 Edge + 390×844 移动视口验证；自动化触摸/AI/TTS 使用模拟与本地 mock（见已知边界）。**

**v1.5.0 验收（历史记录）**：类型检查通过；Vitest 共 **23 个测试文件 / 370 项**（新增 `core-notebook` 6、`core-backup` 20、`core-vocabulary` 7、`core-translation-batch` 8，并扩展 DB v5/版本单一来源/SW 版本同步）；Edge 定向 QA `scripts/qa-v140.mjs` **14/14 步、97/97 断言**（真实 ZIP 导出→干净库清空还原全部 7 种格式书/PDF/设置/进度/会话/新旧标注/译文/生词本；已有库合并不覆盖与重复幂等；旧 JSON 合并；损坏/路径穿越/重复条目/伪造大小/压缩炸弹/版本过新/引用完整性恶意 ZIP 全部拒绝且库不变；标注中心筛选/定位/编辑/删除；生词本状态/多语言离线查词/CEFR/导出；前向预翻译显式确认、暂停取消、批量成功与坏响应回退逐段；移动视口无三钮 + 触摸选区 + contextmenu 抑制 + 显式复制）；回归 `qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、PWA 校验 **39/39**（`read-ing-shell-v1.5.0`）；完整浏览器回归 `scripts/e2e.mjs` 结果见下文验证记录。APK：`release/Read-ING-Android-v1.5.0.apk`（41,748,673 字节，SHA-256 `19dad4c27962f77786b2f22324bcc5610bc44e395a4961d21c0296404c21a1e7`，`versionCode 9` / `versionName 1.5.0`，`assets/public` 与定版 `dist/` 528/528 一致）。完整浏览器回归 `scripts/e2e.mjs` **28/28 步、283/283 断言通过**（0 意外 console/page/网络问题；30 次本地 mock AI 请求；截图刷新）。完整记录见 `release/verify-apk-v1.5.0.txt` 与 [`docs/android.md`](docs/android.md)。**Android 真机未实测；自动化触摸与前向预翻译/AI 请求使用 PointerEvent/Range 与本地 mock（见已知边界）。**

**v1.3.0 验收（历史记录）**：类型检查通过，Vitest **326/326**（19 个测试文件）；Edge 定向 QA `scripts/qa-v130.mjs` **78/78**；回归 `qa-v120` **71/71**、断网 PWA `5/5`、PWA 校验 **39/39**；完整浏览器回归 **28/28 步、283/283 断言**；APK `release/Read-ING-Android-v1.3.0.apk`（41,708,124 字节，SHA-256 `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61`，`versionCode 7`，528/528 包内资源一致）。**Android 真机未实测；自动化触摸与朗读均为模拟。**

**v1.2.0 验收记录**：类型检查通过，Vitest **290/290**（17 个测试文件）；Edge 定向 QA `scripts/qa-v120.mjs` **71/71**（14 步，覆盖侧栏/设置页版本显示 `v1.2.0`、移动端阅读器顶栏、PDF 导入/渲染/翻页/缩放/页码跳转/恢复、损坏与加密 PDF 提示、TXT 回归、中英朗读状态流、无语音/仅在线音色提示与移动端 390×844）；**完整浏览器回归 `scripts/e2e.mjs` 28/28 步、283/283 断言全部通过**（约 440 秒，含 A1 侧栏版本、D20 设置页版本与 E21 移动端 15/15）；PWA 断网实测 `scripts/qa-v120-offline.mjs` **5/5**（断网后导入并渲染 PDF 第 1、2 页）；PWA 校验 **39/39**。完整记录见 `release/verify-apk-v1.2.0.txt` 与 [`docs/android.md`](docs/android.md)。**朗读自动化使用 mock 的 `speechSynthesis` 验证状态流，未真实发声**；Android 本地签名包的静态校验已完成，设备验收未验证。

**v1.1.0 验收记录**：类型检查通过，Vitest **257/257**，浏览器 E2E **28/28 步、283/283 断言**，功能定向 **7/7 步、57/57 断言**，AI 定向 **8/8 步、53/53 断言**，PWA **39/39**。详见 [`docs/qa-report.md`](docs/qa-report.md)。Android 本地签名包的静态校验已完成，设备验收未验证。

以下数量为 v1.0.2 发布记录（另有注明的以所标版本为准）。

- **单元测试**：12 个测试文件、**232 项**全部通过，覆盖字数口径、解析器（EPUB/TXT（含 GBK/UTF-8/UTF-16）/MD）、统计引擎、AI 流式/错误映射（含 Command Code 预设、会话请求头与 403/400 错误）、IndexedDB 与 AppContext、示例书、tracker 计时/进度与音量键翻页辅助逻辑、单词透镜标准 CEFR 词表/阈值语义/屈折/样本覆盖与排版偏好规范化等。
- **v1.0.1 定向回归**：Command Code 配置与请求拦截（预设、`CommandCode-Session-Id`、403/400 错误、表单输入防回退）53/53 断言通过，脚本见 `scripts/qa-v101-ai-config.mjs`。
- **浏览器验收**：**E2E 28/28 步骤、283/283 断言全部通过**（439.5 秒 ≈ 7 分 20 秒，未预期 console/page/网络错误 0，Recharts 警告 0，本地 mock AI 请求 30 次）。覆盖首次书库、搜索筛选、TXT（含**真实 GBK 字节 TXT 导入与阅读**）/ MD / 真实 EPUB 导入与损坏文件、删除/恢复示例书、**书架封面中心点击进入阅读**、无底部计时 HUD 的 IndexedDB 真实计时/字数/速度（空闲自动暂停、位置恢复、回看不重复计）、8 字体与字重/字间距/段间距/首行缩进/对齐/版心、英文两端对齐与自动断词、**8,276 词标准 CEFR 词表单词透镜（A1–C2 六档阈值嵌套，默认 B1 含 C1/C2 生僻词，悬浮词典、开关与持久化）**、书签/划线/笔记、未配置引导与 mock AI 流式单段/整章翻译/取消/401 重试/多语言缓存、报告口径核对、导出脱敏、重置统计、键盘快捷键（`p` 已无效）、音量键事件模拟、移动端 390×844 触摸冒烟。完整证据与真实数据摘要见 [`docs/qa-report.md`](docs/qa-report.md)。
- **PWA**：`npm run pwa:verify` **39/39** 通过（新品牌 manifest、图标尺寸、Service Worker 注册、离线壳、原生环境不注册 SW）。
- **Android**：Gradle `assembleRelease` 构建成功、`apksigner` 验证通过、APK 内前端文件与最终 `dist/` 逐文件一致 337/337（最终值见 `release/build-info.json` 与 `release/verify-apk.txt`）。详见 [`docs/android.md`](docs/android.md)。
- **自动截图**：E2E 生成 **13 张**最终截图（`library.png`、`library-import.png`、`reader.png`、`reader-dark.png`、`reader-translation.png`、`reader-word-lens.png`、`reader-notes.png`、`stats.png`、`settings-ai.png`、`settings-english.png`、`mobile-library.png`、`mobile-reader.png`、`mobile-stats.png`），全部基于 Read I.N.G v1.0.1 最终构建与真实阅读会话；AI 译文由本地 mock 提供。

## 项目结构

```
D:\AI\app\reading
├─ src\
│  ├─ pages\            LibraryPage / ReaderPage / NotebookPage / StatsPage / SettingsPage / NotFoundPage
│  ├─ components\       Layout、BookCover、Modal、Toast、BookCard、charts\、reader\、AISettingsPanel 等
│  ├─ hooks\            useReadingTracker（真实计时、进度前沿、会话持久化）
│  ├─ lib\              words / stats / ai / db / defaults / pdf / paged / selection / notebook / backup / lexicon(+data) / vocabulary / translationBatch / tts / ttsEngines / parsers\ / samples\ / nativeExport / nativeShell
│  ├─ hooks\            useReadingTracker、usePagedReader、pagedBridge 等
│  ├─ store\            AppContext（IndexedDB 状态与全部读写）
│  ├─ styles\           tokens、base、layout、library、stats、settings、reader、pdf 等
│  ├─ types.ts / App.tsx / main.tsx
├─ tests\               Vitest 单测（含 PDF / TTS / 分页 / 选区 / 标注中心 / 备份 ZIP / 生词本 / 批量翻译与 tests/fixtures/ 样例 PDF）
├─ scripts\             mock-ai-server、e2e、qa-v101-ai-config、qa-v110-web、qa-v120、qa-v120-offline、qa-v130、qa-v140、qa-v160、qa-v170、qa-v180、copy-pdfjs-assets、generate-pdf-fixture、build-android、generate-brand-assets、verify-pwa
├─ android\             Capacitor Android 原生工程（含本地 TTS 插件 NativeTtsPlugin）
├─ resources\           图标与启动图源文件
├─ public\              manifest、Service Worker、PWA 图标、pdfjs\（PDF.js worker / CMap / 标准字体与许可证）
├─ release\             Read-ING-Android-v1.8.0.apk 及历史 v1.7.0/v1.6.0/v1.5.0/v1.3.0/v1.2.0 APK、校验与构建记录（历史版本 APK 保留）
├─ docs\                design-spec.md、qa-report.md、qa-v170-report.md、qa-v180-report.md、release-notes-v1.8.0.md、next-phase-handoff.md、readest-parity-plan.md、android.md、screenshots\
└─ .tools\node\         便携 Node 22（仅本机，不提交）
```

## 设计与文档

- 产品与体验设计基线：[`docs/design-spec.md`](docs/design-spec.md)
- 对标 Readest 功能计划：[`docs/readest-parity-plan.md`](docs/readest-parity-plan.md)
- 第三方数据与许可：[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
- Android 构建、安装、原生能力与限制：[`docs/android.md`](docs/android.md)
- QA 验收报告：[`docs/qa-v180-report.md`](docs/qa-v180-report.md)（v1.8.0 当前）、[`docs/qa-v170-report.md`](docs/qa-v170-report.md)（v1.7.0 全文搜索与性能实测）、[`docs/qa-report.md`](docs/qa-report.md)（v1.1.0 历史报告）
- 发布说明：[`docs/release-notes-v1.8.0.md`](docs/release-notes-v1.8.0.md)（当前）· [`docs/release-notes-v1.7.0.md`](docs/release-notes-v1.7.0.md)（历史）· 下一阶段交接（含 D/E/F 切片计划）：[`docs/next-phase-handoff.md`](docs/next-phase-handoff.md)
- 最终截图：`docs/screenshots/`

## 已知边界

- **格式**：支持无 DRM 重排 EPUB、TXT（UTF-8 / UTF-16 BOM / GBK·GB18030；Big5 为回退，部分文件可能被 GB18030 优先误判）、Markdown、HTML、FB2、CBZ、PDF、DOCX 与 RTF，并可在书库粘贴文本创建 TXT 书籍。复杂 EPUB 会统一排版；HTML 导入会移除原样式、脚本和非内嵌图片。不支持固定版式 EPUB、DRM 电子书、MOBI/AZW3、旧版 `.doc` 与加密 DOCX。
- **书库离线全文搜索（v1.7.0）**：仅字面子串匹配（中英文、英文大小写不敏感，每段首次命中，与书内搜索规则一致），**不支持正则、近似/模糊匹配、分词、跨段落整句匹配、搜索历史或持久化倒排索引**；为避免大库卡顿，全书库最多显示前 100 条（上限 200）、每本书最多 20 条，达到上限提前停止扫描并显示截断提示；输入防抖 140ms，新关键词会中止旧查询，每 160 段让出主线程；未命中可通过更短关键词缩小范围。v1.8.0 修复 IME：组合阶段输入框即时跟随，`compositionend` 最终值跳过防抖立即搜索，旧查询仍立即 abort 且旧结果隐藏；自动化用 Chromium CDP 合成真实 composition 事件验证（g→guang→光，上屏 51ms 出 9 条结果），**不是实际系统输入法/软键盘测试**，Android WebView 内的中文 IME/取消、结果深链跳转与大书库内存未真机验证。无文本层 PDF 不参与全文搜索（入口/空态/结果处明确提示已跳过数量），CBZ 仅图片不参与；旧书库无需迁移（DB 仍 v5），导入/删除/恢复后结果自动重算。实测性能见 [`docs/qa-v170-report.md`](docs/qa-v170-report.md) 与 [`docs/qa-v180-report.md`](docs/qa-v180-report.md)，不代表低端 Android 真机或数十万段超大书库。
- **DOCX / RTF / 粘贴文本（v1.6.0）**：DOCX/RTF 仅提取正文文本与基础结构（标题/列表/粗斜体下划线/换行；DOCX 另支持表格行，RTF 不支持表格），**不导入图片、页眉页脚、批注、公式、嵌入对象与分页/精确样式**；DOCX 中被删除的修订文字会被忽略，RTF 图片/域指令/字体表被跳过。DOCX 使用既有 JSZip 与项目 ZIP 安全校验（路径穿越、重复条目、分片/加密 ZIP、解压上限、压缩比、声明大小与本地头一致），RTF 为内存单遍解析；超大或嵌套过深的文件会被拒绝并给出中文原因，失败不会改动书库。粘贴文本以 UTF-8 TXT 原文保存（去掉 CRLF 归一化为 LF 写入 `bookFiles`），标题/作者可留空，单个文件不限制章节数但正文上限 2,000,000 字符。
- **CBZ 漫画**：按图片文件名的自然顺序逐页阅读，支持 JPEG、PNG、WebP、GIF。每册最多 **200 页**，解压后的图片总大小最多 **80 MiB（83,886,080 字节）**；漫画图片不做 OCR，书内搜索只匹配文本。
- **PDF**：单页 canvas 按原始页面外观渲染（每次仅保留当前页），不重排、不提取正文用于搜索或朗读；**不支持加密 PDF**（导入时提示已加密，不提供解密）、表单填写、注释编辑、文档内脚本与外部链接；扫描版页面只按图像显示，**不做 OCR**、无文本层；原始字节整份存入 IndexedDB，受浏览器/WebView 存储配额限制，超大 PDF 可能导入失败；进度按页码记录，不写阅读时长。WebView 中的渲染性能与大页面内存未在真机验证。
- **分页与选区标注（v1.3.0+）**：左右翻页仅用于文本阅读器（CBZ 漫画保持原阅读方式，PDF 使用独立固定页阅读器）；分页由 CSS 多栏驱动，常规段落整体成页，超过单页高度的超长段落/代码块/图片会被多栏拆分；分页模式下选区限制在当前页（可跨段），不支持跨页连续拖选；重新分页时按锚点段落所在页恢复，极端情况下（被拆分块）可能定位到该块起始页。选区锚点基于当前书源 DOM 文本偏移（忽略单词透镜的 ruby 注释文字），若原书内容本身被替换或重排锚点不会自动迁移。旧版整段划线/笔记/书签不再有每段下方常驻按钮，统一从选区浮层的「整段」操作进入；目录抽屉与标注中心仍可查看、定位、删除。
- **标注中心 / 备份 / 生词本 / 翻译（v1.5.0）**：ZIP 备份是本机存档文件，不含云端同步与加密；单文件/解压总量有上限（128 MiB / 256 MiB、512 条目、压缩比 100），解压后大小上限见 `src/lib/backup.ts`；旧版 JSON 仅含元数据，无法恢复书籍正文。已有书库合并时，相同 ID 的书籍及其进度/标注/选区/译文/生词跳过，设置与 AI Key 保留；清空还原会移除当前全部书籍与记录，但保留同服务商/同地址的本机 API Key。导入的书籍 HTML 会再次净化，PDF 等原始字节校验格式头；完整备份中的凭据字段（apiKey/token/secret/credentials 等）在导出前递归剔除。原生 ActionMode 菜单清空仅静态核验，未在 Android 真机验证；部分 ROM 可能仍显示空工具栏或系统复制（若出现可先用浮层复制或反馈）。生词本/多语言候选中的多语言释义来自项目原创小型基础词表（约 64 条）与既有 CEFR 数据，不是完整词典；无释义条目可保存；不自动联网。前向预翻译按字符窗口而非整页/整书，仅 UI 手动确认后调用用户配置的 API，可能产生用户自行承担的费用；不支持取消底层已发出的网络请求计费（取消会中止客户端等待并保留已完成缓存），token 估算为保守近似，极小上下文/代理模型可能需缩小窗口；批次格式异常时回退逐段。
- **朗读**：仅文本阅读器提供；使用设备/浏览器的系统语音，不接入云端 TTS。Android App 优先调用原生系统 TTS（`NativeTtsPlugin`），设备缺少中文/英文语音包时会提示而没有声音；原生端“继续”会重读当前分块（系统 TTS 无暂停点恢复）。浏览器端使用 Web Speech API，若只有在线音色，面板会显示联网提示；自动化验收使用 mock `speechSynthesis`，未真实发声。
- **对标 Readest**：完整差距 backlog（按上游 v0.12.26 的 README/Release/文档调研，逐项标注已实现/部分/未实现、依赖、阶段与验收定义，并说明 AGPL-3.0 影响与独立实现原则）见 [`docs/readest-parity-plan.md`](docs/readest-parity-plan.md)；MOBI/KF8、词典包导入、Notebook/手写、有声书与 Read-Along、OPDS、并行阅读、网络同步、第三方集成等仍待后续阶段。
- **英文排版与词典**：自动断词由浏览器/WebView 的 `hyphens: auto` 支持程度决定（Android WebView 各版本可能略有差异）；单词透镜词表为基于标准 CEFR 词表整理的 8,276 词离线精选词表（非完整词典，无发音音频），仅标注当前 CEFR 等级及以上的词条；混合语言书籍按中文书处理（不启用透镜）。
- **AI 协议**：仅支持 OpenAI 兼容 Chat Completions（含流式）；不支持 Anthropic 原生 Messages 协议或需要特殊签名的云厂商私有协议。浏览器直连接口需要对方允许 CORS。
- **数据存储**：全部数据保存在当前浏览器 / App WebView 的 IndexedDB（当前 schema v5）中；清除站点数据、卸载 App 或更换设备会丢失数据。请使用「设置 → 数据管理 → 导出完整备份（ZIP）」备份全部书籍原始字节、PDF、进度、会话、脱敏设置、新旧标注、书签、译文与生词本，再在目标设备导入；旧的「导出数据」JSON 仅含元数据/进度/统计，不能恢复书籍正文，但可合并导入兼容。APK 与 PWA 的数据互不互通。
- **统计**：阅读速度为近似量化口径；页数为按 300 字/页估算，并非真实印刷页码。
- **移动导航 / IME / 文案（v1.8.0）**：底部 4 项同一行在 Edge 390×844 与 320×568 移动视口验证（93×50 / 76×50px、≥44px、focus-visible 2px），Android 真机安全区/触摸/读屏未验证；IME 为 Chromium CDP 合成真实 composition 事件，不等于真实中文系统输入法/软键盘；文案精简只改可见说明文本，未改用户标注/笔记数据逻辑与源码注释。**未实现**：MOBI/KF8（仅评估候选 foliate-js 1.0.1 MIT 元数据，未捆绑；DRM 明确不支持）、AI 就本书对话（RAG）、Yomitan/自定义词典包导入、逐词 AI 释义、新词典数据；无新后台/付费 AI 请求。切片计划见 [`docs/next-phase-handoff.md`](docs/next-phase-handoff.md) 第 6 节。
- **Android**：未在真机/模拟器上安装实测；v1.8.0 的底部导航/IME/文案、v1.7.0 的书库离线全文搜索仅在桌面 Edge 与 390×844（及 v1.8.0 320×568）移动视口验证，Android WebView 内的中文输入法组合输入/删除/取消、搜索结果深链跳转与滚动/分页/极长段落定位、大书库内存与主线程表现、旧库 v5 覆盖升级未真机复核；v1.6.0 的 DOCX/RTF 导入与粘贴文本弹窗仅在桌面 Edge 与 390×844 移动视口验证，Android WebView 内的文件选择器 MIME 过滤、系统文件 URI 读取、大 DOCX 解压内存与中文输入法粘贴未真机复核；v1.5.0 的原生 ActionMode 菜单清空效果与各厂商 WebView/ROM 差异、触摸选择手柄与选区浮层/轻扫翻页冲突、前向预翻译/批量网络请求在 WebView 生命周期下的表现、DB v4→v5 真机迁移与覆盖升级数据保留、分页重排性能、PDF 渲染性能与内存、原生系统 TTS 与语音包发现、系统音量键、返回键、分享面板需真机复核。UI 自动化在桌面 Edge 与 390×844 移动视口中运行；触摸选区/轻扫为 `PointerEvent`/`Range` 模拟，不是真实 Android 系统选择手柄；AI/前向预翻译使用本地 mock 接口，未调用真实付费模型。`allowBackup=false`，不参与系统云备份。阅读器内调音量需离开阅读器。
- **AI 配置**：切换应用内「服务商」预设会按预设填入 Base URL 与推荐模型（API Key 不会被清空）；手动填写的未保存内容在保存阅读偏好等其他设置时不会被覆盖，但只有点击「保存设置」后才会持久化。
- **签名**：`release/Read-ING-Android-v1.2.0.apk` 及 v1.0.2 / v1.1.0 均使用同一专用 Release keystore 签名；覆盖升级须延用该签名。
- **示例内容与素材**：三本示例书、封面、图标、启动图均为本项目原创；不含任何第三方专有素材。项目与同名开源项目无关联，未使用其代码或资源。

## 说明

Read I.N.G 是为本任务从零设计与实现的完整产品原型（设计基线、核心逻辑、UI、阅读器、Android 打包、测试与验收均在本仓库内）。如需扩展 MOBI/KF8、Anthropic 原生协议、账号同步或正式上架，请以本仓库现有模块边界为基础迭代。
