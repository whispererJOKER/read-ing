# 下一阶段 Handoff（v1.7.0 已交付后）

> 供新一轮会话最短上下文使用。完成于 2026-12-30；当前发布版本 **1.7.0 / versionCode 11**，已交付 **L1 核心切片：书库离线全文搜索**（独立原创、无新增依赖、无新增数据源、无 DB 迁移，仍为 DB v5）。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` 的 `version`（1.7.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.7.0'`、Android `build.gradle` `versionName`；`versionCode 11`；`scripts/e2e.mjs` 固定断言 `v1.7.0`。
- 不可违反：**不复制 Readest（AGPL-3.0）应用代码/界面文本/素材/迁移脚本**；不改本项目许可证；新数据源/组件必须可核源、许可证兼容并更新 `THIRD_PARTY_NOTICES.md`（v1.7.0 未新增依赖与数据源；搜索为原创实现，复用既有浏览器 API 与项目内书内搜索规则）。
- 不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点。书库全文搜索**完全离线**，不发起任何网络请求。
- 已发布或历史 APK 不覆盖：`v1.6.0`（`08d885d`，APK SHA-256 `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6`）、`v1.5.0`（`4e63bba`，`19dad4c2…1a1e7`）、`v1.3.0`（`b147497b…8f61`）、`v1.2.0`（`c4967dae…5e`）、`v1.1.1`（本地未跟踪，`7e294490…f716f`，不要纳入提交）。
- 本机无 Android 真机/模拟器：原生/触摸/WebView/中文 IME 行为如实标注「未真机验证」；Android 构建工具：JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`、SDK `…\android-sdk`、Node `D:\AI\app\reading\.tools\node`、git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`、Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`。
- 预翻译定义恒定：从当前位置向后最多 5000 字符（非页），默认短窗口、可取消、缓存（v1.5.0 已实现，勿回退）。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

Stores：`books`、`progress`、`sessions`、`translations`、`annotations`（旧整段高亮/笔记/书签）、`settings`、`pdfFiles`、`bookFiles`（v4+ 非 PDF 原始字节）、`selectionAnnotations`（v3+ 选区标注）、`vocabulary`（v5 生词本，`keyPath:id` + `byBook`）。
- v1.7.0 **未升级 DB 版本、未新增 store、未改动书籍/备份 schema**：仍为 v5；旧库 v2/v3/v4/v5 直接可用。书库全文搜索直接读取 `books` 的 `chapters[].blocks[].text`，仅在内存按 `chapters` 数组用 `WeakMap` 懒缓存小写文本（刷新即丢，不持久化、不导出、不占 IndexedDB）。
- `BookFormat` 保持 10 种（`epub/txt/md/sample/html/fb2/cbz/pdf/docx/rtf`）；PDF 为 0 章 + 页码进度，**无文本层 PDF 不参与全文搜索**（搜索跳过并在界面提示数量）。
- `deleteBook` 单事务级联清理：progress / annotations / selectionAnnotations / translations / pdfFiles / bookFiles / vocabulary；保留历史 sessions。
- 完整备份（`src/lib/backup.ts`，schemaVersion 1）文件：`read-ing-backup.json` + `data/{settings,books,progress,sessions,annotations,selectionAnnotations,translations,vocabulary}.json` + `files/books/<id>.<ext>`（含 `.docx` / `.rtf`；PDF 字节）。AI Key/token/secret/credentials 导出前递归剔除；v1.7.0 无需修改备份格式。
- 旧 JSON（v1 元数据）导入仅合并；缺失 `selectionAnnotations`/`vocabulary` 字段兼容；不能清空还原。

## 3. v1.7.0 关键实现位置

- 搜索纯函数：`src/lib/search.ts` — 既有 `searchBook`（书内搜索）行为不变，抽出共享 `buildSnippet`；新增 `searchLibrary(books, query, options)`、`getLibrarySearchScope(books)`、`LibrarySearchResult` / `LibrarySearchResponse` / `LibrarySearchOptions`：
  - 字面子串匹配（`toLowerCase()` + `indexOf`，中英文均可，英文大小写不敏感，每段首次命中，与书内搜索一致）；
  - `WeakMap<Chapter[], BookTextIndex>` 缓存每本书扁平化的小写正文（`chapters` 数组替换即自动失效，导入/删除/还原后结果一致）；
  - 默认 `limit=100`（上限 200）、`perBookLimit=20`，达到全库上限立即停止；单本达到上限后跳过该书剩余段落并标记 `perBookTruncated`；
  - 每 160 段经 `MessageChannel`（回退 `setTimeout`）让出主线程并回调 `onChunk`；段落/书籍/分块间检查 `AbortSignal`，中止返回 `aborted=true` 与已扫描的局部结果（UI 丢弃）；
  - 跳过 `format==='pdf'` 与空章节/缺字段异常旧书，响应返回 `pdfCount`、`scannedBooks`、`scannedBlocks`、`scannedChars`、`booksWithHits`、`durationMs`、`truncated`、`perBookTruncated`。
- UI：`src/components/LibrarySearchPanel.tsx` — 全文搜索面板（140ms 防抖 + `AbortController` 取消旧查询；空态范围统计/离线与上限说明/PDF 提示/示例词；loading / error / empty / 结果按书分组；`data-testid` 钩子：`library-search-intro`、`library-search-scope`、`library-search-pdf-note`、`library-search-loading`、`library-search-empty`、`library-search-pdf-inline`、`library-search-summary`（含 `data-duration-ms/scanned-books/scanned-blocks/scanned-chars/result-count/books-with-hits/truncated`）、`library-search-limit-note`、`library-search-results`、`library-search-result`（含 `data-book-id/chapter-index/block-id/result-index`））。
- 高亮复用：`src/components/SnippetMark.tsx` — 纯文本 + 单个 `<mark>` 安全渲染；`BookSearchPanel` 保留 `reader-search-mark` 类名，书库结果使用 `lib-search-mark`。
- 书库入口：`src/pages/LibraryPage.tsx` — 搜索框上方「书目 / 全文」分段切换（`data-testid="library-search-mode-book" / "library-search-mode-full"`，`aria-pressed`）；默认书目保持既有 metadata 搜索/筛选、旧 E2E 不变；全文模式以 `LibrarySearchPanel` 替换 Hero/今日脉搏/书架区域；导入/粘贴回调在全文模式下保留关键词（结果随 `books` 自动刷新），书目模式仍按旧逻辑清理不匹配关键词。
- 跳转：结果链接 `/read/:bookId?chapter=${chapterIndex}&block=${blockId}` → 复用 `ReaderPage` 的 `parseReaderTarget`、`externalTarget` effect、`jumpToBlock`（`scrollContainerToBlock` / `PagedBridge.goToBlock`）与 `flashSourceBlock`；`ReaderPage` 本题未改。
- 样式：`src/styles/library.css` 末尾 `v1.7.0 · 书库全文搜索入口与结果面板`（模式切换、面板、分组、摘要 `<mark>`、390px 响应式、隐藏 WebKit 原生 search cancel 图标消除双 X）；`.lib-actions` 改用 `align-items: flex-end` 对齐模式切换 + 输入框与粘贴/导入按钮。
- 版本/构建：`package.json` & `package-lock.json` 1.7.0；`public/sw.js` `SW_VERSION='v1.7.0'`；`android/app/build.gradle` `versionCode 11`；`tests/core-version.test.ts`、`scripts/e2e.mjs` 同步。
- 测试与 QA：`tests/core-library-search.test.ts`（17 项）；`scripts/qa-v170.mjs`（8 步 / 39 断言，Edge 真实预览 4297）；截图 `docs/screenshots/v170-*.png`（11 张：fulltext-intro、fulltext-zh-results、fulltext-scroll-jump、fulltext-page-jump、fulltext-pdf-note、fulltext-import-refresh、fulltext-restored、fulltext-large、fulltext-limit、mobile-search-results、mobile-search-jump）；记录 `docs/qa-v170-report.md`、`docs/release-notes-v1.7.0.md`。

## 4. 验证命令与最终结果

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v170.mjs        # 新功能：书库离线全文搜索（Edge + 本地 preview 4297）
node scripts/qa-v160.mjs        # 粘贴文本/DOCX/RTF 回归（preview 4296）
node scripts/qa-v140.mjs        # 标注中心/备份/生词本/预翻译回归（preview 4294 + mock 8794）
node scripts/qa-v130.mjs        # 分页 + 选区标注回归
node scripts/qa-v120.mjs        # PDF/TTS/TXT 回归
node scripts/qa-v120-offline.mjs
# verify-pwa 需 preview：node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs            # 完整回归（约 7-8 分钟；会刷新 docs/screenshots/）
```

v1.7.0 实测（2026-12-30）：
- 单测：**25 文件 / 401 项通过**（新增 `tests/core-library-search.test.ts` 17 项；`core-version` 更新为 1.7.0 / versionCode 11 / SW 同步）。
- 定向 QA：`qa-v170` **8/8 步 / 39/39 断言**（入口/旧库 DB v5、中文跨书「光」9 条 + 滚动布局 `chapter=5&block=3` 定位 `top=83px`、英文 `LANTERN` 2 条 + 分页布局第 2 页可见块含目标块、PDF 跳过提示、导入/删除/恢复示例书一致、10 章/10,000 段大书性能与上限、快速切换 4 关键词最终一致、390×844 移动无溢出且触摸跳转成功；0 运行期异常）。
- 大库实测：书库 4 本 / **10,104 段 / 952,362 字符**（含 10 章大型 TXT：10,000 段 / 927,824 字符）；全量扫描稀有词纯耗时 **4.6ms**、输入到结果渲染 **300ms**（含 140ms 防抖与 Playwright 等待）；高频词 `lantern` 命中 22 条（大书截断 20 + 示例书 2）、仅扫描 124 段、纯耗时约 0.2ms；单测 10,000 段 / 928,040 字符冷查询 4–11ms / 缓存 2–5ms。
- 回归：`qa-v140` **14/14 步 / 97/97 断言**；`qa-v130` **78/78**；`qa-v120` **71/71**；`qa-v120-offline` **5/5**；`verify-pwa` **39/39**（`read-ing-shell-v1.7.0`）。
- 完整 E2E（最终 dist 构建后）：**28/28 步 / 283/283 断言通过（433.6 秒；0 意外 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）**。
- APK：`release/Read-ING-Android-v1.7.0.apk`，**41,760,243 字节（39.83 MB）**，SHA-256 `99959f184015b4cc3c6a2b42d38884f3f5b9591123f7987df6241c853b8becb1`（sidecar 一致），`versionCode 11` / `versionName 1.7.0`，v1/v2 签名有效、证书 `6f13d7f1…8266a`（与 v1.0.2–v1.6.0 相同），`zipalign -c -P 16 4` 通过；ZIP 995 文件 / 解压总计 52,269,845 字节；`assets/public` 与定版 `dist/` **528/528** 一致（dist 528 文件，`index.html` SHA-256 `08a3af136d62069a9daa0a6fc0d5c0d3607d3d2bb00875bf460dadec68437910`，入口 JS `index-CTSBAif2.js`，CSS `index-CkrzRlDu.css`，PDF 分片 `pdf-z6sF223D.js`）；`pdfjs/` 189 文件；审计 `release/verify-apk-v1.7.0.txt`、`.tools/apk-audit-v170.txt`；构建日志 `release/build-android-v1.7.0.log`、`release/build-info-v1.7.0.json`；Gradle `BUILD SUCCESSFUL in 25s`（229 actionable tasks: 46 executed / 183 up-to-date；gradle 25.8s、cap sync 1.3s）。

构建 APK（需先完成 QA 定版 `dist/`）：

```powershell
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
$env:ANDROID_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk"
node scripts/build-android.mjs --release --skip-build
```

## 5. 下轮 backlog（按 `docs/readest-parity-plan.md`；L1 核心已完成）

1. L1 后续（正则/近似/模糊匹配、搜索历史、按章分组折叠、十万段级持久化倒排/Worker）；V1 TTS 增强（音色列表/定时/逐块语种；后台播放需真机）。
2. A5 Yomitan ZIP 词典包导入（复用 JSZip；先补恶意 ZIP/许可核验）；L2/L3 书库合集/标签/页数口径；T2 章节摘要；S4 自定义快捷键。
3. S3 无障碍审计、S1 统计月历、T3 引文卡片/二维码、A1 即时标注模式/浮层工具栏自定义；Y1 WebDAV 可选同步。
4. 更重/原生：F1 MOBI/KF8、F4 PDF 文本层/跨页（PDF 文本层可搜索后再接入书库全文搜索）、F8 平行阅读、F6 网页剪藏、L5 OPDS、V2/V3 有声书/Read-Along、A3 手写/公式、A7 X-Ray、A8 第三方生态、P2 原生小组件。
5. F5 后续可选：DOCX/RTF 图片与富媒体、旧版 `.doc`、加密 DOCX（需另行评估解析方案与许可）；均不阻塞下一优先级。

## 6. 本轮未验证/限制（必须如实转述）

- **书库全文搜索为字面子串匹配**（中英文、英文大小写不敏感，每段首次命中，与书内搜索一致）：**不支持正则、近似/模糊匹配、分词、跨段落整句匹配、搜索历史或持久化倒排索引**；结果按书分组显示但不支持按章折叠。
- **结果上限**：全库默认最多 100 条（上限 200）、每本最多 20 条，达上限提前停止扫描并显示截断提示；高频词不会返回全部命中。旧查询中止由 140ms 防抖 + `AbortController` + 引擎分片 `AbortSignal` 检查实现；单测确定性覆盖预中止/扫描中中止，Edge QA 覆盖快速切换 4 关键词后的最终一致性；Android 中文输入法组合输入期间体验未真机验证。
- **无文本层 PDF 暂不支持全文搜索**：PDF 被跳过并在入口/空态/结果处明确提示已跳过数量；扫描 PDF OCR、PDF 文本层/选区/跨页仍为后续项。CBZ 仅图片不参与全文搜索（无正文块）。
- **性能范围**：大库实测为桌面 Edge 合成数据（4 本 / 10,104 段 / 952,362 字符；冷查询纯耗时 4.6ms、输入到渲染 300ms；单测 10,000 段 / 928,040 字符冷 4–11ms / 热 2–5ms）；不代表低端 Android 真机或数十万段超大书库；小写文本缓存为内存 `WeakMap`，刷新后首次查询需重建。
- **Android 真机/模拟器未安装实测**：v1.7.0 仅完成桌面 Edge 与 390×844 移动视口验证 + 签名 APK 静态校验；Android WebView 内的中文 IME 输入/删除/取消、书库搜索结果深链（`#/read/:id?chapter=&block=`）在滚动/分页/极长段落下的定位、旧库 v5 覆盖升级数据保留、大书库内存与主线程表现，以及 v1.6.0/v1.5.0 既有原生能力（文件选择器 MIME/URI、ActionMode、触摸选择手柄/浮层、前向预翻译/批量请求生命周期、PDF canvas、原生系统 TTS、音量键/返回键/分享面板）均未真机验证。DB v4→v5 真机迁移/覆盖升级未验证（v1.7.0 本身无 DB 迁移）。
- 自动化中触摸/点击为 Playwright 真实输入调度；AI 预翻译/选区翻译/回退使用本地 mock，未调用真实付费模型；TTS 使用 mock 未真实发声；虚拟键盘/软键盘未验证。
- DOCX/RTF 导入仍为文本与基础结构解析（不导入图片、公式、页眉页脚、批注、精确样式/分页；加密 DOCX 与旧 `.doc` 不支持）；RTF 未做完整规范认证；完整备份 ZIP 为明文（无加密）；粘贴文本上限 2,000,000 字符；生词本多语言释义仍为项目原创小型词表 + 既有 CEFR 数据；前向预翻译按字符窗口；分页选区仅当前页内。
