# 下一阶段 Handoff（P3 / v1.5.0 已交付后）

> 供新一轮会话最短上下文使用。完成于 2026-12-30；当前本地版本 **1.5.0 / versionCode 9**，已合并 P3（标注中心 + 完整本地 ZIP 备份 + 生词本/离线词典候选 + 阅读器整理 + 选区多语翻译/有界前向预翻译）。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` 的 `version`（1.5.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.5.0'`、Android `build.gradle` `versionName`；`versionCode 9`。
- 不可违反：**不复制 Readest（AGPL-3.0）应用代码/界面文本/素材/迁移脚本**；不改本项目许可证；新数据源/组件必须可核源、许可证兼容并更新 `THIRD_PARTY_NOTICES.md`。
- 不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点。
- 已发布或历史 APK 不覆盖：`v1.2.0`（`c4967dae…814e5`）、`v1.3.0`（`b147497b…08f61`）、`v1.1.1`（本地未跟踪，`7e294490…f716f`，不要纳入提交）。
- 本机无 Android 真机/模拟器：原生/触摸/WebView 行为如实标注「未真机验证」；Android 构建工具：JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`、SDK `…\android-sdk`、Node `D:\AI\app\reading\.tools\node`、git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`、Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`。

## 2. 当前数据模型（IndexedDB `readest-db` v5）

Stores：`books`、`progress`、`sessions`、`translations`、`annotations`（旧整段高亮/笔记/书签）、`settings`、`pdfFiles`、`bookFiles`（v4+ 非 PDF 原始字节）、`selectionAnnotations`（v3+ 选区标注）、`vocabulary`（v5 生词本，`keyPath:id` + `byBook`）。

- 旧库 v2/v3/v4 自动迁移到 v5，不破坏旧数据。
- `deleteBook` 单事务级联清理：progress / annotations / selectionAnnotations / translations / pdfFiles / bookFiles / vocabulary；保留历史 sessions。
- 完整备份（`src/lib/backup.ts`，schemaVersion 1）文件：`read-ing-backup.json` + `data/{settings,books,progress,sessions,annotations,selectionAnnotations,translations,vocabulary}.json` + `files/books/<id>.<ext>`。校验 ZIP 结构/路径/重复/大小/压缩比/CRC/SHA-256/schema/引用完整性；暂存后单事务写；合并只插入不覆盖；清空还原需显式确认。AI Key/token/secret/credentials 导出前递归剔除。**PDF 0 章节 + 页码进度**已支持（勿回退此修复）。
- 旧 JSON（v1 元数据）导入仅合并；缺失 `selectionAnnotations`/`vocabulary` 字段兼容；不能清空还原。

## 3. 本轮关键实现位置

- 标注中心 / 生词本：`src/pages/NotebookPage.tsx`、`src/components/VocabularyPanel.tsx`、`src/lib/notebook.ts`、`src/lib/vocabulary.ts`、`src/lib/lexicon.ts`、`src/lib/lexiconData.ts`（原创小型多语言词表）。
- 选区浮层与阅读器：`src/components/reader/SelectionPopover.tsx`（高亮/笔记/复制/收藏生词/多语翻译/整段划线/整段笔记/翻译本段）、`src/components/reader/ChapterView.tsx`（已移除每段三按钮；`data-translatable` 保留）、`src/pages/ReaderPage.tsx`（整段/翻译/生词/外部定位/contextmenu 抑制）。
- 翻译：`src/lib/translationBatch.ts`（字符窗口规划 100–5000 / 默认 600、模型上下文预算、批量 JSON 协议、响应 ID 齐全唯一顺序校验、退避/错误分类）、`src/lib/ai.ts` `translateBatchItems`、`src/hooks/useForwardTranslation.ts`（显式启动/暂停/取消/失败回退/缓存/离开书籍或改配置自动取消）、`src/components/reader/AiPopover.tsx`。
- Android：`android/app/src/main/java/com/readest/reader/MainActivity.java` 覆写 `onActionModeStarted` 在阅读器路由清空系统选择菜单项；JS `onContextMenu` 抑制 + 浮层复制。**仅静态编译/反编译核验，未真机验证。**
- 测试：`tests/core-notebook.test.ts`、`core-backup.test.ts`（含恶意 ZIP、PDF 0 章节进度、生词本）、`core-vocabulary.test.ts`、`core-translation-batch.test.ts`、`core-db.test.ts`（v5/迁移/级联）、`core-app.test.tsx`、`core-version.test.ts`（含 SW 版本同步）。

## 4. 验证命令与已知结果（最终以提交时实测为准）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v140.mjs        # 标注中心/备份/生词本/预翻译/移动视口（真实 Edge + 本地 mock 8794）
node scripts/qa-v130.mjs        # 分页 + 选区标注回归
node scripts/qa-v120.mjs        # PDF/TTS/TXT 回归
node scripts/qa-v120-offline.mjs
# verify-pwa 需先 preview：node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs            # 完整回归（约 7-8 分钟；会刷新 docs/screenshots/）
```

构建 APK（需先完成 QA 定版 `dist/`）：

```powershell
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
$env:ANDROID_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk"
node scripts/build-android.mjs --release --skip-build
```

- 单测：23 文件 / 370 项通过（含 SW 版本测试与备份 PDF 真实进度）。
- 定向 QA：`qa-v140` 14/14 步、97/97 断言；`qa-v130` 78/78；`qa-v120` 71/71；offline 5/5；verify-pwa 39/39；完整 E2E 结果见 `release/verify-apk-v1.5.0.txt`。
- APK 审计：`.tools/verify-apk-v150.mjs`（生成 `.tools/apk-audit-v150.txt`），`release/verify-apk-v1.5.0.txt` 由 `.tools/write-verify-report-v150.mjs` 生成。
- 发布凭据：本机 git credential manager 已保存 GitHub 凭据；`git push` 可正常推送。GitHub API 上传 Release 时在 PowerShell 中通过 `git credential fill` 取 token 经环境变量传入脚本/curl，**不要把 token 写入文件或日志**。自动发布前须确认远端 main/tag 与本地一致、APK SHA-256 sidecar 一致、v1.2.0/v1.3.0/v1.1.1 哈希未变。

## 5. 下轮 backlog（按 `docs/readest-parity-plan.md`）

1. F5 粘贴文本/DOCX/RTF；L1 书库全文索引；V1 TTS 增强（音色/定时/逐块语种；后台播放需真机）。
2. A5 Yomitan ZIP 词典包导入（复用 JSZip；先补恶意 ZIP/许可核验）；L2/L3 书库合集/标签/页数口径；T2 章节摘要；S4 自定义快捷键。
3. S3 无障碍审计、S1 统计月历、T3 引文卡片/二维码、A1 即时标注模式/浮层工具栏自定义；Y1 WebDAV 可选同步。
4. 更重/原生：F1 MOBI/KF8、F4 PDF 文本层/跨页、F8 平行阅读、F6 网页剪藏、L5 OPDS、V2/V3 有声书/Read-Along、A3 手写/公式、A7 X-Ray、A8 第三方生态、P2 原生小组件。

## 6. 本轮未验证/限制（必须如实转述）

- Android 真机/模拟器未安装实测：原生 ActionMode 菜单清空（部分 ROM 可能空工具栏/仍弹系统复制）、触屏选择手柄、DB v4→v5 真机迁移与覆盖升级、WebView 预翻译网络/生命周期、PDF canvas、原生 TTS、音量/返回/分享均未验证。
- 自动化中触摸选区/轻扫用 `PointerEvent`/`Range` 模拟；AI 预翻译/选区翻译/回退使用本地 mock，未调用真实付费模型；TTS 用 mock 未真实发声。
- 完整备份 ZIP 为明文（无加密）；生词本多语言释义为原创 64 条基础词表 + 既有 CEFR 数据（不是完整词典）；前向预翻译按字符窗口而非页/整书；分页选区仅当前页内，超长块可能拆分。
