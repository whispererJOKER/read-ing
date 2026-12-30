# 下一阶段 Handoff（v1.9.0 已实现并通过本地 QA 后）

> 供新一轮会话最短上下文使用。基线 **1.9.0 / versionCode 13**（2026-12-31）：在已发布 v1.8.0 之上交付 **AI 问书（书内局部 RAG）**、**逐词显式单次 AI 释义**、**本地词典包 `read-ing-dictionary-v1` 导入与无释义词补充**；**MOBI/KF8 仍未实现**，是紧接的下一独立切片（本轮未并行写入）。发布提交/tag/推送/GitHub Release 由组长复核后完成。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` `version`（1.9.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.9.0'`、Android `versionName`；Android `versionCode 13`；`scripts/e2e.mjs` 断言 `v1.9.0`；`tests/core-version.test.ts` 同步。
- 不可违反：不复制 Readest（AGPL-3.0）源码/界面文本/素材/迁移脚本；不改项目许可证；不新增未核源数据/组件；不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点；自动化 AI 只到本地 mock。
- 不覆盖历史 APK（`release/Read-ING-Android-v1.0.0` … `v1.8.0`）；**保留本机未跟踪的 v1.1.1 三文件**（`release/Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`release/build-info-v1.1.1.json`），不要 `git add -A`。
- 本机工具：Node `D:\AI\app\reading\.tools\node`；git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`；Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`；JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`；Android SDK `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`。凭据保存在本机 credential manager，**不要打印密钥或触发交互提示**。
- 本机无 Android 真机/模拟器：所有 Android WebView/系统 IME/触摸原生行为只能静态校验并如实标注「未真机验证」。
- 预翻译定义保持：当前位置向后最多 5000 字符、显式勾选费用确认、手动启动、可暂停/取消/重试、缓存。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

- Stores：`books`、`progress`、`sessions`、`translations`、`annotations`、`settings`、`pdfFiles`、`bookFiles`、`selectionAnnotations`、`vocabulary`。
- v1.9.0 **未升级 DB 版本、未新增 store**；旧库 v2–v5 直接可用；完整备份 manifest schema 仍为 1。
- `BookFormat` 仍为 10 种：`epub/txt/md/sample/html/fb2/cbz/pdf/docx/rtf`；**没有 MOBI/KF8**。
- 本地词典包存 `settings` store 的独立 key **`dictionaries`**（`db.ts` `DICTIONARIES_KEY`，记录 `{ key:'dictionaries', packages: DictionaryPackage[] }`）；`getSettings()` 仍只读 key `'app'`，互不影响。
- `VocabularyEntry` 仅新增可选字段：`aiDefinition?`、`aiDefinitionModel?`、`aiDefinitionAt?`；旧条目/旧备份/旧 JSON 兼容。`definition` 仍是用户/采用的释义；AI 候选未采用时只写缓存字段。
- 完整 ZIP 备份新增可选 `data/dictionaries.json`（role `dictionaries`，仅存在导入包时写入，manifest `summary.dictionaries?` 可选；旧备份缺省解析为 `[]`）；`commitBackupPlan` 支持 `dictionaries?: DictionaryPackage[]`，replace 写入/清理、merge 按 id 跳过重复并补充；完整备份仍为明文 ZIP，凭据仍排除。

## 3. v1.9.0 关键实现位置

- **A · AI 问书（书内局部 RAG）**
  - `src/lib/aiChat.ts`：最小化非流式 Chat Completions 单次请求。请求体仅 `model / messages / stream:false`；API Key 仅 `Authorization: Bearer`；Command Code 带 `CommandCode-Session-Id`；不发送 `customPrompt/targetLanguage/temperature`；错误信息不含 Key；支持 `AbortSignal`。
  - `src/lib/bookChat.ts`：纯本地检索 `retrieveBookExcerpts(book, question, scope, chapterIndex)`（scope `'chapter'` 默认 / `'book'`；中英文 token/二元组字面打分；最多 6 段、总 4,000 字符、单段 ≤800、无命中 `[]`；忽略 image/divider；保留 `chapterIndex/chapterTitle/blockId/blockNumber`）；`buildBookChatMessages`（数据边界 `<<<EXCERPT S#>>>…<<<END S#>>>`，system 声明摘录是数据非指令、必须附 `[S#]`、证据不足直说）；`parseBookChatAnswer`（至少一个有效 `[S#]` 且不得有不存在的编号，否则 `no-citation`/`invalid-citation`）；`splitBookChatAnswer`；`askBookQuestion`。
  - `src/components/reader/BookChatPanel.tsx` + `src/styles/bookChat.css`：范围切换（换范围取消在途并清待发送）、输入/本地检索、摘录预览、服务商/模型/摘录数/字符数/费用确认勾选、发送（1 次请求）、取消、失败/取消/引用失败手动重试、引用按钮与依据条目跳转、「AI 生成，可能出错」、对话仅组件内存。配置变化（provider/baseUrl/model/apiKey/enabled）与卸载时 abort；未配置显示前往设置引导。
  - `src/components/reader/AiPopover.tsx`：新增「双语翻译 / 问书」两个 tab，新增 props `book/chapterIndex/onJumpToCitation`；标题改为「AI 阅读助手」，关闭按钮 aria-label「关闭 AI 面板」（`qa-v190`/`e2e` 已用 `.reader-ai-head .reader-icon-btn` 或新文案）。
  - `src/pages/ReaderPage.tsx`：`handleJumpCitation(chapterIndex, blockId)` 关闭 AI 面板并复用 `jumpToBlock`，失败回退 `setChapterIndex`；传 book/chapterIndex 给 `AiPopover`。
- **B · 逐词 AI 释义与生词本**
  - `src/lib/vocabAi.ts`：`buildVocabDefinitionMessages`（system 声明单词/语言/上下文是数据非指令；只输出释义正文）；`askVocabularyDefinition`（只发单词、语言、可选上下文；单次；≤1200 字符结果）。
  - `src/lib/dictionaryPackages.ts`：`DICTIONARY_PACKAGE_SCHEMA='read-ing-dictionary-v1'`、`DICTIONARY_LIMITS`（2 MiB / 50,000 词 / 1–8 释义等）、`normalizeDictionaryPackage`、`parseDictionaryPackageText`；必填 `schema/id/name/language/license/sourceUrl/attribution/version/entries`；拒绝占位许可（unknown/none/n/a/待定/未知/未声明/无）、非 http(s) URL、重复归一化词、空释义、超限、无效 JSON。
  - `src/components/VocabularyPanel.tsx`：工具栏「词典包 (N)」管理弹窗（文件导入、展示名称/词数/许可/归属/来源 URL、移除、错误提示）；「仅看无释义」筛选；编辑弹窗离线查词传入 `packages: dictionaryPackages`；AI 释义确认区（服务商/模型/1 次请求/可能产生费用 + 勾选）、发送中取消、错误/取消手动重试、候选结果（模型、可能出错、未自动覆盖、采用为释义/替换现有释义/放弃候选）；保存时 `definition = formDefinition.trim() || base.definition || ''` 保留既有释义，并写入/保留 `aiDefinition*` 缓存字段；打开/关闭/卸载时 abort 在途请求。无释义/已有释义均可正常保存；未配置 AI 显示「前往设置」。
  - `src/lib/lexicon.ts`：`lookupLexiconCandidates` 新增 `packages?: DictionaryPackage[]`；候选合并顺序改为 **本机生词本 > 内置可核源词表（Word Lens + 原创基础词表）> 导入词典包**；导入包来源标 `${pkg.name} · ${pkg.license}`，保留 `ipa/examples`；`definitionFromCandidates` 在存在真实释义时跳过「（生词本已收藏，暂无释义）」占位。
  - `src/lib/vocabulary.ts`：`normalizeVocabularyEntry` 保留可选 AI 缓存字段；`filterVocabularyEntries` 新增 `missingDefinition?: boolean`（按 `definition` 是否为空）。
  - `src/lib/db.ts`：`DICTIONARIES_KEY`、`getDictionaryPackages/putDictionaryPackages`（存 `settings` store 独立 key）；`BackupCommitData.dictionaries?` 与 `dictionaryPackagesAdded/Skipped` 摘要；replace/merge 事务处理词典包。
  - `src/lib/backup.ts`：`BackupPayload/LegacyJsonPayload/BackupBuildInput` 可选 `dictionaries`；`DATA_ROLES` 增 `dictionaries` 可选 path；`buildBackupArchive` 仅在非空时写 `data/dictionaries.json`；`parseBackupZip` 校验并规范化；`parseLegacyJson` 返回 `dictionaries: []`；manifest files 仍严格白名单。
  - `src/store/AppContext.tsx`：加载/暴露 `dictionaryPackages`、`saveDictionaryPackage`（同 id 替换）、`removeDictionaryPackage`；启动/重载/导出备份/应用备份导入均接入。
  - `src/types.ts`：`VocabularyEntry` 可选 AI 缓存字段；`DictionaryEntry`、`DictionaryPackage` 类型。
- **C · 测试/脚本**
  - 新单测：`tests/core-book-chat.test.ts`（检索范围/预算/无命中/图片忽略/提示边界/引用校验/最小请求/中止）、`tests/core-vocab-ai.test.ts`（消息边界/最小请求/空词/中止/错误不含 Key）、`tests/core-ai-chat-server.test.ts`（本地 mock 全链路 + `/debug/requests` bodyKeys）、`tests/core-dictionary.test.ts`（schema/许可/重复/大小限制/候选优先级/DB v5/备份往返/旧 JSON/commit replace+merge）；夹具 `tests/fixtures/dictionary-fixture.json`（原创 CC0-1.0）。
  - `scripts/mock-ai-server.mjs`：新增问书（`parseBookChatRequest`）、逐词（`parseVocabDefinitionRequest`）、`-flaky`（每模型首次 500 后成功）、`-slow`（1600ms 延迟）、`nocite`/`badcite` 模型或问题关键词；`GET/DELETE /debug/requests` 记录最近 200 次请求（body、bodyKeys、hasAuthorization 布尔值、不记录 Authorization 值）。
  - `scripts/qa-v190.mjs`：定向 7 步 28 断言（preview 4299 + mock 8799）；截图 `docs/screenshots/v190-*.png`。
  - `scripts/e2e.mjs`：`APP_VERSION='v1.9.0'`；移动端关闭 AI 面板选择器改为 `.reader-ai-head .reader-icon-btn`；其余断言未放宽。

## 4. v1.9.0 验证结果（2026-12-31 本地实测）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v190.mjs        # preview 4299 + mock 8799
node scripts/qa-v180.mjs        # preview 4298
node scripts/qa-v170.mjs        # preview 4297
node scripts/qa-v160.mjs        # preview 4296
node scripts/qa-v140.mjs        # preview 4294 + mock 8794
node scripts/qa-v130.mjs        # preview 4293
node scripts/qa-v120.mjs        # preview 4283
node scripts/qa-v120-offline.mjs # preview 4284
# verify-pwa：先 preview 4183，再 node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs            # 28 步/283 断言约 7–8 分钟；刷新 docs/screenshots/
```

实测（v1.9.0）：typecheck 通过；Vitest **30 文件 / 430 项**（新增 26 项）；`qa-v190` **7/7 步 / 28/28 断言**（页面错误 0、未预期 console error 0、外部请求 0；2 条故意 mock 500 资源错误单列为 expectedConsoleErrors）；`qa-v180` 6/6 步 21/21；`qa-v170` 8/8 步 39/39（大库 wall 285ms / engine 2.8ms）；`qa-v160` 7/7 步 30/30；`qa-v140` 14/14 步 97/97；`qa-v130` 78/78；`qa-v120` 71/71；`qa-v120-offline` 5/5；`verify-pwa` **39/39**（`read-ing-shell-v1.9.0`）；完整 E2E **28/28 步 / 283/283 断言**（441.7 秒；0 未预期异常；6 条故意异常放行；Recharts 警告 0；30 次本地 mock AI 请求）。

## 5. 发布物（v1.9.0，本地已生成，待组长复核后提交/发布）

- **尚未由本轮执行**：git commit / tag / push / GitHub Release。本轮只准备实现、测试、本地签名 APK 与文档材料；不得覆盖历史 tag/资产。
- APK：`release/Read-ING-Android-v1.9.0.apk`，**41,768,792 字节（39.83 MB）**，SHA-256 **`acdd28699460d036ce72412987a61a88852fa9f9e1c8fb48ce901ea368cad594`**（`.apk.sha256` 一致）；`versionCode 13` / `versionName 1.9.0`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.8.0 相同）；`zipalign -c -P 16 4` 通过；ZIP 995 文件 / 解压 52,303,436 字节；`assets/public` 与定版 `dist/` **528/528** 逐文件一致（另 2 个 0 字节 cordova 文件）；`pdfjs/` 189 文件。
- 定版 `dist/` 528 文件：`index.html` SHA-256 `d645c678551bf6ec93ae218b029f64c3932b3cd36a05712b6dd01605e3511330`；入口 JS `assets/index-CP1Hmd6r.js`（3,764,410 B）；CSS `assets/index-DPtVDibH.css`（652,179 B）；PDF 分片 `assets/pdf-z6sF223D.js`（379,017 B）。
- 记录文件：`release/verify-apk-v1.9.0.txt`、`release/build-info-v1.9.0.json`、`release/build-android-v1.9.0.log`、`.tools/apk-audit-v190.txt`、`docs/release-notes-v1.9.0.md`、`docs/qa-v190-report.md`、`docs/dictionary-package-format.md`、`.tools/qa-logs/v190-*.log`。
- 构建备注：首次 `node scripts/build-android.mjs --release --skip-build` 已完成 `cap sync`，但 Gradle 守护进程遭遇一次 OpenJDK 21 原生崩溃（`EXCEPTION_ACCESS_VIOLATION in jvm.dll`）；清理崩溃日志后以 `--release --skip-build --skip-sync` 重试成功（`BUILD SUCCESSFUL in 38s`，229 tasks: 20 executed / 209 up-to-date）。该 JVM 崩溃为环境瞬时问题，APK 与定版 `dist/` 逐文件一致。
- 历史 APK（v1.0.0–v1.8.0）哈希逐一复核未变；本机未跟踪 v1.1.1 三文件保持未跟踪/未暂存/未提交。

## 6. 紧接的下一独立切片：D · MOBI / KF8（AZW3）——无 DRM 导入、保留原始文件并往返恢复

> 本轮（v1.9.0）**未实现、未并行写入**：未安装/未复制/未执行 foliate-js 或任何 MOBI 解析器，未解析任何 MOBI/AZW3 文件。设置关于页仍写「MOBI/AZW3 后续支持」，不得提前宣称支持。以下为下一轮可直接执行的切片计划（全部满足才可发布）：

1. **许可评审**：优先自写最小 PalmDB/MOBI 解析器（无新增运行时依赖）；若改用 `foliate-js` 1.0.1（npm 元数据声明 MIT），须固定版本、保留 LICENSE 原文、审计传递依赖与全部复制/改写部分并更新 `THIRD_PARTY_NOTICES.md`。仍禁止复制 Readest（AGPL-3.0）实现。
2. **解析与安全边界**：`BookFormat` 增加 `mobi`/`azw3`（并同步扩展名/MIME/UI 文案/备份白名单/头校验），或先 `mobi`；导入前校验文件 ≤50 MiB、PalmDB 记录数/偏移/长度单调与边界、MOBI header 长度、压缩类型（1/2/17480）与 KF8 版本；任何超限/截断/加密标志（MOBI/EXTH/KF8 DRM）在写库前失败并给可读中文错误，不改书库；解压总字节/单记录/章节/段/字符上限与异常 LZ77 回指/HUFF-CDIC 越界/嵌套炸弹拒绝；HTML 清洗复用现有 sanitizer（图片仅本地白名单内嵌）。
3. **原始文件保留与备份往返**：导入时把原始 `.mobi/.azw3` 字节写入 `bookFiles`（含 sha256/fileName/mediaType），并确保 `BookFileRecord`/备份 `files/books/<id>.<ext>`/还原后仍能离线重开与再次备份；旧库/旧备份兼容（DB 仍 v5 或提供完整迁移切片；旧数据不受影响）。
4. **夹具与测试**：自建/公版无 DRM MOBI 与 KF8 各 1 本（记录来源与许可）+ 损坏 header、截断记录、异常 LZ77 回指、HUFF/CDIC 越界、重复/嵌套炸弹、DRM 标志样例；单测拒绝路径不改 DB；ZIP/备份往返逐字节一致；Edge 导入/目录/章节/图片（如纳入）/进度/搜索/删除/恢复；APK 静态审计。
5. **验收门槛**：全部恶意/DRM/截断夹具拒绝且书库不变；无 DRM 样例可完整阅读、搜索、统计、删除级联；原始字节 sha256 导入→备份→清空还原→再导出逐字节一致；PWA/签名 APK 回归通过；未达全部门槛不发布、不在 UI/README 写「MOBI 已支持」。仍不做任何 DRM 绕过。

## 7. 下轮 backlog（简要）

1. D 的 MOBI/KF8（上述独立切片，优先）。
2. AI 问书增强：对话持久化（需 DB 迁移 + 备份切片）、流式输出、语义/向量检索、按章摘要（T2）；真实模型质量评估（人工/可选，不使用真实计费做自动化）。
3. 词典：Yomitan ZIP/RDICT 导入（先补 ZIP 路径穿越/重复/解压上限/压缩比/条目数/许可校验与恶意夹具）、内置更多可核源词典数据（逐项许可核验 + THIRD_PARTY_NOTICES）。
4. L1 后续：正则/近似/模糊、搜索历史、按章折叠、持久化倒排/Worker；PDF 文本层。
5. V1 TTS 音色/定时/逐块语种；L2/L3 书库合集/标签/页数口径；S4 自定义快捷键；S3 无障碍审计；S1 统计月历；T3 引文卡片；Y1 WebDAV。

## 8. 本轮未验证/限制（必须如实转述）

- **MOBI/KF8 未实现**：未安装/未复制/未执行 foliate-js 或任何 MOBI 解析器，未解析任何 MOBI/AZW3 文件；DRM/加密电子书明确不支持。
- **AI 未真实计费测试**：问书/逐词释义自动化仅访问本地 mock；未验证真实服务商回答质量/CORS/限流/非流式兼容差异；问书/逐词释义均固定非流式 JSON（请求体仅 `model/messages/stream`），Key 仅在 Authorization 头；取消只中止客户端等待，服务商是否计费无法由客户端保证。
- **AI 问书限制**：字面检索（非语义/向量），当前章或整本书，≤6 段/≤4,000 字符摘录；无命中 0 请求；引用校验只验证 `[S#]` 在本次摘录内，不保证事实正确；提示注入防护为提示词+数据边界+引用校验，不声称绝对免疫；对话仅组件内存，刷新即清；不发送整章/全书/其他书。
- **词典/生词限制**：仅支持 `read-ing-dictionary-v1` JSON（≤2 MiB）；不内置新第三方数据；不支持 Yomitan/RDICT/MDX ZIP、发音/图片；许可/来源为导入必填与展示，应用不联网核验真伪；AI 释义只在显式点击+确认后单次请求，无后台批量/自动补全；未采用候选不覆盖既有 `definition`，候选另存可选缓存字段；新条目仍可无释义保存。
- **备份**：完整备份仍为明文 ZIP；新增可选 `data/dictionaries.json` 与生词 AI 缓存字段，旧备份缺省兼容；凭据仍排除。
- **Android 真机/模拟器未安装实测**：390px 移动布局（问书面板/生词 AI 确认区无横向溢出、按钮高度 40px）仅在 Edge 视口验证；真实系统输入法/软键盘、触摸手感、WebView 文件选择、旧库 v5 覆盖升级均未真机验证；APK 仅完成签名/v2、zipalign、Manifest/badging 与包内 Web 资源逐文件哈希静态审计。
- **既有全部限制保持**：搜索为字面子串、无文本层 PDF 不参与全文搜索与问书、完整备份明文、TTS 自动化使用 mock 未真实发声。
