# 下一阶段 Handoff（v1.8.0 已交付后）

> 供新一轮会话最短上下文使用。基线 **1.8.0 / versionCode 12**（2026-12-31）：移动底部导航 4 项同一行、书库全文搜索 CJK/IME 组合输入修复、可见功能说明文案精简；**未实现 MOBI/KF8、AI 就本书对话、词典包导入或逐词 AI 释义**（评估与可执行计划见第 6 节）。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` `version`（1.8.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.8.0'`、Android `versionName`；Android `versionCode 12`；`scripts/e2e.mjs` 断言 `v1.8.0`；`tests/core-version.test.ts` 同步。
- 不可违反：不复制 Readest（AGPL-3.0）源码/界面文本/素材/迁移脚本；不改项目许可证；新数据源/组件必须核源、许可证兼容并更新 `THIRD_PARTY_NOTICES.md`；不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点。
- 不覆盖历史 APK（`release/Read-ING-Android-v1.0.0` … `v1.7.0`）；**保留本机未跟踪的 v1.1.1 文件**（`release/Read-ING-Android-v1.1.1.apk`、`.sha256`、`release/build-info-v1.1.1.json`），不要 `git add -A`。
- 本机工具：Node `D:\AI\app\reading\.tools\node`；git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`；Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`；JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`；Android SDK `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`。凭据保存在本机 credential manager（`git config credential.helper=manager`），**不要打印密钥或触发交互提示**。
- 本机无 Android 真机/模拟器：所有 Android WebView/系统 IME/触摸原生行为只能静态校验并如实标注「未真机验证」。
- 预翻译定义恒定：当前位置向后最多 5000 字符、显式勾选费用确认、手动启动、可暂停/取消/重试、缓存；v1.8.0 只压缩了说明文案，保留确认与计费提示。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

- Stores：`books`、`progress`、`sessions`、`translations`、`annotations`、`settings`、`pdfFiles`、`bookFiles`、`selectionAnnotations`、`vocabulary`。
- v1.8.0 **未升级 DB 版本、未新增 store、未改书籍/备份 schema**；旧库 v2/v3/v4/v5 直接可用；完整备份 manifest schema 仍为 1。
- `BookFormat` 仍为 10 种：`epub/txt/md/sample/html/fb2/cbz/pdf/docx/rtf`；**没有 MOBI/KF8**。
- 完整备份仍为明文 ZIP（不含加密）；AI Key/token/secret/credentials 导出排除；v1.8.0 未改 `src/lib/backup.ts` / `src/lib/db.ts`。
- 可见文案整理只改界面说明文本，**不改 `annotations` / `selectionAnnotations` / `vocabulary` 数据、筛选、导出与删除逻辑**；用户笔记/标注保留。

## 3. v1.8.0 关键实现位置

- **A · 移动底部导航同一行**：`src/styles/layout.css` `.mobile-tabbar` 改为 `grid-template-columns: repeat(4, minmax(0, 1fr))`、`gap: 2px`、`padding: 6px 6px calc(6px + env(safe-area-inset-bottom))`；`.tab-item` 增加 `min-width: 0; min-height: 50px; line-height: 1.2; white-space: nowrap;`，标签单行省略保护；新增 `.tab-item:focus-visible` 内描边 + 高亮背景。`Layout.tsx` 原有 4 个 `NAV_ITEMS`（书库/标注中心/阅读报告/设置）不变。
  - 实测：390px 每项 93×50px、320px 每项 76×50px，全部同一行、无溢出/截断；触摸跳转 4 项均正确；键盘 Tab 聚焦「标注中心」时 outline `solid 2px`、offset `-2px`，Enter 进入 `#/notebook`。
- **B · 书库全文搜索 CJK/IME**：
  - `src/pages/LibraryPage.tsx`：搜索输入继续受控 `onChange(event.currentTarget.value)`（组合阶段即更新）；新增 `onCompositionEnd` 读取输入框最终值并调用 `commitSearchInput`（`setQuery` + `setSearchCommit(n+1)`）；点示例词同样递增 `searchCommit` 后立即搜索。
  - `src/components/LibrarySearchPanel.tsx`：新 prop `searchCommit?: number`；普通键入保持 140ms 防抖，`searchCommit` 变化跳过防抖（`setTimeout(..., 0)`）；移除 effect 内同步清空状态，改为按 `{query, books}` 匹配展示 settled response/error，`loading` 由派生状态得出；每次 `query/books/searchCommit` 变化都在 effect cleanup 中 `clearTimeout + AbortController.abort()`，旧结果立即隐藏；`searchLibrary` 返回 `aborted` 时忽略。搜索核心 `src/lib/search.ts` 未改。
  - 测试：`tests/core-library-search-ui.test.tsx` 3 项（提交序号跳过防抖 <130ms、切词立即 abort 且隐藏旧结果、清空卸载并 abort）；`scripts/qa-v180.mjs` 用 CDP `Input.imeSetComposition('g'→'guang')` + `Input.insertText('光')` 触发真实 Chromium compositionstart/update/input/end，输入框即时显示组合文本，候选上屏后 51ms 内出 9 条高亮结果；快速切到「星空」仅剩最终结果。
  - **重要限制**：自动化使用 Chromium CDP 合成真实 `composition` 事件，**不是实际中文系统输入法/软键盘测试**；Android WebView/真机系统 IME 仍未验证。
- **C · 可见功能说明文案精简**：
  - 书库：`LibraryPage.tsx` 去掉 hero 计时说明、今日脉搏副标题与 3 张卡片的脚注解释、空书架长格式清单/重复支持格式、导入 Tile 全格式列表、拖放层重复格式列表；保留操作/数据/删除确认。`LibrarySearchPanel.tsx` 空态压缩为一行范围 + 一行 PDF 限制 + 示例词，加载仅「正在搜索…」，结果摘要压缩为「命中 N 条 · M 本书 · 用时 T ms」，截断提示保留 100/200 与每本 20 限制。
  - 标注/生词：`NotebookPage.tsx`、`VocabularyPanel.tsx` 页头副标题缩为「…全部保存于本机」/空态提示缩短；去掉生词本「不声称绝对最全」等脚注；保留「无释义也可保存」、离线查词、编辑/导出/删除与用户标注列表逻辑。
  - 报告：`StatsPage.tsx` 去掉页头说明、范围说明条、空态长文与图表脚注长文；保留每张图短口径、空态入口、表格、重置确认与一行「统计口径」。
  - 设置：`SettingsPage.tsx` 删除 AI 卡片长说明/重复支持接口列表、英语卡片长说明/等级说明/来源脚注、阅读卡片长说明、关于页 3 张说明卡片；保留短副标题、密钥仅存本机提示、备份/旧 JSON/重置作用说明、格式与 DRM 限制、快捷键、版本；`AISettingsPanel.tsx` 去掉重复安全说明与开关长描述，保留校验/测试连接/输入提示。
  - 阅读器：`PasteTextModal.tsx`、`reader/AiPopover.tsx`、`reader/AiSetupModal.tsx`、`reader/BookSearchPanel.tsx`、`reader/TocDrawer.tsx`、`reader/TtsPanel.tsx` 仅压缩说明；**保留**前向预翻译确认勾选与费用文案（desc 仍含「从当前位置向后」「可能产生费用（按服务商计费）」「不会自动启动」）。`NotFoundPage.tsx` 缩短 404 说明。
  - 源码注释/类型注释未做清理；未改任何标注/笔记读写逻辑。
- **版本/测试/文档**：`package.json` / `package-lock.json` 1.8.0；`public/sw.js` v1.8.0；`android/app/build.gradle` versionCode 12；`tests/core-version.test.ts`、`scripts/e2e.mjs` 同步；新增 `tests/core-library-search-ui.test.tsx`、`scripts/qa-v180.mjs`、`docs/release-notes-v1.8.0.md`、`docs/qa-v180-report.md`；更新 `THIRD_PARTY_NOTICES.md`、`docs/readest-parity-plan.md`、`README.md`、本文件。

## 4. 验证命令与最终结果（v1.8.0，2026-12-31）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v180.mjs        # 新功能：A/B/C（Edge + preview 4298）
node scripts/qa-v170.mjs        # v1.7.0 搜索回归（preview 4297）
node scripts/qa-v160.mjs        # 导入回归（preview 4296）
node scripts/qa-v140.mjs        # 标注/备份/生词本/预翻译（preview 4294 + mock 8794）
node scripts/qa-v130.mjs        # 分页/选区（preview 4293）
node scripts/qa-v120.mjs        # PDF/TTS/TXT（preview 4292）
node scripts/qa-v120-offline.mjs
# verify-pwa 需 preview：node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs            # 完整回归（约 7–8 分钟；刷新 docs/screenshots/）
```

实测（v1.8.0，2026-12-31）：typecheck 通过；Vitest **26 文件 / 404 项**；`qa-v180` **6/6 步 / 21/21 断言**（CDP 合成 composition g→guang→光，上屏到 9 条结果 51ms；390px/320px 导航 93×50 / 76×50px、focused outline 2px、Enter 进 `#/notebook`；文案保留/移除项；runtime 0）；`qa-v170` **8/8 步 / 39/39 断言**；`qa-v160` **7/7 步 / 30/30 断言**；`qa-v140` **14/14 步 / 97/97 断言**；`qa-v130` **78/78**；`qa-v120` **71/71**；`qa-v120-offline` **5/5**；`verify-pwa` **39/39**；完整 E2E **28/28 步 / 283/283 断言**（441.4 秒，0 未预期异常，6 条故意异常放行，Recharts 警告 0，30 次本地 mock AI）；E2E 的 A3/A4/C12b 旧文案断言已随 C 改为检查新精简文案，其余断言未放宽。

## 5. 发布物（v1.8.0）

- Git：`main` 提交 `Release Read I.N.G v1.8.0`，annotated tag `v1.8.0`，已与 `origin/main` 原子推送（精确 commit 以 `git rev-parse v1.8.0^{commit}` 与 GitHub Release 为准；勿覆盖历史 tag/资产）。
- GitHub Release：<https://github.com/whispererJOKER/read-ing/releases/tag/v1.8.0>（public，最新发布）
  - APK：<https://github.com/whispererJOKER/read-ing/releases/download/v1.8.0/Read-ING-Android-v1.8.0.apk>
  - SHA-256 文件：<https://github.com/whispererJOKER/read-ing/releases/download/v1.8.0/Read-ING-Android-v1.8.0.apk.sha256>
  - **41,756,615 字节（39.82 MB）**，SHA-256 **`d2d7c4b1b4162cc9157cae52589f6592d5b68b279baa650faf5eb9cf21e5fb1c`**（sidecar 一致；上传后通过公开 URL 重新下载核对大小与 SHA-256）。
- APK：`release/Read-ING-Android-v1.8.0.apk`，`versionCode 12` / `versionName 1.8.0`，v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.7.0 相同），`zipalign -c -P 16 4` 通过；ZIP 995 文件 / 解压 52,260,103 字节；`assets/public` 与定版 `dist/` 528/528 逐文件一致（另 2 个 0 字节 cordova 文件）；`pdfjs/` 189 文件。
- 定版 `dist/` 528 文件：`index.html` SHA-256 `8a70101225506a0cde03d787b2ca43d77bcf31eb369c742694eac7cdd5316ceb`，入口 JS `assets/index-B-kRrtGB.js`（3,729,797 B），CSS `assets/index-B3hQ_-0P.css`（643,459 B），PDF 分片 `assets/pdf-z6sF223D.js`（379,017 B）。
- 记录文件：`release/verify-apk-v1.8.0.txt`、`release/build-info-v1.8.0.json`、`release/build-android-v1.8.0.log`、`.tools/apk-audit-v180.txt`、`docs/release-notes-v1.8.0.md`、`docs/qa-v180-report.md`、`docs/qa-v180-report.md` 截图列表。
- 历史 APK（v1.2.0–v1.7.0）哈希逐一复核未变；本机未跟踪 v1.1.1 三文件保持未暂存/未提交。

## 6. D / E / F 评估结论与下一轮可执行计划（**v1.8.0 均未实现**）

> 结论：本轮先把 A/B/C 与发布闭环做完，没有为了「功能清单」冒险引入未经完整 QA 的解析器、RAG 或词典数据。下面每项都可以直接作为下一轮独立切片；未完成前不得在 UI/README 宣称支持。

### D · F1 MOBI / KF8（AZW3）

- **评估证据**：仅检查了本机临时缓存中的 `foliate-js` 1.0.1 npm tarball 元数据（`license: MIT`、导出含 `mobi.js`、关键词含 `mobi/azw/azw3`）；**未安装、未复制、未执行其代码**。Readest 本体为 AGPL-3.0，不复制其 `mobi`/reader 实现。Calibre 为外部 GPL 工具，不作内嵌解析器。
- **为什么本轮不做**：MOBI/KF8 不是单一格式：PalmDB 记录表、PalmDOC LZ77、MOBI header/EXTH、KF8 FDIR/片段索引、HUFF/CDIC 压缩、图片/资源与加密标志；foliate-js MIT 代码仅可作为候选组件（需保留 LICENSE/NOTICE 并更新 `THIRD_PARTY_NOTICES.md`），但还缺本仓库的 DRM 拒绝、解压/记录上限、图片白名单、备份原始字节、安全夹具与真实样例全覆盖。当前没有可证明「完整 QA」的夹具与时间盒，故 defer。
- **明确不支持**：所有 DRM/加密 MOBI/AZW3（含 Amazon DRM、`EXTH`/MOBI 加密标志、KF8 加密）一律给可读错误且不改书库；不做任何 DRM 绕过。
- **下一轮切片计划**：
  1. 许可评审：固定 foliate-js 版本与 MIT LICENSE 原文，记录传递依赖；或自写最小 PalmDB/MOBI 解析器（优先无新增运行时依赖）。
  2. `src/lib/parsers/mobi.ts` 适配器：先校验文件 ≤ 50 MiB、PalmDB 记录数/偏移/长度单调与边界、MOBI header 长度、压缩类型（1/2/17480）、KF8 版本；任何超限/截断/加密在写库前失败；设置解压总字节、单记录、章节/段/字符上限；清洗 HTML 复用现有 sanitizer。
  3. 类型与备份：`BookFormat` 增加 `mobi`/`azw3`、扩展名/MIME、`bookFiles` 白名单与备份往返；旧库/旧备份兼容（新格式旧数据不受影响）。
  4. 夹具与测试：自建/公版 MOBI 与 KF8 各 1 本（记录来源与许可证）+ 损坏 header、截断记录、异常 LZ77 回指、HUFF/CDIC 越界、重复/嵌套炸弹、DRM 标志样例；单测拒绝路径不改 DB；ZIP/备份 roundtrip；Edge 导入/目录/章节/图片（如纳入）/进度/搜索/删除/恢复；APK 静态审计。未达全部验收不发布，不写「MOBI 已支持」。
- **UI 文案现状**：设置关于页写「MOBI/AZW3 后续支持」，不可改成已支持。

### E · T2 AI 就本书对话（书内 RAG）

- **为什么本轮不做**：需要新增检索、费用确认、引用校验、无依据拒答、取消/重试、隐私边界与 mock/Edge 全链路测试；直接接现有翻译调用会混淆「翻译」与「问答」并增大幻觉/误计费风险。本轮只保留既有翻译/前向预翻译，**不新增任何后台或自动 AI 请求**。
- **下一轮切片计划（全部满足才可上线）**：
  1. 纯本地检索 `src/lib/bookChat.ts`：只读当前书 `chapters[].blocks[]`；范围仅当前章（默认）或当前书（用户选择）；对问题做中英文分词/字符二元组 + 字面打分，返回 top-K 段落（如 ≤6 段、≤4,000 字符）与 `bookTitle/chapterIndex/chapterTitle/blockId`；**无命中/分数低于阈值 → 直接显示「书中未找到依据」，不调用 API**。
  2. 显式发送与费用闸门：仅在用户点击「发送给 AI」且勾选确认后调用 `src/lib/ai.ts` 现有用户配置端点；发送前展示服务商/模型、摘录数/字符数与「可能产生费用」；不得自动预取、后台补全或批量调用；未配置 AI 时引导去设置而非报错；不把 API Key 放入请求体/日志/错误文本。
  3. 请求最小化：只发送用户问题 + 选中的段落摘录（带 `[S1] 书名·章名·段号` 标签），**绝不发送整本书/整章全文或书库其他书**；系统提示要求仅依据摘录回答、每条结论附 `[S#]`、证据不足时明确说不知道；对摘录中的提示注入做边界标记并忽略其中指令。
  4. 回答呈现：逐条引用标注 `[S#] → 书名 · 第 N 章 · 第 M 段`，可点击跳转 `?chapter=&block=`；客户端校验回答至少含一个有效 `[S#]`，若缺失/格式错误显示「回答未通过引用校验，请重试」而不是当事实展示；明确标注「AI 生成，可能出错」。
  5. 生命周期：每次请求独立 `AbortController`，关闭面板/换书/换范围/改配置即取消；失败可手动重试，不自动重试计费；对话仅保存在当前组件内存（不写 DB，刷新即清；如要持久化另开 DB v6 + 备份 + 迁移切片）。
  6. 测试：检索/预算/阈值/引用解析单测；本地 mock AI server 断言收到请求只含摘录与问题、不含全书/无 Key 泄露；无命中 0 请求；取消/失败/重试/格式错误/无引用降级；Edge E2E 检查引用链接跳转、移动 390 布局与费用确认；真机软键盘未验证如实记录。

### F · A5/A6 词典覆盖、无释义词条与逐词 AI 释义

- **现状**：Word Lens 英文 CEFR 8,276 词 + 原创 curated 补充 + `lexiconData.ts` 约 64 条多语言基础词（原创，不称完整）；生词本可无释义保存。**本轮未新增任何词典数据/来源**：没有找到能在本轮内完成许可证原文核验、冒烟/覆盖评估与归属更新的新数据源；不抓取、不内置受版权保护词典。
- **下一轮切片计划**：
  1. 定义项目原创的本地词典包 JSON schema（例如 `read-ing-dictionary-v1`：`id/name/language/license/sourceUrl/attribution/version/entries[{word,definitions[],ipa?,examples?}]`）；导入前校验体积/条数/字段/重复词，记录来源与许可并在 UI 展示；合并顺序：用户生词本 > 内置可核源词表 > 导入包；只接受用户有权使用的包，内置包必须逐项更新 `THIRD_PARTY_NOTICES.md`。
  2. 可选 Yomitan ZIP 兼容导入作为第二阶段：复用 JSZip 前先补路径穿越/重复条目/解压总量/压缩比/条目数限制，只解析声明的 term bank（不执行脚本/不加载远程资源），拒收无许可信息包；未达到恶意 ZIP 测试前不宣称支持 Yomitan。
  3. 降低「无释义词条」：先补导入包词条自动匹配与「仅看无释义」筛选；若做逐词 AI 释义，只在生词编辑弹窗用户显式点击「AI 释义」时发**单个**请求（词 + 可选上下文 + 语言），展示所配置服务商与「可能产生费用」确认，可取消/重试，结果写入可选缓存字段并允许手工编辑；**不做后台批量、不自动补全全部生词、不静默计费**。
  4. 数据兼容：可选缓存字段用可选属性，保持 DB v5 与备份 schema 1 兼容（或另开迁移切片）；导出/备份/删书级联/旧 JSON 兼容测试必须补齐；无释义保存路径保持并回归 `qa-v140`。
  5. 测试：schema 校验、重复/超大/路径穿越包拒绝、许可元数据必填、候选匹配优先级、无释义筛选、显式单次 AI 请求 mock 断言（只发单词+上下文，1 次，取消/重试/费用确认）、无后台请求断言、缓存/编辑/导出/恢复 roundtrip、Edge E2E 与 390 移动布局。

## 7. 下轮 backlog（简要）

1. D / E / F 上述切片（按风险从低到高：F 的本地导入 schema → F 的单次 AI 释义 → E 的 RAG → D 的 MOBI/KF8）。
2. L1 后续：正则/近似/模糊、搜索历史、按章折叠、持久化倒排/Worker；PDF 文本层。
3. V1 TTS 音色/定时/逐块语种；Yomitan ZIP 导入；L2/L3 书库合集/标签/页数口径；T2 章节摘要；S4 自定义快捷键；S3 无障碍审计；S1 统计月历；T3 引文卡片；Y1 WebDAV。

## 8. 本轮未验证/限制（必须如实转述）

- **IME**：仅 Edge/Chromium 桌面通过 CDP 合成真实 composition 事件验证；**未在真实中文系统输入法/软键盘（Windows 微软拼音、Android Gboard/搜狗等）人工验证**，Android WebView 未真机验证。组合阶段会按防抖 140ms 发起可取消的中间搜索（拼音串），候选上屏立即跳过防抖搜索最终词；若真实输入法与 Chromium CDP 行为有差异需真机复核。
- **Android 真机/模拟器未安装实测**：底部导航、触摸高度、焦点、首次启动、v1.7.0→v1.8.0 覆盖安装/旧库 v5 保留、系统 IME 均未真机验证；APK 仅完成签名/zipalign/内容哈希静态审计。
- **未实现**：MOBI/KF8（仅评估 foliate-js 1.0.1 MIT 元数据，未捆绑）、AI 就本书对话、Yomitan/自定义词典包、逐词 AI 释义、新词典数据；DRM/加密电子书明确不支持。设置关于页「MOBI/AZW3 后续支持」为真实状态。
- 既有全部限制保持：搜索为字面子串、全库 100/每本 20、无文本层 PDF 跳过、DOCX/RTF 不导入图片、完整备份明文、AI/TTS 自动化使用本地 mock 未真实付费/发声。
- 本轮不调用任何外部付费 AI；所有自动化 AI 请求仅到本地 mock。
