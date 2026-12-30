# 下一阶段 Handoff（v1.6.0 已交付后）

> 供新一轮会话最短上下文使用。完成于 2026-12-30；当前发布版本 **1.6.0 / versionCode 10**，已交付 F5/L4 切片（粘贴文本导入 + DOCX 导入 + RTF 导入；完整 ZIP 备份同步纳入 DOCX/RTF 原始字节）。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` 的 `version`（1.6.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.6.0'`、Android `build.gradle` `versionName`；`versionCode 10`。
- 不可违反：**不复制 Readest（AGPL-3.0）应用代码/界面文本/素材/迁移脚本**；不改本项目许可证；新数据源/组件必须可核源、许可证兼容并更新 `THIRD_PARTY_NOTICES.md`（v1.6.0 未新增依赖；DOCX 复用既有 MIT JSZip，解析器为原创）。
- 不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点。
- 已发布或历史 APK 不覆盖：`v1.5.0`（`4e63bba`，APK SHA-256 `19dad4c2…1a1e7`）、`v1.3.0`（`b147497b…8f61`）、`v1.2.0`（`c4967dae…5e`）、`v1.1.1`（本地未跟踪，`7e294490…f716f`，不要纳入提交）。
- 本机无 Android 真机/模拟器：原生/触摸/WebView 行为如实标注「未真机验证」；Android 构建工具：JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`、SDK `…\android-sdk`、Node `D:\AI\app\reading\.tools\node`、git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`、Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`。
- 预翻译定义恒定：从当前位置向后最多 5000 字符（非页），默认短窗口、可取消、缓存（v1.5.0 已实现，勿回退）。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

Stores：`books`、`progress`、`sessions`、`translations`、`annotations`（旧整段高亮/笔记/书签）、`settings`、`pdfFiles`、`bookFiles`（v4+ 非 PDF 原始字节）、`selectionAnnotations`（v3+ 选区标注）、`vocabulary`（v5 生词本，`keyPath:id` + `byBook`）。
- v1.6.0 **未升级 DB 版本**：`BookFormat` 新增 `docx` / `rtf`；粘贴文本以 `txt` 入库（原文 UTF-8 字节写入 `bookFiles`，`mediaType` 为 `text/plain;charset=utf-8`）。
- 旧库 v2/v3/v4 自动迁移到 v5，不破坏旧数据。
- `deleteBook` 单事务级联清理：progress / annotations / selectionAnnotations / translations / pdfFiles / bookFiles / vocabulary；保留历史 sessions。
- 完整备份（`src/lib/backup.ts`，schemaVersion 1）文件：`read-ing-backup.json` + `data/{settings,books,progress,sessions,annotations,selectionAnnotations,translations,vocabulary}.json` + `files/books/<id>.<ext>`（v1.6.0 起包含 `.docx` / `.rtf`；导入校验文件头：DOCX 为 PK、RTF 以 `{\rtf` 开头）。AI Key/token/secret/credentials 导出前递归剔除。
- **PDF 0 章节 + 页码进度**已支持（勿回退此修复）。
- 旧 JSON（v1 元数据）导入仅合并；缺失 `selectionAnnotations`/`vocabulary` 字段兼容；不能清空还原。

## 3. v1.6.0 关键实现位置

- DOCX 解析：`src/lib/parsers/docx.ts` — 复用 `JSZip` 与 `inspectZipContainer`（`backup.ts`，路径穿越/重复条目/大小/压缩比/本地头校验）；读 `word/document.xml`、`word/styles.xml`（Heading 样式映射）、`docProps/core.xml`；支持段落、Heading 1 切章、`outlineLvl`、列表、粗体/斜体/下划线、换行、表格行、超链接文本；不导入图片/页眉页脚/批注/删除修订；限制 ZIP ≤ 40 MiB、解压总量 ≤ 80 MiB、单 XML ≤ 16 MiB、≤ 50,000 段。
- RTF 解析：`src/lib/parsers/rtf.ts` — 自写单遍扫描（无新依赖）；分组与忽略目标（fonttbl/colortbl/stylesheet/info/pict/域指令/页眉页脚等）、`\uN`（含负值代理对）、`\'hh` + `\ansicpg`（内置 windows-1252 精确映射；GBK/GB18030/Big5 等经 `TextDecoder`）、`\ucN`、`\bin`、`\outlinelevel` 与 Heading 样式切章、列表、粗斜体下划线、`\line`、`\tab`；限制 ≤ 20 MiB、嵌套 ≤ 200、≤ 50,000 段；不导入图片/表格/嵌入对象。
- 共用行内渲染与一级标题切章：`src/lib/parsers/rich.ts`（HTML 转义 + `sanitizeHtml`，`<br>`、`<strong>/<em>/<u>`）。
- 粘贴文本：`src/lib/parsers/index.ts` 的 `parsePastedText` / `pastedTextFileName` / `PASTED_TEXT_MAX_CHARS=2_000_000`；`src/store/AppContext.tsx` 的 `importPastedText`；`src/components/PasteTextModal.tsx` + `src/pages/LibraryPage.tsx`（「粘贴文本」按钮、弹窗、过滤重置）；样式在 `src/styles/library.css`。
- 格式接入：`src/types.ts`（`BookFormat`）、`src/lib/parsers/index.ts`（`detectBookFormat` / `parseBookFile` / 错误文案）、`src/components/BookCard.tsx`（DOCX/RTF 角标）、`src/lib/backup.ts`（`BOOK_FORMATS` / `SOURCE_EXT` / RTF 文件头校验）、`src/pages/SettingsPage.tsx`（支持格式与备份说明文案）。
- 测试：`tests/core-import-formats.test.ts`（12 项：DOCX 解析/错误/压缩炸弹/分派、RTF 解析/代码页/格式/错误/分派、粘贴文本；含路径穿越 ZIP、伪造头、超大文件、嵌套过深）；`tests/core-app.test.tsx`（`importPastedText` 持久化原文/SHA-256/空正文报错）；`tests/core-backup.test.ts`（格式列表扩到 10 种、DOCX/RTF 原始字节往返、伪造 RTF 头拒绝）；`tests/core-parsers.test.ts`（格式识别与错误文案）；`tests/core-version.test.ts`（1.6.0、versionCode 10、SW 同步）。
- 浏览器 QA：`scripts/qa-v160.mjs`（真实 Edge，7 步 30 断言：粘贴弹窗空正文报错与入库/阅读、字面标签不成为真实元素、DOCX/RTF 导入与角标、阅读器渲染/脚本不执行、原始字节哈希、损坏 DOCX 可读错误且书库不变、ZIP 备份含 DOCX/RTF 并删除后合并还原、390×844 书库/弹窗无溢出）。
- 截图：`docs/screenshots/v160-*.png`（paste-modal-empty、docx-reader、rtf-reader、library-imported、library-restored、mobile-paste-modal）。

## 4. 验证命令与最终结果（以提交时实测为准）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v160.mjs        # 新功能：粘贴文本/DOCX/RTF（Edge + 本地 preview 4296）
node scripts/qa-v140.mjs        # 标注中心/备份/生词本/预翻译回归（preview 4294 + mock 8794）
node scripts/qa-v130.mjs        # 分页 + 选区标注回归
node scripts/qa-v120.mjs        # PDF/TTS/TXT 回归
node scripts/qa-v120-offline.mjs
# verify-pwa 需 preview：node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs            # 完整回归（约 7-8 分钟；会刷新 docs/screenshots/）
```

v1.6.0 实测（2026-12-30）：
- 单测：**24 文件 / 384 项通过**（`tests/core-import-formats.test.ts` 12 项新增；原 23 文件 / 370 项）。
- 定向 QA：`qa-v160` **7/7 步 / 30/30 断言**；`qa-v140` **14/14 步 / 97/97 断言**；`qa-v130` **78/78**；`qa-v120` **71/71**；offline **5/5**；`verify-pwa` **39/39**（`read-ing-shell-v1.6.0`）。
- 完整 E2E（最终 dist 重建后）：**28/28 步 / 283/283 断言通过**（432.3 秒；0 意外 console/page/网络问题；6 条故意触发异常放行；30 次本地 mock AI 请求；Recharts 警告 0；截图刷新）。
- APK：`release/Read-ING-Android-v1.6.0.apk`，**41,755,969 字节（39.82 MB）**，SHA-256 `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6`（sidecar 一致），`versionCode 10` / `versionName 1.6.0`，v1/v2 签名有效、证书 `6f13d7f1…8266a`（与 v1.0.2–v1.5.0 相同），`zipalign -c -P 16 4` 通过；ZIP 995 文件 / 解压总计 52,251,107 字节；`assets/public` 与定版 `dist/` **528/528** 一致（dist 528 文件，`index.html` SHA-256 `ff1b9b5a…9361`，入口 JS `index-D0cCqLH6.js`，CSS `index-izbWtXUT.css`）；`pdfjs/` 189 文件；审计 `release/verify-apk-v1.6.0.txt`、`.tools/apk-audit-v160.txt`；构建日志 `release/build-android-v1.6.0.log`、`release/build-info-v1.6.0.json`；Gradle `BUILD SUCCESSFUL in 26s`（总 26.3s）。

构建 APK（需先完成 QA 定版 `dist/`）：

```powershell
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
$env:ANDROID_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk"
node scripts/build-android.mjs --release --skip-build
```

## 5. 下轮 backlog（按 `docs/readest-parity-plan.md`；F5/L4 已完成）

1. L1 书库全文检索（分块倒排 + 正则/近似，性能预算）；V1 TTS 增强（音色列表/定时/逐块语种；后台播放需真机）。
2. A5 Yomitan ZIP 词典包导入（复用 JSZip；先补恶意 ZIP/许可核验）；L2/L3 书库合集/标签/页数口径；T2 章节摘要；S4 自定义快捷键。
3. S3 无障碍审计、S1 统计月历、T3 引文卡片/二维码、A1 即时标注模式/浮层工具栏自定义；Y1 WebDAV 可选同步。
4. 更重/原生：F1 MOBI/KF8、F4 PDF 文本层/跨页、F8 平行阅读、F6 网页剪藏、L5 OPDS、V2/V3 有声书/Read-Along、A3 手写/公式、A7 X-Ray、A8 第三方生态、P2 原生小组件。
5. F5 后续可选：DOCX/RTF 图片与富媒体、旧版 `.doc`、加密 DOCX（需另行评估解析方案与许可）；均不阻塞下一优先级。

## 6. 本轮未验证/限制（必须如实转述）

- **Android 真机/模拟器未安装实测**：v1.6.0 的 DOCX/RTF 导入与粘贴文本仅在桌面 Edge 与 390×844 移动视口验证；Android WebView 的文件选择器 MIME/扩展名过滤（`.docx`/`.rtf`）、系统文件 URI 读取、大 DOCX 解压内存、中文输入法粘贴、选择手柄/浮层与旧版全部原生能力（ActionMode、TTS、音量键、返回键、分享、PDF canvas、WebView 离线壳）均未真机验证；DB v4→v5 真机迁移/覆盖升级未验证（v1.6.0 本身无 DB 迁移）。
- 自动化中触摸选区/轻扫为 `PointerEvent`/`Range` 模拟；AI 预翻译/选区翻译/回退使用本地 mock，未调用真实付费模型；TTS 使用 mock 未真实发声；虚拟键盘/软键盘未验证。
- DOCX/RTF 导入为文本与基础结构解析：**不导入图片、公式、页眉页脚、批注、精确样式/分页**；DOCX 忽略修订删除内容，RTF 不导入表格/嵌入对象；加密 DOCX 与旧 `.doc` 不支持；RTF 未做完整 RTF 规范合规认证（以单测夹具与浏览器样例覆盖为准）；大文件性能未在低端 Android 设备实测。
- 完整备份 ZIP 为明文（无加密）；粘贴文本上限 2,000,000 字符；生词本多语言释义仍为小型原创词表 + 既有 CEFR 数据（不是完整词典）；前向预翻译按字符窗口而非整页/整书；分页选区仅当前页内。
