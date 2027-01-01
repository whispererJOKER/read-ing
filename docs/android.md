# Read I.N.G · Android App 与 PWA 构建说明

> 当前版本：**v1.11.0**（本地签名构建，`versionCode 15`；**内置 FreeDict+WikDict 英汉词典（CC BY-SA 4.0）按需分片 + 生词本一键本地批量补空释义**；数据可逐文件复现；DB 仍 v5 / 备份 schema 1；无新增运行时依赖；Web QA、PWA 断网与签名 APK 静态校验已完成，**Android 真机未实测**）· 历史版本 v1.10.0（`versionCode 14`；**无 DRM MOBI 6 导入**：原创 PalmDB/MOBI 6/EXTH/NCX/PalmDOC 解析、原始字节 `bookFiles` + 备份逐字节往返、DRM/KF8/损坏/越界/炸弹拒绝；**KF8/AZW3 与 HUFF/CDIC 明确不支持**；DB 仍 v5 / 备份 schema 1 无迁移；无新增运行时依赖；Web QA 与签名 APK 静态校验已完成，**Android 设备验收未验证**，真实系统输入法/软键盘与真实计费 AI 未验证）· 历史版本 v1.9.0（`versionCode 13`，AI 问书/逐词 AI 释义/本地词典包）· v1.8.0（`versionCode 12`，移动底部导航/IME 搜索修复/文案精简）· v1.7.0（`versionCode 11`，书库离线全文搜索）· v1.6.0（`versionCode 10`，粘贴文本 + DOCX/RTF 导入）· v1.5.0（`versionCode 9`，标注中心 + 完整本地 ZIP 备份/导入 + 生词本/离线词典候选 + 阅读器整理 + 选区多语翻译/有界前向预翻译）· v1.3.0（`versionCode 7`，分页与选区标注）· v1.2.0（`versionCode 6`，已发布）· v1.1.1（本地 TXT 修复构建，未公开发布）· v1.1.0（`versionCode 4`，已发布）· v1.0.2（`versionCode 3`）· 应用名 **Read I.N.G** · 包名 `com.readest.reader`
> 适用代码：`D:\AI\app\reading`（Capacitor 7 + Vite 7 + React 19）

> **命名约定**：对外显示的品牌名称为 **Read I.N.G**（精确字面：`Read` + 空格 + `I.N.G`；全大写眉题写作 `READ I.N.G`）。以下技术标识**不随品牌改名**，保持原样：Android 包名 `com.readest.reader`、IndexedDB 库名 `readest-db`、音量键事件名 `readest:volume-key`、弹层标记 `data-readest-overlay`、release keystore 文件名 `android/readest-release.keystore`、脚本/文件路径名等。

Read I.N.G 同时提供两种可安装形态：

| 形态 | 产物 | 说明 |
| --- | --- | --- |
| Android App | 本地签名包 `release/Read-ING-Android-v1.11.0.apk`；历史包 `release/Read-ING-Android-v1.10.0.apk`、`release/Read-ING-Android-v1.9.0.apk`、`v1.8.0.apk`、`v1.7.0.apk`、`v1.6.0.apk`、`v1.5.0.apk`、`v1.3.0.apk`、`v1.2.0.apk`（已发布）、`v1.1.1.apk`（仅本地保留）、`v1.1.0.apk`、`v1.0.2.apk` 等均保留 | Capacitor 7 打包，前端产物（含 PDF.js worker/CMaps/字体）整体内置于 `assets/public/`，离线可用，数据保存在 WebView 的 IndexedDB 中 |
| 可安装 PWA | `dist/`（`manifest.webmanifest` + `sw.js` + 图标） | 任意静态托管 / `npm run preview` 后可“安装应用”；Service Worker 只在生产 Web 环境注册 |

---

## 1. 构建产物

### v1.11.0 本地签名构建（内置 FreeDict+WikDict 英汉词典 + 一键本地批量补空释义）

- **新功能 / 变更**：
  1. **内置离线英汉词典（CC BY-SA 4.0）**：`public/dict/freedict-en-zh/` 27 分片 + manifest + NOTICE + CC BY-SA 4.0 原文 + `public/dict/precache.json`，由 `scripts/build-freedict-en-zh.mjs` 从固定 FreeDict+WikDict eng-zho TEI（edition 2026.12.07，9,261,275 B，SHA-256 `bdc5ccd3…5411797`）确定性生成，逐文件复现 28/28 一致；18,102 词头 / 19,271 义项 / 25,823 中文译文；与 Word Lens 8,219 唯一词形交集 4,665、新增覆盖 13,437 词头。许可/修改说明/归属更新至 `THIRD_PARTY_NOTICES.md`、`docs/bundled-dictionary.md`、`NOTICE.md`。未机器翻译/改写/编造释义。
  2. **查词按需加载**：`src/lib/bundledDictionary.ts` 按首字符取同源分片、内存缓存、schema/大小/数量/长度校验，失败返回空并回退同步词表；`src/lib/lexicon.ts` `lookupLexiconCandidatesAsync` 在原有同步基础层（生词本 > Word Lens CEFR/原创基础词表 > 用户词典包）之后合并内置候选并保留来源；非英语隔离、占位释义不返回；编辑弹窗/阅读器选区收藏接入；CEFR、用户词典包与 AI 单次释义不变。
  3. **生词本一键本地批量补空释义**：`src/lib/vocabularyFill.ts` 仅处理空/空白 `definition`，只更新 `definition` 与 `updatedAt`，保留上下文/书籍引用/`aiDefinition*` 等全部字段，不覆盖已有释义、不写占位、未命中保持空，不调用 AI/不联网/不收费；结果栏按钮与汇总提示。
  4. **PWA / 包内离线**：`public/sw.js` `SW_VERSION='v1.11.0'`；安装时读取 `dict/precache.json` 预缓存 28 个词典 JSON，`/dict/` 缓存优先；Android 包内 `assets/public/dict/**` 随 APK 携带，本地 `https://localhost/dict/...` 读取（不注册 SW）。
  5. **版本**：`package.json / package-lock.json` `1.11.0`；`versionCode 15`，`versionName` 读根 `package.json`；`tests/core-version.test.ts` 与 `scripts/e2e.mjs` 同步 `v1.11.0`；无新增 npm 运行时依赖，DB 仍 v5 / 备份 schema 1 / `BookFormat` 11 种不变。
- **构建**：清理 `android/app/src/main/assets/public` 与 `android/app/build` 后执行 `node scripts/build-android.mjs --release --skip-build`（`cap sync android` + Gradle `assembleRelease --no-daemon`，`BUILD SUCCESSFUL in 40s`，229 tasks: 74 executed / 155 up-to-date，构建完成 `2027-01-01T13:19:26.356Z`；日志 `release/build-android-v1.11.0.log`、`release/build-info-v1.11.0.json` 与 `build-info.json` 同内容）。定版 `dist/` 559 文件（`index.html` SHA-256 `256065ba53ad009801161ae4d6d1170ff6f7206a0db15774eb128f83ff0f170b`；入口 JS `assets/index-DYlt8Bcl.js` 3,787,893 B；CSS `index-BaUURJM0.css` 652,543 B；词典 `dist/dict/` 31 文件 1,115,237 B）。
- **APK**：`release/Read-ING-Android-v1.11.0.apk`，**42,112,005 字节（40.16 MB）**，SHA-256 `941f48ef819bcdc8cf903b6cc73aa69e8d1a40a767d6cf4c6025343e76b80d61`（与 `Read-ING-Android-v1.11.0.apk.sha256` 一致），较 v1.10.0 **+336,818 字节（+0.32 MB）**。`aapt2`：`com.readest.reader`、`versionCode 15`、`versionName 1.11.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效（v3/v3.1/v4 未启用，与历史一致），证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.10.0 相同）；`zipalign -c -P 16 4` 通过；ZIP 1,026 文件 / 解压 53,450,489 字节（50.97 MB）；`assets/public` 与定版 `dist/` **559/559** 逐文件哈希一致（561 文件；额外 2 个 0 字节 cordova 文件）；`dict/` **31 文件 / 1,115,237 字节**（precache 28 个 JSON 0 缺失、manifest 18,102/2026.12.07/CC BY-SA 4.0、LICENSE/NOTICE 入包、`z.json` 含 `zephyr` 释义）；`pdfjs/` 189 文件（3.22 MB）；入口 JS 含 `freedict-en-zh`/`vocab-fill-missing`/`FreeDict+WikDict`/`CC BY-SA 4.0` 与注入 `1.11.0`，不含 `v1.1.1`；`OVERALL: PASS`。审计详见 `release/verify-apk-v1.11.0.txt` 与 `.tools/apk-audit-v1110.txt`。历史 v1.0.0–v1.10.0 APK 哈希与 v1.1.1 未跟踪本地文件均保持不变。
- **Web 侧验证（对应最终 `dist/`）**：`tsc --noEmit` 通过；Vitest **32 文件 / 454 项通过**（新增 `core-bundled-dict` 12 项）；`qa-v1110` **4/4 步 / 26/26 断言**（分片 Resource Timing 3.2–3.9 ms；按需 f/t/l/z 各 1 次；批量补空 7 补全/1 未找到/2 保留；二次点击不变；PWA 预缓存 28 JSON、断网批量补空、390px 无溢出；0 异常/0 外部请求）；回归 `qa-v1100` 7/7 步 29/29、`qa-v190` 7/7 步 28/28、`qa-v180` 6/6 步 21/21、`qa-v170` 8/8 步 39/39、`qa-v160` 7/7 步 30/30、`qa-v140` 14/14 步 97/97、`qa-v130` 78/78、`qa-v120` 71/71、断网 PWA `qa-v120-offline` 5/5、PWA 校验 **43/43**（`read-ing-shell-v1.11.0`）；完整 E2E **28/28 步 / 283/283 断言通过**（435.2 秒；未预期异常 0；故意放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）。
- **设备未验证（v1.11.0 特别说明）**：未在真机/模拟器安装。断网/飞行模式 WebView 读取包内 `dict/` 分片、系统输入法/软键盘、触摸、旧库 v5 覆盖升级及既有 NativeTts/音量键/返回键/分享面板/ActionMode/PDF 行为均待真机复核；APK 仅完成签名/zipalign/Manifest 与包内 Web 资源（含词典 31 文件）逐文件哈希静态审计；PWA 断网在 Edge 实测。内置词典为 CC BY-SA 4.0 阅读辅助词表（非完整词典、含繁体/异体及少量偏门义项），未机器翻译。

### v1.10.0 本地签名构建（无 DRM MOBI 6 导入；KF8/AZW3 与 HUFF/CDIC 明确不支持）

- **新功能 / 变更**：
  1. **无 DRM MOBI 6 导入（原创解析器）**：`src/lib/parsers/mobi.ts` 自写受限 PalmDB/MOBI 6 解析器，无新增运行时依赖、未复制 Readest（AGPL-3.0）或第三方解析器源码。支持 `.mobi`/`.prc`：PalmDOC 压缩 1（未压缩）/2（LZ77，含尾部附加数据与多字节尾部）、UTF-8/Windows-1252（显式映射）/GBK/Big5、MOBI 6 + EXTH（书名/作者/简介/语言/封面偏移）、NCX 目录（INDX/TAGX/CNCX，CNCX 字节偏移标签）与标题切章兜底、封面与正文白名单位图（PNG/JPEG/GIF/WebP → data URL；单图 ≤4 MiB、共享 ≤64 张/≤12 MiB）；HTML 复用统一 DOMPurify 白名单净化，不执行脚本、不加载远程图片/危险 SVG。
  2. **明确边界与拒绝**：DRM/加密（PalmDOC encryption 非 0 或 MOBI DRM 字段异常）、**KF8/AZW3（version ≥8 / `.azw3`/`.azw`/`.kf8` / Amazon MIME）**、**HUFF/CDIC（17480）** 均给出可读中文错误并在写库前失败；文件 ≤50 MiB、记录 ≤8,192、文本记录 ≤4,096、单记录 ≤4 MiB、单文本记录/单记录输出 ≤1 MiB、解压总量 ≤24 MiB、LZ77 回指/字面量越界/正文截断/长度不一致拒绝、章节 ≤2,000/段落 ≤50,000/字符 ≤4,000,000；不提供任何 DRM 绕过。
  3. **原始字节与备份**：原始 `.mobi` 入 `bookFiles`（sha256/size/fileName/mediaType 空值记 `application/x-mobipocket-ebook`）；备份 `BOOK_FORMATS`/`SOURCE_EXT` 增 `mobi`，`files/books/<id>.mobi` 与 `BOOKMOBI` 文件头校验；删除级联清理；DB 仍 v5（10 stores）/schema 1；旧库 v2–v5、旧备份兼容。
  4. **UI/兼容**：`BookFormat` 增 `mobi`（共 11 种）；书卡角标 `MOBI`；书库选择器接受 `.mobi/.prc` 与 MOBI MIME（不含 `.azw3`）；设置关于页写明显式边界「MOBI 6（PalmDOC，无 DRM；KF8/AZW3 暂不支持）」。
  5. **许可/夹具**：`foliate-js@1.0.1`（MIT）仅完成源码/许可/依赖审计、未安装/未复制/未执行；原创 CC0-1.0 夹具由 `scripts/generate-mobi-fixtures.mjs` 生成（三份有效 MOBI 6 + 一份 KF8 拒绝夹具），另以本地临时 Gutenberg #1342 MOBI 6/KF8 交叉验证（未入库）。
- **版本与构建**：`package.json` 1.10.0 为唯一来源（`versionCode 14`，`versionName` 读取根 `package.json`；`public/sw.js` `SW_VERSION='v1.10.0'`；`scripts/e2e.mjs` 固定断言 `v1.10.0`）。`tsc --noEmit` 通过；`npm test` **31 文件 / 442 项**；`qa-v1100` **7/7 步 / 29/29 断言**；回归 `qa-v180` 21/21、`qa-v170` 39/39、`qa-v160` 30/30、`qa-v140` 97/97、`qa-v130` 78/78、`qa-v120` 71/71、offline 5/5、verify-pwa 39/39；verify-pwa 39/39（`read-ing-shell-v1.10.0`）；完整 E2E 28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）。定版 `dist/` 528 文件，`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；入口 JS `assets/index-DR2BoeW0.js` 3,780,438 B、CSS `index-DPtVDibH.css` 652,179 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B。构建命令：最终以 `node scripts/build-android.mjs --release --skip-build --skip-sync`（Gradle `assembleRelease --no-daemon`，`BUILD SUCCESSFUL in 40s`，229 tasks: 43 executed / 186 up-to-date）重建；此前首次 `--release --skip-build`（`cap sync android` + Gradle）产物审计发现 `android/app/src/main/assets/public/.../noto-serif-sc-extra-wght-normal-CgZvrNjz.woff2` 为旧构建遗留副本（527/528），删除 `android/app/src/main/assets/public` 重新 `cap sync` 并清理 `android/app/build` 后重建，最终审计 528/528、`OVERALL: PASS`；日志 `release/build-android-v1.10.0.log`，构建完成 `2027-01-01T07:27:43.295Z`；`release/build-info-v1.10.0.json` 与 `build-info.json` 同内容。
- **APK**：`release/Read-ING-Android-v1.10.0.apk`，**41,775,187 字节（39.84 MB）**，SHA-256 `a81110ff2281aa3e0c35720a08137e685a4f2ba0f96eecdb84a09dd108e5fb6a`（与 `Read-ING-Android-v1.10.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 14`、`versionName 1.10.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效（v3/v3.1/v4 未启用，与历史一致），证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.9.0 同证书）；`zipalign -c -P 16 4` 通过；ZIP 995 文件（995 条目）/ 解压 52,319,465 字节；`assets/public` 与定版 `dist/` 528/528 逐文件一致（530 文件；额外 2 cordova.js(0B), cordova_plugins.js(0B)）；`pdfjs/` 189 文件（3.22 MB）；`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；OVERALL PASS；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；入口 JS 含 MOBI 解析/拒绝标记（`application/x-mobipocket-ebook`/`KF8/AZW3`/`HUFF/CDIC`/`PalmDOC`/`LZ77`/`MOBI 6`）与注入的 `1.10.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.10.0.txt` 与 `.tools/apk-audit-v1100.txt`。历史 v1.0.0–v1.9.0 APK 哈希与 v1.1.1 未跟踪本地文件均保持不变。
- **设备未验证（v1.10.0 特别说明）**：未在真机/模拟器安装。MOBI 导入/目录/内嵌插图/搜索/进度/备份恢复/移动 390×844 仅在 Edge 桌面（含移动视口）验证；真实 Android WebView 文件选择（系统 MIME 可能为空，应用以扩展名兜底）、系统输入法/软键盘、触摸手感、覆盖升级旧库 v5 及既有原生 ActionMode/选区/PDF/TTS/音量键/返回键/分享面板均待设备复核。**KF8/AZW3 与 HUFF/CDIC 未支持**；DRM/加密电子书明确不支持。

### v1.9.0 本地签名构建（AI 问书 / 逐词 AI 释义 / 本地词典包；MOBI/KF8 仍未实现）

- **新功能 / 变更**：
  1. **AI 问书（书内局部 RAG）**：AI 面板新增「双语翻译 / 问书」标签；`src/lib/bookChat.ts` 本地检索当前章（默认）或整本书（中英文词/二元组字面打分，≤6 段、≤4,000 字符、单段 ≤800），无命中 0 请求并提示「书中未找到依据」；`src/lib/aiChat.ts` 单次非流式请求 body 仅 `model/messages/stream`，Key 仅 Authorization 头，不发送 `customPrompt/targetLanguage/temperature`；`BookChatPanel` 展示摘录/服务商/模型/字符数/可能产生费用，勾选确认并点击发送后 1 次请求；system 声明摘录是数据非指令；回答必须含有效 `[S#]`（否则「回答未通过引用校验，请重试」且不展示为答案），引用可点击跳转章节/段落；关闭/换书/换范围/改配置取消，失败/取消可手动重试不自动重试；对话仅组件内存。
  2. **逐词显式单次 AI 释义**：`src/lib/vocabAi.ts` 只发送单词/语言/可选上下文；生词编辑弹窗费用确认后手动发送、可取消/重试；候选标注模型/可能出错/未自动覆盖，可「采用为释义/替换现有释义」并手工编辑保存；未采用时既有 `definition` 保留，结果写入可选 `aiDefinition/aiDefinitionModel/aiDefinitionAt`。
  3. **本地词典包 `read-ing-dictionary-v1`**：`src/lib/dictionaryPackages.ts` 校验必填许可/来源 URL/归属/词条/重复/大小（≤2 MiB）；生词本「词典包」导入、展示来源与移除，存 `settings` store 独立 key `dictionaries`（DB 仍 v5、无新 store）；「仅看无释义」筛选；离线候选顺序 生词本 > 内置可核源 > 导入包；完整 ZIP 备份可选 `data/dictionaries.json`（schema 仍 1，旧备份兼容）。
  4. **MOBI/KF8 仍未实现**：本轮未安装/复制/执行 foliate-js 或任何 MOBI 解析器、未解析 MOBI/AZW3；无 DRM 导入/保留原始文件/往返恢复为紧接下一独立切片，本轮不并行写入；设置关于页仍写「MOBI/AZW3 后续支持」。
- **版本与构建**：`package.json` 1.9.0 为唯一来源（`versionCode 13`，`versionName` 读取根 `package.json`；`public/sw.js` `SW_VERSION='v1.9.0'`；`scripts/e2e.mjs` 固定断言 `v1.9.0`）。`npm test` **30 文件 / 430 项**；`qa-v190` **7/7 步 / 28/28 断言**；回归 `qa-v180` 6/6 步 21/21、`qa-v170` 8/8 步 39/39、`qa-v160` 7/7 步 30/30、`qa-v140` 14/14 步 97/97、`qa-v130` 78/78、`qa-v120` 71/71、`qa-v120-offline` 5/5、`verify-pwa` 39/39（`read-ing-shell-v1.9.0`）；完整 E2E **28/28 步 / 283/283 断言**（441.7 秒；0 未预期异常；6 条故意异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）。`dist/` 528 文件，`index.html` SHA-256 `d645c678551bf6ec93ae218b029f64c3932b3cd36a05712b6dd01605e3511330`；入口 JS `assets/index-CP1Hmd6r.js` 3,764,410 B、CSS `assets/index-DPtVDibH.css` 652,179 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B。构建命令：首次 `node scripts/build-android.mjs --release --skip-build` 完成 `cap sync android`（2.1s）后 Gradle 守护进程遭遇一次 Microsoft OpenJDK 21 原生崩溃（`EXCEPTION_ACCESS_VIOLATION in jvm.dll`）；清理 hs_err 日志后以 `node scripts/build-android.mjs --release --skip-build --skip-sync` 重试成功（Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 38s`，229 actionable tasks: 20 executed / 209 up-to-date；日志 `release/build-android-v1.9.0.log`，构建完成 `2026-12-30T18:57:00.471Z`；`release/build-info-v1.9.0.json` 与 `build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.9.0.apk`，**41,768,792 字节（39.83 MB）**，SHA-256 `acdd28699460d036ce72412987a61a88852fa9f9e1c8fb48ce901ea368cad594`（与 `Read-ING-Android-v1.9.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 13`、`versionName 1.9.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效（v3/v3.1/v4 未启用，与历史一致），证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.8.0 同证书）；`zipalign -c -P 16 4` 通过；ZIP 995 文件、解压总计 52,303,436 字节；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致（仅多 2 个 0 字节 capacitor cordova 文件）；`pdfjs/` 189 文件（3.22 MB）；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；入口 JS 含 `data-ai-tab`/`data-book-chat-panel`/`book-chat-confirm`/「回答未通过引用校验」/`read-ing-dictionary-v1`/`vocab-ai-start`/`vocab-dict-manage`/`vocab-only-missing` 与注入的 `1.9.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.9.0.txt` 与 `.tools/apk-audit-v190.txt`。历史 v1.0.0–v1.8.0 APK 哈希与 v1.1.1 未跟踪本地文件均保持不变。
- **设备未验证（v1.9.0 特别说明）**：未在真机/模拟器安装。问书面板/生词 AI 确认区/词典包弹窗在 390×844 Edge 移动视口验证无横向溢出与按钮高度 40px（触摸目标静态布局），真实 Android WebView 系统输入法/软键盘、触摸手感、文件选择与旧库 v5 覆盖升级均未真机验证；既有原生 ActionMode/选区/PDF/TTS/音量键/返回键/分享面板亦待设备复核。自动化 AI 请求仅本地 mock（无真实计费），TTS 使用 mock 未真实发声；**MOBI/KF8 未实现**（未引入任何 MOBI 解析器），DRM/加密电子书明确不支持。

### v1.8.0 本地签名构建（移动导航 / IME 搜索 / 文案整理；D/E/F 仅评估）

- **新功能 / 变更**：
  1. **A 移动底部导航**：`src/styles/layout.css` 将 `.mobile-tabbar` 改为 4 列等分（`repeat(4, minmax(0,1fr))`、gap 2px、padding 6px），`.tab-item` 增加 `min-width:0; min-height:50px; line-height:1.2; white-space:nowrap` 与标签省略保护，新增 2px 内描边 `:focus-visible`。`qa-v180` 实测 390px 每项 93×50px、320px 每项 76×50px，4 项同一行、无溢出/截断；触摸 4 项导航与键盘 Tab/Enter 均通过。
  2. **B IME 全文搜索**：`LibraryPage` 受控搜索输入 `onChange` 使用 `event.currentTarget.value`，新增 `onCompositionEnd` 读取最终值并递增 `searchCommit`；`LibrarySearchPanel` 新增 `searchCommit` prop，普通输入 140ms 防抖、提交序号变化 `setTimeout(...,0)` 立即搜索；effect cleanup 清理计时器并 `AbortController.abort()`，按 `{query, books}` 匹配 settled 状态，旧结果同步隐藏。新增 `tests/core-library-search-ui.test.tsx` 3 项；`qa-v180` 用 CDP `Input.imeSetComposition`/`Input.insertText` 验证 g→guang→ 光，上屏后 51ms 内出 9 条高亮结果，快速切词无旧结果。
  3. **C 文案整理**：精简书库/全文/标注/生词本/报告/设置/阅读器空态重复功能说明；保留搜索范围/PDF 限制/统计口径/预翻译费用确认与不会自动启动/API Key 本地保存与仅向所配置接口发送原文/备份与重置作用/格式与 DRM 限制/无释义保存。未改用户标注、笔记、书签、生词的数据模型与读写逻辑；未清理源码注释。
  4. **D/E/F 未实现**：MOBI/KF8 仅核验 `foliate-js` 1.0.1 npm 元数据（MIT、含 `mobi.js`），未安装/未复制/未解析，DRM 明确不支持；AI 就本书对话、词典包、逐词 AI 释义均未实现；无新增词典数据、无外部付费 AI 调用。计划见 `docs/next-phase-handoff.md` 第 6 节。
- **版本与构建**：`package.json` 1.8.0 为唯一来源（`versionCode 12`，`versionName` 读取根 `package.json`；`public/sw.js` `SW_VERSION='v1.8.0'`；`scripts/e2e.mjs` 固定断言 `v1.8.0`）。`npm test` **26 个测试文件 / 404 项**；`qa-v180` **6/6 步 / 21/21 断言**；`qa-v170` **8/8 步 / 39/39 断言**；`qa-v160` **7/7 步 / 30/30 断言**；`qa-v140` **14/14 步 / 97/97 断言**；`qa-v130` **78/78**；`qa-v120` **71/71**；`qa-v120-offline` **5/5**；`verify-pwa` **39/39**；完整 E2E 与 APK 数字见下方（构建后回填）。
- **构建与验证结果**：`npm test` **26 文件 / 404 项**；`qa-v180` **6/6 步 / 21/21 断言**；`qa-v170` **8/8 步 / 39/39 断言**；`qa-v160` **7/7 步 / 30/30 断言**；`qa-v140` **14/14 步 / 97/97 断言**；`qa-v130` **78/78**；`qa-v120` **71/71**；`qa-v120-offline` **5/5**；`verify-pwa` **39/39**；完整 E2E `scripts/e2e.mjs` **28/28 步 / 283/283 断言通过**（441.4 秒；0 未预期 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）。`dist/` 528 文件，`index.html` SHA-256 `8a70101225506a0cde03d787b2ca43d77bcf31eb369c742694eac7cdd5316ceb`；入口 JS `assets/index-B-kRrtGB.js` 3,729,797 B、CSS `assets/index-B3hQ_-0P.css` 643,459 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B。构建命令 `node scripts/build-android.mjs --release --skip-build`（`cap sync` 2.3s + Gradle `assembleRelease --no-daemon` BUILD SUCCESSFUL in 43s，229 tasks: 46 executed / 183 up-to-date；日志 `release/build-android-v1.8.0.log`，构建完成 `2026-12-30T18:08:12.934Z`；`release/build-info-v1.8.0.json` 与 `build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.8.0.apk`，**41,756,615 字节（39.82 MB）**，SHA-256 `d2d7c4b1b4162cc9157cae52589f6592d5b68b279baa650faf5eb9cf21e5fb1c`（与 `Read-ING-Android-v1.8.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 12`、`versionName 1.8.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效（v3/v3.1/v4 未启用，与历史一致），证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.7.0 同证书）；`zipalign -c -P 16 4` 通过；ZIP 995 文件、解压总计 52,260,103 字节；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致（仅多 2 个 0 字节 capacitor cordova 文件）；`pdfjs/` 189 文件（3.22 MB）；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；Manifest 含 `TTS_SERVICE` 查询、`allowBackup=false`；入口 JS 含 `selectionAnnotations`/`vocabulary`/`data-notebook-page`/`data-vocabulary-panel`/`data-ai-forward`/`data-page-pager`/`data-selection-popover`/`library-paste-button`/`paste-text-form`/`library-search-mode-full`/`library-search-result`/`library-search-pdf-note`/`lib-search-mark`/「无文本层 PDF 暂不支持全文搜索」/DOCX 与 RTF 错误文案/`onCompositionEnd`/「正在搜索…」/注入 `1.8.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.8.0.txt` 与 `.tools/apk-audit-v180.txt`。历史 v1.2.0–v1.7.0 APK 哈希与 v1.1.1 未跟踪本地文件均保持不变。
- **设备未验证（v1.8.0 特别说明）**：未在真机/模拟器安装。底部导航触摸/安全区/焦点、IME 组合输入、覆盖升级到 v1.8.0 后的旧库 v5 数据保留均未真机验证；IME 自动化是 Chromium CDP 合成真实 composition 事件，不是实际系统中文输入法/软键盘测试。既有原生 ActionMode、触摸选择、PDF canvas、系统 TTS、音量键/返回键/分享面板亦待设备复核。自动化 AI 请求仅本地 mock，TTS 使用 mock 未真实发声；未实现 MOBI/KF8、AI 就本书对话、词典包/逐词 AI 释义。

### v1.7.0 本地签名构建（书库离线全文搜索；历史记录）

- **新功能 / 变更**：
  1. **书库「书目 / 全文」入口**：`LibraryPage` 搜索框上方新增模式切换，默认书目筛选保持既有行为；全文模式展示 `LibrarySearchPanel`（可搜索书籍/段落/字符规模、离线与上限说明、PDF 提示、示例词、loading/error/empty/按书分组结果、截断提示）。
  2. **离线跨书全文搜索（`src/lib/search.ts`）**：直接扫描既有 IndexedDB `books` 中章节正文，中英文大小写不敏感字面子串匹配（与书内搜索同一规则），命中摘要通过 `SnippetMark` 以 `<mark>` 高亮；结果按书分组并显示章序号/章名。
  3. **精确跳转**：结果链接 `/read/:bookId?chapter=&block=` 复用 `parseReaderTarget` → `jumpToBlock`（滚动 `scrollContainerToBlock` / 分页 `PagedBridge.goToBlock`）与 `flashSourceBlock`，滚动与翻页布局均定位到原段落/所在页；`ReaderPage` 未改动。
  4. **旧库兼容与一致性**：DB 保持 v5、无新 store、无迁移；内存 `WeakMap` 按 `chapters` 懒缓存小写正文，导入/删除/恢复示例书后自动重算；无新增依赖/数据源，不联网。
  5. **大库保护**：全库默认最多 100 条（上限 200）、每本最多 20 条，达到上限提前停止扫描并提示；输入防抖 140ms + `AbortController` 中止旧查询；每 160 段经 `MessageChannel`（回退 `setTimeout`）让出主线程并检查 `AbortSignal`；无文本层 PDF 跳过并明确提示已跳过数量。
- **版本与构建**：`package.json` 1.7.0 为唯一来源（Vite `define __APP_VERSION__`、Android `versionName` 读取根 `package.json`，`versionCode 11`；`public/sw.js` `SW_VERSION='v1.7.0'`，缓存 `read-ing-shell-v1.7.0`；`scripts/e2e.mjs` 固定断言 `v1.7.0`）。定版 `dist/` 经 `tsc --noEmit`、`npm test` **25 个测试文件 / 401 项**、`npm run build`（528 文件；`index.html` SHA-256 `08a3af136d62069a9daa0a6fc0d5c0d3607d3d2bb00875bf460dadec68437910`；入口 JS `assets/index-CTSBAif2.js` 3,739,497 B、CSS `assets/index-CkrzRlDu.css` 643,501 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B）、Edge QA `scripts/qa-v170.mjs` **8/8 步 / 39/39 断言**、回归 `qa-v140` **14/14 步 / 97/97 断言**、`qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、`verify-pwa` **39/39**、完整 E2E `scripts/e2e.mjs` **28/28 步 / 283/283 断言通过（433.6 秒；0 意外 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）**；再以 `node scripts/build-android.mjs --release --skip-build` 构建（`cap sync` + Gradle `assembleRelease --no-daemon`；日志 `release/build-android-v1.7.0.log`，构建时间 `2026-12-30T07:21:39.779Z`；`release/build-info-v1.7.0.json` 与 `build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.7.0.apk`，**41,760,243 字节（39.83 MB）**，SHA-256 `99959f184015b4cc3c6a2b42d38884f3f5b9591123f7987df6241c853b8becb1`（与 `Read-ING-Android-v1.7.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 11`、`versionName 1.7.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.6.0 同证书）；`zipalign -c -P 16 4` 通过；ZIP 995 文件、解压总计 52,269,845 字节；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致（仅多 2 个 0 字节 capacitor cordova 文件）；`pdfjs/` 189 文件；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；Manifest 含 `TTS_SERVICE` 查询、`allowBackup=false`；入口 JS 含 `selectionAnnotations`/`vocabulary`/`data-notebook-page`/`data-vocabulary-panel`/`data-ai-forward`/`data-page-pager`/`data-selection-popover`/`library-paste-button`/`paste-text-form`/`library-search-mode-full`/`library-search-result`/`library-search-pdf-note`/`lib-search-mark`/「无文本层 PDF 暂不支持全文搜索」/DOCX 与 RTF 错误文案/注入 `1.7.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.7.0.txt` 与 `.tools/apk-audit-v170.txt`。
- **已发布/历史产物保留**：v1.2.0 APK `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`、`.apk.sha256` 文件 `50b15d72a8306f0849f29d1f1d031516f2355464f3b4ded279b02666b09731a9` 未变；v1.3.0 APK `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61` 未变；v1.5.0 APK `19dad4c27962f77786b2f22324bcc5610bc44e395a4961d21c0296404c21a1e7` 未变；v1.6.0 APK `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6` 未变；v1.1.1 APK `7e29449071fd6d8af50411f67c9f7ebd97165c8d3830d95816ab6f4516ef716f` 保留在工作区未跟踪、未纳入提交。
- **设备未验证（v1.7.0 特别说明）**：未在真机/模拟器安装。书库全文搜索仅在桌面 Edge（1440×900）与 390×844 移动视口验证；Android WebView 中的中文输入法组合输入/删除与取消体验、搜索结果深链跳转在滚动/分页/极长段落下的定位、大书库内存与主线程表现、旧库 v5 覆盖升级数据保留均待设备复核；书库全文搜索仅字面子串匹配（不支持正则/近似/模糊/历史/持久化倒排索引），全库最多 100 条/每本 20 条截断，无文本层 PDF 不参与搜索（明确提示跳过数量）。既有原生 ActionMode、触屏选择手柄/浮层、WebView 网络生命周期、PDF canvas、原生 TTS、系统音量键/返回键/分享面板亦待设备复核。自动化触摸/点击为 Playwright 输入调度，AI 使用本地 mock 接口，TTS 使用 mock 未真实发声。

### v1.6.0 本地签名构建（粘贴文本 + DOCX / RTF 导入；历史记录）

- **新功能 / 变更**：
  1. **粘贴文本导入**：书库工具栏新增「粘贴文本」按钮与弹窗（`PasteTextModal`），标题/作者可选、正文必填（上限 2,000,000 字符），按 TXT 规则自动分章，本地入库为 TXT 并写入 `bookFiles`（UTF-8 原文 + SHA-256），不联网；390px 移动端按钮仅显示图标、弹窗无横向溢出。
  2. **DOCX 导入（`src/lib/parsers/docx.ts`）**：复用既有 MIT JSZip 与项目 `inspectZipContainer` 安全校验；解析 `word/document.xml`、`word/styles.xml`、`docProps/core.xml`；支持段落、Heading 1–6 / `outlineLvl` 切章、列表、粗体/斜体/下划线、换行、表格（行转段落）、超链接文本；`<script>` 按字面文本转义；限制 ZIP ≤ 40 MiB、解压总量 ≤ 80 MiB、单 XML ≤ 16 MiB、≤ 50,000 段；不导入图片/页眉页脚/批注/修订删除文本，不支持加密 DOCX 与旧 `.doc`。
  3. **RTF 导入（`src/lib/parsers/rtf.ts`）**：自写单遍解析器，无新增依赖；分组与忽略目标（字体表/颜色表/样式表/图片/域指令/页眉页脚等）、`\uN`（含负值代理对）、`\'hh` + `\ansicpg`（内置 windows-1252 精确映射；GBK/GB18030/Big5 等经 `TextDecoder`）、`\ucN`/`\bin`、`\outlinelevel` 与 Heading 样式切章、列表、粗斜体下划线、`\line`、`\tab`；限制 ≤ 20 MiB、嵌套 ≤ 200、≤ 50,000 段；不导入图片/表格/嵌入对象。
  4. **备份兼容**：`BookFormat` 新增 `docx` / `rtf`；ZIP 完整备份 `BOOK_FORMATS`、`SOURCE_EXT`、原始文件头校验（PK / `{\rtf`）同步扩展；无 DB 迁移（仍为 v5）。
- **版本与构建**：`package.json` 1.6.0 为唯一来源（Vite `define __APP_VERSION__`、Android `versionName` 读取根 `package.json`，`versionCode 10`；`public/sw.js` `SW_VERSION='v1.6.0'`，缓存 `read-ing-shell-v1.6.0`；`scripts/e2e.mjs` 固定断言 `v1.6.0`）。定版 `dist/` 经 `npx tsc --noEmit`、`npm test` **24 个测试文件 / 384 项**、`npm run build`（528 文件；`index.html` SHA-256 `ff1b9b5ab4827de252ab8681935a91794559bcbd27392c0f787047c138219361`；入口 JS `assets/index-D0cCqLH6.js` 3,727,786 B、CSS `assets/index-izbWtXUT.css` 636,474 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B）、Edge QA `scripts/qa-v160.mjs` **7/7 步 / 30/30 断言**、回归 `qa-v140` **14/14 步 / 97/97 断言**、`qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、`verify-pwa` **39/39**、完整 E2E `scripts/e2e.mjs` **28/28 步 / 283/283 断言**通过（432.3 秒，0 意外 console/page/网络问题；30 次本地 mock AI 请求；结果 `%TEMP%\opencode\qa-v110\regression\results.json`）；再以 `node scripts/build-android.mjs --release --skip-build` 构建（`cap sync` + Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 26s`，229 actionable tasks：46 executed / 183 up-to-date，总 26.3s；日志 `release/build-android-v1.6.0.log`，构建时间 `2026-12-30T04:45:55.908Z`；`release/build-info-v1.6.0.json` 与 `build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.6.0.apk`，**41,755,969 字节（39.82 MB）**，SHA-256 `c2f5fd941be9462c4c94c22db9f88b0f859d23e4c5103a58a9a0288da3f9d0a6`（与 `Read-ING-Android-v1.6.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 10`、`versionName 1.6.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.5.0 同证书）；`zipalign -c -P 16 4` 通过；ZIP 995 文件、解压总计 52,251,107 字节（49.83 MB）；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致（仅多 2 个 0 字节 capacitor cordova 文件）；`pdfjs/` 189 文件；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；Manifest 含 `TTS_SERVICE` 查询、`allowBackup=false`；入口 JS 含 `selectionAnnotations`/`vocabulary`/`data-notebook-page`/`data-vocabulary-panel`/`data-ai-forward`/`data-page-pager`/`data-selection-popover`/`library-paste-button`/`paste-text-form`/`word/document.xml`/DOCX 与 RTF 错误文案/注入 `1.6.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.6.0.txt` 与 `.tools/apk-audit-v160.txt`。
- **已发布/历史产物保留**：v1.2.0 APK `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`、`.apk.sha256` 文件 `50b15d72a8306f0849f29d1f1d031516f2355464f3b4ded279b02666b09731a9` 未变；v1.3.0 APK `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61` 未变；v1.5.0 APK `19dad4c27962f77786b2f22324bcc5610bc44e395a4961d21c0296404c21a1e7` 未变；v1.1.1 APK `7e29449071fd6d8af50411f67c9f7ebd97165c8d3830d95816ab6f4516ef716f` 保留在工作区未跟踪、未纳入提交。
- **设备未验证（v1.6.0 特别说明）**：未在真机/模拟器安装。v1.6.0 的 DOCX/RTF 导入与粘贴文本弹窗仅在桌面 Edge 与 390×844 移动视口验证；Android WebView 文件选择器 MIME/扩展名过滤（`.docx`/`.rtf`）、系统文件 URI 读取、大 DOCX 解压内存、中文输入法粘贴未真机复核；DOCX/RTF 暂不导入图片/公式/页眉页脚/批注（RTF 不导入表格）；既有原生 ActionMode、触屏选择手柄/浮层、前向预翻译/批量请求在 WebView 的网络与生命周期、DB v5 真机数据保留与覆盖升级、PDF canvas、原生 TTS、系统音量键/返回键/分享面板均待设备复核。自动化触摸使用 `PointerEvent`/`Range` 模拟，AI 使用本地 mock 接口，TTS 使用 mock 未真实发声。

### v1.5.0 本地签名构建（标注中心 + 完整本地 ZIP 备份 + 生词本 + 阅读器整理）

- **新功能 / 变更**：
  1. **标注中心（Notebook）**：新增 `/notebook` 路由与侧栏/移动 Tab 入口；标注视图统一列出选区标注、旧整段高亮/笔记/书签，支持类型/书籍/高亮颜色/关键词筛选、排序、定位原文（选区自动打开编辑浮层）、编辑选区颜色/笔记与整段笔记、删除（确认）；Markdown/CSV 导出当前筛选结果。生词本视图支持状态/语言/关键词筛选、排序、手动添加、离线查词候选、编辑、删除、Markdown/CSV 导出。
  2. **完整本地 ZIP 备份 / 导入**：设置页数据管理新增「导出完整备份」「导入备份」。ZIP 含 `read-ing-backup.json` manifest（`format/schemaVersion=1/appVersion/exportedAt/credentialsExcluded/summary/books/files`，`files` 记录相对路径、大小、SHA-256）与 `data/*.json`、`files/books/*`；覆盖 EPUB/TXT/MD/HTML/FB2/CBZ 原始字节与 PDF 字节、完整 Book 记录、进度、会话、脱敏设置、旧 `annotations`、选区标注、书签、译文、生词本。导入校验：ZIP 结构/中央目录/本地头/CRC、路径穿越/绝对路径/反斜杠/控制字符、重复条目、伪造大小、条目数与解压总量上限（512 条 / 256 MiB）、单文件上限（128 MiB）、压缩比炸弹（>100x 且 ≥4 MiB）、manifest/hash/sha256/schema、书籍/进度/标注/选区/译文/生词的引用完整性；书籍 HTML 再次净化；全部暂存校验后单 IndexedDB 事务写入（replace 清空后写，merge 只插入不存在键，同 ID 冲突书及依赖跳过）。合并绝不覆盖现有书籍/设置/AI Key；清空还原需在预览后显式确认，并仅在本机与备份 AI 服务商/Base URL 一致时保留本机 Key；旧版 JSON（仅元数据）可合并导入（不写书籍正文、不覆盖设置/选区/生词，过滤无效引用），不支持清空还原。
  3. **生词本与离线词典候选（DB v4→v5）**：新增 `vocabulary` store（keyPath `id`，索引 `byBook` on `bookId`），旧库 v2/v3/v4 自动升级保留原有数据；`deleteBook` 同事务级联删除选区标注/旧标注/译文/PDF/原始字节/生词。生词条目字段：词、归一化词、语言、可选释义、原句/上下文（quote + contextBefore/After）、来源、书/章/块、书名/章节名、状态（新学/学习中/已掌握）、创建/更新时间。选区浮层「收藏生词」离线保存（可无释义，不联网）；离线候选聚合复用既有 Word Lens（WordMaster/CEFR-J/Octanove，保留 CEFR）与项目原创小型多语言基础词表（`src/lib/lexiconData.ts`，约 64 条）及本机生词本，不引入新的第三方词典数据。
  4. **阅读器整理**：移除每段下方 sparkle/划线/备注三按钮（`.reader-actions` 不再渲染，移动端不再出现按钮空行）；整段划线/整段笔记/翻译本段/复制/收藏生词/翻译选区/整段笔记编辑统一进入选区浮层；选区浮层支持多目标语言翻译（复用现有 OpenAI 兼容端点）与显式复制；选区高亮仍在 `annotations` 之外独立使用 `selectionAnnotations`，旧表/书签/搜索/朗读保留。
  5. **有界前向预翻译**：AI 面板新增前向预翻译区块（按原文字符：默认 600、最小 100、最大 5000；显式勾选确认 + 费用提示后手动启动，绝不自动启动）；从当前阅读位置按顺序取整段、跳过已有缓存；按模型上下文保守估算 token 预算分批（`src/lib/translationBatch.ts`），批量响应严格校验 ID 齐全/唯一/顺序/非空后才写入 `translations` 缓存；批次失败按指数退避重试后回退现有逐段 `translateText`；支持暂停/继续/取消/重试失败项；离开书籍、修改 AI 配置、切换目标语言自动取消并保留已完成缓存；批次 JSON 协议由本地 mock 服务支持（含坏响应回退测试）。
  6. **Android 原生选区菜单抑制**：`MainActivity.onActionModeStarted` 在阅读器路由（URL 含 `#/read/`）清空系统 ActionMode 菜单项（保留 WebView 文本选择），JS 端阅读内容区抑制 `contextmenu`（浮层/输入框除外），复制由选区浮层「复制」按钮显式调用剪贴板；仅静态编译/反编译核验含 `onActionModeStarted`，真机/ROM 行为未验证。
- **版本与构建**：`package.json` 1.5.0 为唯一来源（Vite `define __APP_VERSION__`、Android `versionName` 读取根 `package.json`，`versionCode 9`；`public/sw.js` `SW_VERSION='v1.5.0'`，缓存 `read-ing-shell-v1.5.0`；`scripts/e2e.mjs` 固定断言 `v1.5.0`）。定版 `dist/` 经 `npx tsc --noEmit`、`npm test` **23 个测试文件 / 370 项**、`npm run build`（528 文件；`index.html` SHA-256 `b2c33affaeff1986c46c248cd1ea2a7006b6bf6933dbf0a8ccfa02733810faea`；入口 JS `assets/index-CegbKNUT.js` 3,708,755 B、CSS `assets/index-CxUn0teQ.css` 635,897 B、PDF 分片 `assets/pdf-z6sF223D.js` 379,017 B）、Edge QA `scripts/qa-v140.mjs` **14/14 步 / 97/97 断言**、回归 `qa-v130` **78/78**、`qa-v120` **71/71**、断网 PWA `qa-v120-offline` **5/5**、`verify-pwa` **39/39**、完整 E2E `scripts/e2e.mjs` **28/28 步 / 283/283 断言**通过（0 意外 console/page/网络问题；30 次本地 mock AI 请求；结果 `%TEMP%\opencode\qa-v110\regression\results.json`）；再以 `node scripts/build-android.mjs --release --skip-build` 构建（`cap sync` + Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 40s`，229 任务：38 executed / 191 up-to-date，总 41.1s；日志 `release/build-android-v1.5.0.log`，构建时间 `2026-12-29T18:01:47.877Z`；`release/build-info-v1.5.0.json` 与 `build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.5.0.apk`，**41,748,673 字节（39.81 MB）**，SHA-256 `19dad4c27962f77786b2f22324bcc5610bc44e395a4961d21c0296404c21a1e7`（与 `Read-ING-Android-v1.5.0.apk.sha256` 一致）。`aapt2`：`com.readest.reader`、`versionCode 9`、`versionName 1.5.0`、`minSdk 23` / `targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner` v1/v2 有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.3.0 同证书）；ZIP 995 文件、解压总计 52,231,499 字节（49.81 MB）；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致（仅多 2 个 0 字节 capacitor cordova 文件）；`pdfjs/` 189 文件；`classes.dex` 含 `NativeTtsPlugin`/`MainActivity`/`readest:volume-key`/`onActionModeStarted`；Manifest 含 `TTS_SERVICE` 查询、`allowBackup=false`；入口 JS 含 `selectionAnnotations`/`vocabulary`/`data-notebook-page`/`data-vocabulary-panel`/`data-ai-forward`/`data-page-pager`/`data-selection-popover`/注入 `1.5.0`，不含 `v1.1.1`。审计详见 `release/verify-apk-v1.5.0.txt` 与 `.tools/apk-audit-v150.txt`。
- **已发布/历史产物保留**：v1.2.0 APK `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`、`.apk.sha256` 文件 `50b15d72a8306f0849f29d1f1d031516f2355464f3b4ded279b02666b09731a9` 未变；v1.3.0 APK `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61` 未变；v1.1.1 APK `7e29449071fd6d8af50411f67c9f7ebd97165c8d3830d95816ab6f4516ef716f` 保留在工作区未跟踪、未纳入提交。
- **设备未验证（v1.5.0 特别说明）**：未在真机/模拟器安装。原生 `ActionMode` 菜单清空效果（部分 ROM 可能显示空工具栏或仍弹系统复制）、触屏选择手柄与浮层/轻扫冲突、WebView 中前向预翻译/批量请求的网络中断与生命周期、DB v4→v5 真机迁移与覆盖升级数据保留、PDF canvas、原生 TTS、系统音量键/返回键/分享面板均待设备复核。自动化触摸选区/轻扫使用 `PointerEvent` + `Range` 模拟（非真实系统选择手柄）；前向预翻译/选区翻译/回退测试使用本地 mock 接口（`127.0.0.1:8794`），未调用真实付费模型；`TTS` 使用 mock 未真实发声。

### v1.3.0 本地签名构建（分页布局 + 任意选区标注）

- **新功能**：
  1. **文本阅读分页布局（scroll / page）**：排版面板新增「阅读布局」切换并持久化到 `ReaderPreferences.layout`（默认 `scroll`）。`page` 模式以 CSS 多栏按实际容器宽高、字号、字体、行高、段距、字距、版心与字体加载重新分页：内宽 ≥1000px 自动双列（1392 及以下按紧凑边距），窄屏/移动端单列；支持 ←/→、PageUp/PageDown、空格、`[`/`]`、左右点击区、翻页栏按钮、触屏轻扫与 `readest:volume-key`，章末/章首跨章切换；字号、版式、窗口尺寸、内容（译文/笔记/图片）或字体加载变化后重新分页并保持锚点段落所在页。阅读追踪器通过 `PagedBridge` 读取当前页前沿与锚点（`ReadingProgress.anchorBlockId` = 当前页阅读顺序首块、`scrollRatio` = 页比例），刷新/重开恢复页码与锚点；PDF/CBZ 不走分页引擎，PDF 仍为独立固定页阅读器。
  2. **任意文本选区标注**：阅读正文鼠标拖选或触屏选择后弹出浮层，支持 4 种高亮色（黄/绿/蓝/粉）、带选区 quote 与前后 48 字符上下文的笔记；点击已有高亮可改色、再编辑笔记、删除。锚点为 `SelectionAnnotation { ranges: [{ blockId, start, end }], quote, contextBefore, contextAfter, color, note?, createdAt, updatedAt }`，偏移按块内 DOM 文本节点计算并忽略单词透镜 `rt` 注释与标注标记自身，支持跨文本节点、跨段（当前页内）与重叠选区合并渲染；渲染只用 `createElement('mark')` + `textContent` 包装文本节点，不拼接 HTML；切换主题/字体重排/翻页/刷新后保持。旧版整段划线/笔记/书签（`annotations`）不变，全文搜索与 TTS 段落高亮、PDF 均回归通过。
  3. **版本号单一来源**：`package.json` 的 `version`（1.3.0）经 Vite `define` 注入 `__APP_VERSION__` 供侧栏/设置页使用（`tests/core-version.test.ts` 3 项，含 Android 构建脚本静态断言）；`android/app/build.gradle` 用 `JsonSlurper` 读取根 `package.json` 的 `version` 作为 `versionName`，`versionCode 7`。`scripts/e2e.mjs` 以 `v1.3.0` 固定断言并与 `package.json` 交叉校验。
- **数据库升级（DB v2 → v3）**：`readest-db` 升级为 version 3，仅新增 `selectionAnnotations` store（keyPath `id`，索引 `byBook` on `bookId`），旧 `books / progress / sessions / translations / annotations / settings / pdfFiles` 保持不变；`deleteBook` 在同一事务中按 `byBook` 级联删除选区标注；AppContext 启动加载、保存/覆盖/删除、导出 JSON 新增 `selectionAnnotations`（旧备份缺失该字段仍可读）。单测覆盖 v2 库升级保留旧 book/annotation/progress/settings，并在 Edge E2E 中实测 DB version=3、旧整段批注/书签与选区标注分表共存、刷新后同步保持。
- **版本与构建**：`package.json` 1.3.0；`public/sw.js` `SW_VERSION = 'v1.3.0'`（缓存名 `read-ing-shell-v1.3.0`）。定版 `dist/` 先通过 `npx tsc --noEmit`、`npm test`（19 个文件 / 326 项）、`npm run build`、Edge QA（`qa-v130` 78/78、`qa-v120` 71/71、`qa-v120-offline` 5/5、`verify-pwa` 39/39）与完整 E2E `scripts/e2e.mjs`（28/28 步、283/283 断言，444.0 秒，0 意外错误），再以 `node scripts/build-android.mjs --release --skip-build` 构建（`cap sync android` 2.3s → Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 43s`，229 项任务：46 executed / 183 up-to-date，总 44.1s；日志 `release/build-android-v1.3.0.log`）。构建时间 `2026-12-29T15:18:13.297Z`；`release/build-info-v1.3.0.json`（`release/build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.3.0.apk`，大小 **41,708,124 字节（39.78 MB）**，SHA-256 `b147497b65606b99cac2b7bc800ad8d677ab97130b6e10973d9f9e0186088f61`，与 `release/Read-ING-Android-v1.3.0.apk.sha256` 一致；较 v1.2.0（41,696,986 字节）增加 11,138 字节。`app-release.apk` 与发布副本 SHA-256 相同。
- **签名与版本**：`aapt2 dump badging` → `package: name='com.readest.reader' versionCode='7' versionName='1.3.0'`、`minSdkVersion:'23'` / `targetSdkVersion:'35'`、`application-label:'Read I.N.G'`、`launchable-activity: name='com.readest.reader.MainActivity' label='Read I.N.G'`；`apksigner verify --verbose --print-certs` → `Verifies`、v1 `true`、v2 `true`、证书 SHA-256 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.2.0 同一 Release 证书，可覆盖升级）；`zipalign -c -P 16 4` 通过。
- **Manifest / 原生**：本轮无 Java/Manifest 功能改动，沿用 v1.2.0 的 `NativeTtsPlugin`、`MainActivity.onCreate` 注册与 `TTS_SERVICE` `<queries>`；`aapt2`/`dex` 复核仍存在（`classes.dex` 含 `NativeTtsPlugin`、`MainActivity`、`readest:volume-key`），权限仍为 `INTERNET` + androidx `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`，`allowBackup=false`、`usesCleartextTraffic=true`。
- **包内资源**：APK 共 **995** 个文件（解压总计 52,080,148 字节 / 49.67 MB），无 `node_modules` / `src/` / `.map` / keystore / `.git` / `.env` / `local.properties` 等意外文件；`assets/public/**` 与最终 `dist/` **528/528** 文件逐文件 SHA-256 一致，仅多出 Capacitor 生成的空 `cordova.js` / `cordova_plugins.js`；`dist/` 构建前后哈希不变。`index.html` SHA-256 `d76d2c31ce62db1b2f0e62036f66ebfb92984598a2959c3e563e2540ed88e759`；入口 JS `assets/index-Bz8Ex6Vo.js`（3,579,207 字节；含 `selectionAnnotations`、`data-page-pager`、`data-selection-popover`、注入的 `1.3.0`，不含 `v1.1.1`）、CSS `assets/index-CbEd9Hp6.css`（614,260 字节）、按需 PDF.js 代码分片 `assets/pdf-z6sF223D.js`（379,017 字节）、324 个 woff2 字体分片；`assets/public/pdfjs/**` 仍为 189 个文件（worker 与 `node_modules` 源文件 SHA-256 一致，manifest 187 项 0 缺失，4 个许可证文件）。
- **Web 侧验证（对应最终 `dist/`）**：`npx tsc --noEmit` 通过；`npm test` **19 个测试文件 / 326 项全部通过**（新增 `tests/core-paged.test.ts` 15 项、`tests/core-selection.test.ts` 16 项、`tests/core-version.test.ts` 3 项；`core-db` 22 项、`core-app` 11 项、`core-parsers` 44 项、`core-pdf` 7 项、`core-tts` 19 项等）。Edge QA `scripts/qa-v130.mjs` **78/78**（13 步）：桌面 1440×900 双列几何与翻页（键盘/PageUp-PageDown/Space/音量键/点击区/翻页栏/跨章）、字号 +2 与窗口 1060px 单列重排后锚点仍在当前页、刷新/重开恢复页码、切回 scroll 从锚点继续；真实鼠标拖选→浮层→4 色高亮、跨块选区带不可信文本笔记、DB v3 锚点字段与分表、刷新/夜间主题/分页后保持、点击改色/再编辑笔记/删除、分页模式下浮层优先于翻页、旧整段划线/笔记/书签与全文搜索跳转共存；PDF 固定页与音量翻页、文本 page 布局下朗读面板可开；移动端 390×844 单列、触屏点击/合成 Pointer 轻扫翻页、触摸选区流水线（Range + selectionchange + pointerType=touch）浮层在视口内并保存粉色高亮；无外部请求/无 console/page 错误/无 4xx。回归：`scripts/qa-v120.mjs` **71/71**（PDF/TTS/TXT/版本显示，DB 版本断言更新为 v3 含 `selectionAnnotations`）；`qa-v120-offline.mjs` **5/5**；`verify-pwa.mjs` **39/39**（`read-ing-shell-v1.3.0`）；完整 E2E `scripts/e2e.mjs` **28/28 步、283/283 断言**（444.0 秒；A1 侧栏 `Read I.N.G v1.3.0 · 读懂每一页`、D20 设置页 `v1.3.0`、E21 移动端 `v1.3.0` 与 15/15、E23 意外问题 0）。截图 `docs/screenshots/v130-*.png`（7 张），完整记录 `release/verify-apk-v1.3.0.txt`。
- **已发布/历史产物保留**：`release/Read-ING-Android-v1.2.0.apk` SHA-256 仍为 `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`（41,696,986 字节，v1.3.0 构建未覆盖），其 `.apk.sha256` 文件 SHA-256 `50b15d72a8306f0849f29d1f1d031516f2355464f3b4ded279b02666b09731a9` 不变；`release/Read-ING-Android-v1.1.1.apk` 仍为 `7e29449071fd6d8af50411f67c9f7ebd97165c8d3830d95816ab6f4516ef716f`。
- **设备未验证（v1.3.0 特别说明）**：未在真机/模拟器安装；分页（CSS 多栏在 Android WebView 的重排性能与字体加载行为）、触屏选择手柄与选区浮层/轻扫翻页冲突、跨块选区在 WebView 的行为、既有 PDF canvas、原生 TTS、覆盖升级与本地数据（含 v2→v3 迁移）保留均待真机复核。自动化中触摸轻扫以 PointerEvent 模拟，触摸选区以 Range + selectionchange + pointerType=touch 驱动（非真实 OS 选区手柄）；TTS 仅 mock 未真实发声；分页模式不支持跨页连续拖选，超长单块会被多栏拆分，极端拆块时锚点恢复可能定位到块起始页。

### v1.2.0 本地签名构建

- **新功能**：(1) **本地 PDF 书架导入与离线阅读**——基于 PDF.js `4.10.38` legacy 构建（Apache-2.0，worker、168 个 CMap 与 14 个标准字体文件及许可证全部内置在 `public/pdfjs/` → `assets/public/pdfjs/`），PDF 原始字节单独存入 IndexedDB `pdfFiles`（DB v2，删除书籍时级联清理，不整册渲染入库）；阅读器为单页 canvas 渲染，保留页面原样，支持翻页/页码跳转/缩放（50%–300%，25% 步进，适应宽度）/进度按页码恢复（`ReadingProgress.chapterIndex = 页码-1`）/键盘与 Android 音量键翻页；损坏或加密 PDF 导入时给出可读中文错误且不入库。(2) **文本阅读器中英朗读**——顶栏“朗读”按钮打开面板（不占底部），支持播放/暂停/继续/停止、0.75×–2× 语速、中文/英文（按书籍语言与正文自动判定）、段落高亮与自动滚动、章末自动续读下一章、离开阅读器自动停止；引擎优先 Android 原生系统 TTS（本地 Capacitor 插件 `NativeTts` → `NativeTtsPlugin.java`），其次浏览器 Web Speech API；平台不支持/无可用语音给出中文提示，浏览器仅提供在线音色时在面板显示联网提示。PDF.js 与系统 TTS 均在 `THIRD_PARTY_NOTICES.md` 记录。
- **版本显示（单一来源）**：`vite.config.ts` 的 `define` 在构建与测试时把 `package.json` 的 `version` 注入为 `__APP_VERSION__`；`src/lib/version.ts` 导出 `APP_VERSION` / `APP_VERSION_LABEL`（`Read I.N.G v${APP_VERSION}`），侧栏版本行与设置页“关于”徽标、页脚均由此渲染，界面不再硬编码版本号。`tests/core-version.test.ts` 断言注入值与 `package.json` 一致（当前 1.2.0）且两处界面组件使用统一来源、无硬编码版本；`scripts/qa-v120.mjs` 与完整 `scripts/e2e.mjs`（`APP_VERSION` 固定 `v1.2.0` 并与 `package.json` 交叉校验）均断言侧栏、设置页徽标与页脚显示 `v1.2.0`。
- **移动端顶栏**：新增朗读按钮后，完整 E2E E21 发现 390px 宽度下 7 个右侧按钮会把章节标题挤压到不可见；已在 `@media (max-width: 720px)` 将顶栏按钮宽度压缩为 34px（返回 32px、AI 36px）、间距 4px、内边距 6px，章节标题恢复可见（实测 57px、8 个按钮均在视口内，仍 ≥28px 可点尺寸）。
- **构建**：定版 `dist/` 先通过 `tsc --noEmit`、`npm test`（17 个文件 / 290 项）、`npm run build`、Edge QA（`qa-v120` 71/71、`qa-v120-offline` 5/5、`verify-pwa` 39/39）与完整 E2E `scripts/e2e.mjs`（28/28 步、283/283 断言，约 440 秒），再由仓库根目录运行 `node scripts/build-android.mjs --release --skip-build`（复用 QA 定版 `dist/`，执行 `cap sync android` 2.1s → Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 40s`，229 项任务：38 executed / 191 up-to-date；日志 `release/build-android-v1.2.0.log`）。构建时间 `2026-12-29T12:36:11.704Z`；记录 `release/build-info-v1.2.0.json`（`release/build-info.json` 同内容）。
- **APK**：`release/Read-ING-Android-v1.2.0.apk`，大小 **41,696,986 字节（39.77 MB）**，SHA-256 `c4967dae8ce58db58bf812c85bdbf52660673cf061ad92a413c22bc98f0814e5`，与 `release/Read-ING-Android-v1.2.0.apk.sha256` 一致。较 v1.1.1（39,169,489 字节）增加 2,527,497 字节，主要来自包内 PDF.js worker（1.42 MB 两份，其中一份为 `public/pdfjs/` 预缓存副本）与 CMap/字体资源。
- **签名与版本**：`aapt2 dump badging` → `package: name='com.readest.reader' versionCode='6' versionName='1.2.0'`、`minSdkVersion:'23'` / `targetSdkVersion:'35'`、`application-label:'Read I.N.G'`、`launchable-activity: name='com.readest.reader.MainActivity' label='Read I.N.G'`；`apksigner verify --verbose --print-certs` → `Verifies`、v1 `true`、v2 `true`、证书 SHA-256 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.1.1 同一 Release 证书，可覆盖升级）；`zipalign -c -P 16 4` 通过。
- **Manifest**：仅 `INTERNET`（+ androidx `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`）；`allowBackup=false`、`usesCleartextTraffic=true`；新增 `<queries>` 声明 `android.intent.action.TTS_SERVICE`（Android 11+ 包可见性，供系统 TTS 引擎绑定）；`MainActivity.onCreate` 在 `super.onCreate` 之前 `registerPlugin(NativeTtsPlugin.class)`，`NativeTtsPlugin` 继承 `com.getcapacitor.Plugin`（`dexdump` 确认 `load/speak/stop/runSpeak/emit/handleOnDestroy`，`classes.dex` 内含 `MainActivity` / `NativeTtsPlugin` / `readest:volume-key` 与 `onDone` / `onError` / `no_voice` 字节码）。Capacitor 配置仍为 `appId=com.readest.reader`、`appName=Read I.N.G`，`assets/capacitor.plugins.json` 仍只列 App / Filesystem / Share 三个官方插件（`NativeTts` 为本地插件）。
- **包内资源**：APK 共 **995** 个文件（解压总计 52,040,074 字节 / 49.63 MB），无 `node_modules` / `src/` / `.map` / keystore / `.git` / `.env` / `local.properties` 等意外文件；`assets/public/**` 与最终 `dist/` **528/528** 文件逐文件 SHA-256 一致，仅多出 Capacitor 生成的空 `cordova.js` / `cordova_plugins.js`；`dist/` 哈希在构建前后不变。`index.html` SHA-256 `1cc7910e7311b06711f60255ebcdd412127ec8f2db8e7b6559755b421740f1c4`；入口 JS `assets/index-hJHUa7cY.js`（3,546,472 字节，含注入的 `1.2.0`、无 `v1.1.1` 残留）、CSS `assets/index-C_f4McRu.css`（606,921 字节）、按需 PDF.js 代码分片 `assets/pdf-z6sF223D.js`（379,017 字节）、324 个 woff2 字体分片。
- **包内 PDF.js 资源**（`assets/public/pdfjs/**` 共 189 个文件、3.22 MB）：`pdf.worker.min.mjs`（1,417,586 字节，与 `node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs` SHA-256 一致）、`manifest.json`（列出 187 项资源，APK 内 0 缺失：168 个 `cmaps/*.bcmap`、`cmaps/LICENSE`、10 个 `.pfb` 与 4 个 `.ttf` 标准字体、`standard_fonts/LICENSE_FOXIT`、`standard_fonts/LICENSE_LIBERATION`、`pdf.worker.min.mjs`、`LICENSE`）、`LICENSE`、`cmaps/LICENSE`、`standard_fonts/LICENSE_FOXIT`、`standard_fonts/LICENSE_LIBERATION`，以及 `precache.json`（指向按需 PDF 代码分片，供 PWA Service Worker 预缓存）。
- **Web 侧验证（对应最终 `dist/`）**：`npx tsc --noEmit` 通过；`npm test` **17 个测试文件 / 290 项全部通过**（新增 `tests/core-version.test.ts` 2 项、`tests/core-pdf.test.ts` 7 项、`tests/core-tts.test.ts` 19 项、`tests/core-pdf-app.test.tsx` 1 项；`core-db` 19 项、`core-parsers` 44 项）；`npm run build` 成功。Edge 真实浏览器定向 QA `scripts/qa-v120.mjs` **71/71 检查通过**（14 步）：侧栏版本行显示 `Read I.N.G v1.2.0 · 读懂每一页`、设置页“关于”徽标 `v1.2.0` 与页脚 `Read I.N.G v1.2.0` 且无 `v1.1.1` 残留；移动端阅读器顶栏章节标题可见（57px）且 8 个按钮均在视口内；TXT GBK/UTF-8 回归；PDF 导入后书架出现 PDF 徽标与首页 JPEG 封面、IndexedDB v2 仅保存 1 份 57,961 字节原始 PDF；第 1 页 canvas 1404×1986 非空白（worker 200）；下一页内容变化；放大 150% 画布 CSS 宽度 1404→2106；适应宽度回 100%；`readest:volume-key` next/prev；页码输入 4 渲染扫描页（darkRatio 0.14）；书架显示“已读 50%”、重开与刷新深链恢复第 2 页；`corrupt.pdf` / `encrypted.pdf` 提示“文件已损坏…”/“已加密，需要密码…”且不新增书；TTS 中文（`zh-CN`、每块 ≤90 字、段落高亮、暂停/继续/语速 1.5×/停止/离开阅读器 cancel）、章末自动续读下一章、英文（`en-US`、每块 ≤180 字符）、无引擎/无语音/仅在线音色提示、移动端 390×844 不破版；无外链请求、无 console/page 错误、无 4xx/5xx。**完整 E2E `scripts/e2e.mjs` 28/28 步、283/283 断言通过**（约 440 秒；A1 侧栏版本 `Read I.N.G v1.2.0 · 读懂每一页`、D20 设置页徽标/页脚 `v1.2.0`、E21 移动端设置页 `v1.2.0` 与阅读器顶栏 15/15、E23 意外 console/page/网络问题 0）。另有 PWA 断网实测 `scripts/qa-v120-offline.mjs` **5/5**（SW 安装即预缓存 187 项 PDF.js 资源与按需代码分片；断网后导入 PDF 并渲染第 1、2 页，worker 由 SW 响应）；`scripts/verify-pwa.mjs` **39/39**（缓存名 `read-ing-shell-v1.2.0`）。截图 `docs/screenshots/v120-*.png`（10 张，`qa-v120` 更新；完整 E2E 同时刷新 `docs/screenshots/` 默认验收图），完整记录 `release/verify-apk-v1.2.0.txt`。
- **v1.1.1 保留**：`release/Read-ING-Android-v1.1.1.apk`（39,169,489 字节，SHA-256 `7e29449071fd6d8af50411f67c9f7ebd97165c8d3830d95816ab6f4516ef716f`）与 `build-info-v1.1.1.json`、`.sha256` 均未被覆盖，构建前后哈希一致；这些未公开发布的 v1.1.1 产物仅保留在本地工作区，不纳入仓库（其 TXT 修复已包含在 v1.2.0 中）。
- **设备未验证**：未在真机或模拟器安装；WebView 的 PDF canvas 渲染性能/大页面内存、原生 `NativeTtsPlugin` 与系统语音包发现、播放中暂停/继续（原生端无系统 pause，继续时会重读当前分块）、与 v1.1.1/v1.1.0 的覆盖升级及本地数据保留均待真机复核。浏览器自动化中 TTS 使用 mock 的 `speechSynthesis`，未真实发声。

### v1.1.0 本地签名构建

- 导入支持 EPUB、TXT、Markdown、HTML、FB2、CBZ；CBZ 每册最多 200 页、解压后图片总大小最多 80 MiB。阅读器新增书内搜索、代码块语法高亮及单词透镜的中文维基百科查询。维基查询须联网且 WebView 能跨域访问 `zh.wikipedia.org`；词典释义仍可离线使用。
- 构建时间 `2026-12-29T06:03:38.781Z`；从仓库根目录运行 `.\.tools\node\node.exe .\scripts\build-android.mjs --release --skip-build`，保留 `cap sync android`；Gradle `assembleRelease --no-daemon` 输出 `BUILD SUCCESSFUL in 40s`（229 项任务）。构建记录：`release/build-info-v1.1.0.json`。
- APK 大小 **39,169,464 字节（37.35 MiB）**；SHA-256 `caa00752c9cb08486f31e1fe83b9c2ce81dfce731844ef24bccd879e3c18b425`，与 `release/Read-ING-Android-v1.1.0.apk.sha256` 一致。
- `aapt2 dump badging` 核对 `com.readest.reader`、`versionName 1.1.0`、`versionCode 4`、`minSdk 23` / `targetSdk 35`，应用名 `Read I.N.G`、入口 `com.readest.reader.MainActivity`。`apksigner verify --verbose --print-certs` 确认 v1/v2 签名有效且证书与 v1.0.2 一致；`zipalign -c -P 16 4` 通过。
- APK 中 `assets/public/` 与 QA 定版 `dist/` 的 **337/337** 文件逐一核对 SHA-256 一致，仅多出 Capacitor 生成的空 `cordova.js` 和 `cordova_plugins.js`。构建前后 **337/337** 个 `dist/` 文件哈希均不变；`index.html` SHA-256 为 `57725f84f63e889709970a937cf3a544f37ed70145ee7114c85b22db20ade51c`。
- **设备未验证**：未在真机或模拟器安装，覆盖升级及本地数据保留、原生交互均待验证。

### v1.0.2 已发布构建记录

| 项目 | 值 |
| --- | --- |
| APK 路径 | `release/Read-ING-Android-v1.0.2.apk`（无空格命名，由 `scripts/build-android.mjs` 的 `releaseApkName` 按 `package.json` 版本生成） |
| 大小 | 39,102,636 字节（约 **37.29 MB**）；较 v1.0.1（36.62 MB）+0.67 MB（+702,290 字节），主要为入口 JS 内置的约 2 MB CEFR 8276 词表/单词透镜数据（原始 JS +1.92 MB，压缩入 APK 后 +0.67 MB） |
| SHA-256 | `d8e36f0062ce307dc2d70cfb1069cd8b1939de1537899b66b0e6acf769d352a2` |
| 构建时间 | `2026-12-29T00:26:55.975Z`（v1.0.2 最终构建；`npm.cmd run android:apk`；web build 15.3s → cap sync 2.1s → gradle `BUILD SUCCESSFUL in 41s`，229 tasks / 46 executed / 183 up-to-date；首次执行即成功，无 JVM 崩溃） |
| 校验文件 | `release/Read-ING-Android-v1.0.2.apk.sha256`（内容与上一致）、`release/build-info.json`（v1.0.2）、`release/verify-apk.txt`（v1.0.2 最终校验全文）、`release/build-android-v1.0.2.log` |
| 签名 | **Release 签名**（本地专用 keystore `android/readest-release.keystore`，RSA 2048；`apksigner verify` exit 0、`Verifies`、v1 `true`、v2 `true`；证书 SHA-256 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`，与 v1.0.0 / v1.0.1 同一签名可覆盖升级） |
| 包名 / 版本（技术标识） | `com.readest.reader` / `versionName 1.0.2` / `versionCode 3` |
| 入口 Activity | `com.readest.reader.MainActivity`（`MAIN` + `LAUNCHER`，label `Read I.N.G`） |
| minSdk / targetSdk / compileSdk | 23 / 35 / 35（Android 6.0+，平台 android-35，build-tools 35.0.0） |
| 应用标签（用户可见） | `Read I.N.G`（`aapt2 dump badging`: `application: label='Read I.N.G'`、`launchable-activity: name='com.readest.reader.MainActivity' label='Read I.N.G'`；`strings.xml` 的 `app_name` / `title_activity_main` = `Read I.N.G`；`package_name` / `custom_url_scheme` 仍为 `com.readest.reader`） |
| 权限 / Manifest | 仅 `INTERNET`（+ androidx 的 `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`）、`usesCleartextTraffic=true`、`allowBackup=false` |
| Capacitor 配置 / 插件 | `assets/capacitor.config.json`: `appId com.readest.reader`、`appName "Read I.N.G"`、`allowMixedContent true`、`adjustMarginsForEdgeToEdge "force"`、`server.androidScheme "https"`；`assets/capacitor.plugins.json` 含 App / Filesystem / Share 3 个插件 |
| WebView 入口 | `https://localhost/` → `assets/public/index.html` |
| 内置前端 | 最终 `dist/` 全部 **337** 个文件（`dist/assets` 329 + 顶层 8）与 APK 内 `assets/public/**` 逐文件 SHA-256 **337/337 一致（0 缺失 / 0 不一致）**；`assets/public` 共 339 项（另有 Capacitor 自动生成的 0 字节 `cordova.js` / `cordova_plugins.js`），无额外非 dist 文件；`dist/index.html` SHA-256 `f2cbf609e97bdb5e1fed751910bd260c9b8cbe0f738dd3b8afd3842418d9350a`；入口 JS `index-Cf-qnJ_Z.js`（3,312,837 字节，v1.0.2：TXT GBK/GB18030 识别 + CEFR 8276 词表单词透镜）与 CSS `index-DyVHkCGm.css`（591,860 字节）；另有 `web-DH78Tkiv.js` / `web-D7itL5B1.js` / `web-UQAZHdXQ.js` 3 个插件懒加载小分片与 **324** 个 woff2 字体分片 |
| zip 审计 | 共 **804** 个条目、解压总计 44.41 MB；无 `node_modules` / `src/` / `.map` / keystore / `.git` / `.env` / `local.properties` 等意外文件；最大条目 `classes.dex` 6.90 MB、两个离线 CJK 字体分片 6.26 MB / 4.49 MB、`index-Cf-qnJ_Z.js` 3.16 MB |
| 资源校验 | `aapt2 dump resources` 确认 `drawable/splash`（26 个配置）与 `mipmap/ic_launcher{,_round,_foreground,_background}`（含 anydpi-v26 adaptive icon XML）存在，`string/app_name` 与 `string/title_activity_main` = `Read I.N.G`；从 APK zip 直接读取 PNG 与当前新品牌资源逐像素比对 **50/50 一致**（26 splash + 24 mipmap） |
| 最终 PWA 校验 | 最终 `dist/` 起 `npm.cmd run preview -- --host 127.0.0.1 --port 4183` → `node scripts/verify-pwa.mjs http://127.0.0.1:4183` → **39/39 通过**（manifest `Read I.N.G · 智能阅读` / short_name `Read I.N.G`、index title `Read I.N.G · 读懂每一页`、application-name/apple title、入口 JS/CSS `index-Cf-qnJ_Z.js` / `index-DyVHkCGm.css`、缓存名 `read-ing-shell-v1.0.0`、离线回退、原生壳不注册 SW 等）；校验后已停止 preview。完整记录见 `release/verify-apk.txt` |

**v1.0.2 变化说明**：新增 **TXT GBK/GB18030 编码自动识别**、**标准 CEFR 8276 词表“当前及以上”单词透镜**与设置文案；均为 Web 层资源与逻辑更新（入口 JS 由 v1.0.1 的 `index-DBobU9rt.js`（1.24 MB）更新为 `index-Cf-qnJ_Z.js`（3.16 MB，含约 2 MB 词典数据），CSS 更新为 `index-DyVHkCGm.css`；离线字体仍为 324 个 woff2），原生层（`MainActivity.java` 音量键翻页 `dispatchKeyEvent` + `readest:volume-key`、`nativeShell` 的 `backButton` 返回键处理、`nativeExport` 走 Filesystem Cache + Share 经 `ui-utils.downloadBlob` 接入、AndroidManifest、资源、插件、签名）与 v1.0.1 完全一致且全部保留。

**历史版本（保留未删除）**：
- **v1.0.1（CEFR 最终版，2026-12-28T23:29:29Z）**：`release/Read-ING-Android-v1.0.1.apk`（38,400,346 字节 / 36.62 MB，SHA-256 `07ada232993a2b115ef3bac5f540726caec0d8c396f22acce20b2057c2e8d9e2`，`versionName 1.0.1` / `versionCode 2`，入口 `index-DBobU9rt.js` / `index-CLOcXNkF.css`，337 个 dist 文件一致，zip 804 条目，PWA 39/39；构建日志 `release/build-android-v1.0.1.log`）。更早的非 CEFR v1.0.1 已被覆盖。
- **v1.0.0（2026-12-28T15:49:19Z）**：`release/Read-ING-Android-v1.0.0.apk`（32,634,454 字节 / 31.12 MB，SHA-256 `b7149f1493697721e4f41ff0a837461b8be73ff4d83c06a89f13e67aee3b415c`，`versionName 1.0.0` / `versionCode 1`，219 个 dist 文件一致，zip 686 条目；构建日志 `release/build-android.log`）。其首次 `assembleRelease` 曾因本机 Gradle daemon JVM 崩溃（`EXCEPTION_ACCESS_VIOLATION` in `jvm.dll`）失败，重试后成功。
- **Phase 1 早期旧包（已删除）**：`Readest-Android-v1.0.0.apk`（31.02 MB，`application-label:'Readest'`）已按要求移除，不再保留。

### 1.1 如何校验 APK（v1.0.2）

```powershell
# 包名 / 版本 / 应用名 / 入口 Activity / 权限（预期 package com.readest.reader、versionCode 3、versionName 1.0.2、application-label 'Read I.N.G'）
& "C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk\build-tools\35.0.0\aapt2.exe" dump badging release\Read-ING-Android-v1.0.2.apk

# 签名校验
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
& "C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk\build-tools\35.0.0\apksigner.bat" verify --verbose --print-certs release\Read-ING-Android-v1.0.2.apk

# 文件哈希
Get-FileHash release\Read-ING-Android-v1.0.2.apk -Algorithm SHA256
```

上述项目已在本次 v1.0.2 最终构建中全部核对通过：`package: name='com.readest.reader' versionCode='3' versionName='1.0.2'`、`application-label:'Read I.N.G'`、`launchable-activity: name='com.readest.reader.MainActivity' label='Read I.N.G'`；`apksigner` 输出 `Verifies`、v1/v2 `true`；Manifest 中 `usesCleartextTraffic=true`、`allowBackup=false`；zip 内无 `node_modules`、`src/`、`.map`、keystore、`.git` 等意外文件；`assets/capacitor.config.json` 的 `appName` 为 `Read I.N.G`、`appId` 为 `com.readest.reader`；`assets/capacitor.plugins.json` 列出 App / Filesystem / Share 三个插件；`assets/public/**` 与最终 `dist/` 337/337 逐文件 SHA-256 一致；启动图与 launcher 图标为 `Read I.N.G` 新字标版本。

---

## 2. 环境变量与本机工具链

本机没有全局 Node / Android 环境，所有工具均来自临时目录（不提交仓库）：

| 变量 / 工具 | 值 |
| --- | --- |
| Node | `D:\AI\app\reading\.tools\node`（v22.14.0，每次新 shell 先加入 `PATH`） |
| `JAVA_HOME` | `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`（OpenJDK 21.0.13.1） |
| `ANDROID_HOME` / `ANDROID_SDK_ROOT` | `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`（platforms/android-35、build-tools 34.0.0 & 35.0.0、platform-tools） |
| Gradle | 8.11.1（AGP 8.7.2，与 Capacitor 7 模板一致）；离线可用 `C:\Users\guan0\AppData\Local\Temp\opencode\gradle\gradle-8.11.1\bin\gradle.bat`，包装器缓存 `C:\Users\guan0\.gradle` |
| `android/local.properties` | `sdk.dir=C\:\\Users\\guan0\\AppData\\Local\\Temp\\opencode\\android-sdk`（已写入本地，`.gitignore` 忽略） |

`scripts/build-android.mjs` 会自动设置上述 `JAVA_HOME` / `ANDROID_HOME` / `ANDROID_SDK_ROOT` 与 `PATH`；若 `android/local.properties` 不存在且检测到 `ANDROID_HOME` 会自动生成。

> 说明：本机 Gradle Wrapper 缓存（`gradle-8.11.1-all`）不完整，直接运行 `gradlew.bat` 会尝试联网下载并超时。因此构建脚本优先使用临时目录里已解压的 Gradle 8.11.1（`--wrapper` 可强制改用 `gradlew.bat`）。两者均为 Gradle 8.11.1，构建结果一致。

---

## 3. 可复现构建

```powershell
# 每个新 shell 先执行
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
cd D:\AI\app\reading

# 从源码重建：npm run build → cap sync android → Gradle assembleRelease → 复制 APK 到 release/
npm.cmd run android:apk -- --release

# 等价的显式步骤
$env:JAVA_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2"
$env:ANDROID_HOME="C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk"
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
npm.cmd run android:sync          # = npm run build && cap sync android
cd android
& "C:\Users\guan0\AppData\Local\Temp\opencode\gradle\gradle-8.11.1\bin\gradle.bat" assembleRelease --no-daemon
# 或（Gradle Wrapper 缓存完整时）.\gradlew.bat assembleRelease --no-daemon
```

收到 QA 定版的完整 `dist/` 后，从仓库根目录运行 `npm.cmd run android:apk -- --release --skip-build`。该命令复用定版 `dist/`，仍会同步到 Android 工程，然后签名并打包。应先确认本机配置使用与 v1.0.2 相同的 Release 签名；以成品的 `apksigner` 校验为准。

`scripts/build-android.mjs` 参数：

| 参数 | 作用 |
| --- | --- |
| （无） | 存在 `android/keystore.properties` 时构建 release（当前默认），否则 debug |
| `--debug` | 强制 `assembleDebug`（debug 签名，适合快速侧载验证） |
| `--release` | 强制 `assembleRelease`（缺少签名配置时产出未签名包） |
| `--skip-build` | 复用已有 `dist/`，不重新跑 `npm run build`；发布时用于已通过 QA 定版的 `dist/` |
| `--skip-sync` | 复用 Android 工程内已有 Web 资源；打包 QA 定版 `dist/` 时不要使用 |
| `--wrapper` | 使用项目内 `gradlew.bat` 而非临时目录 Gradle |

首次 Phase 1 完整构建（`npm run build` + sync + `assembleRelease`）：Gradle 输出 **`BUILD SUCCESSFUL in 1m 4s`（153 actionable tasks）**；增量重建（同步最新 `dist/` 后）分别实测 **`BUILD SUCCESSFUL in 35s`（37 executed / 116 up-to-date）** 与 **`BUILD SUCCESSFUL in 29s`（32 executed / 121 up-to-date）**。最近一次日志见 `release/build-android.log`。

### 3.1 重新生成图标 / 启动图 / 原生资源

```powershell
npm.cmd run pwa:icons        # 由 scripts/generate-brand-assets.mjs 用 Edge + 内联 SVG 重新渲染 resources/ 与 public/icons/、public/favicon.svg
npm.cmd run android:assets   # = npx capacitor-assets generate --android，把 resources/ 生成 Android mipmap 与 splash
npm.cmd run android:sync     # 之后重新同步并构建
```

依赖说明（`package.json` 仅新增，不升级原有依赖）：

- dependencies：`@capacitor/core ^7.6.11`、`@capacitor/app ^7.1.2`、`@capacitor/filesystem ^7.1.9`（Phase 1.5）、`@capacitor/share ^7.0.4`（Phase 1.5）
- devDependencies：`@capacitor/cli ^7.6.11`、`@capacitor/android ^7.6.11`、`@capacitor/assets ^4.0.0`
- scripts（新增）：`pwa:icons`、`pwa:verify`、`android:assets`、`android:sync`、`android:apk`、`android:apk:debug`（原有 `dev` / `build` / `preview` / `typecheck` / `test` / `test:watch` / `mock:ai` 保持不变）

### 3.2 签名配置（本地未跟踪）

- `android/readest-release.keystore`：专用 release keystore（PKCS12，别名 `readest`，RSA 2048，有效期 10000 天，DN `CN=Readest, O=Readest, C=CN`）。
- `android/keystore.properties`：`storeFile / storePassword / keyAlias / keyPassword`，与 keystore 一起被根 `.gitignore` 忽略，只保留在本机。
- `android/app/build.gradle` 读取该文件配置 `signingConfigs.release`；文件缺失时 release 退化为未签名包、debug 不受影响。
- APK 证书 SHA-256：`6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`。

---

## 4. 安装

```powershell
# 安装 v1.3.0（本地签名包，尚未公开发布）；如已装同签名的 v1.2.0 / v1.1.0 / v1.0.2，可用同一命令覆盖升级
adb install -r release\Read-ING-Android-v1.3.0.apk
```

- 需要 Android 6.0（API 23）及以上；首次安装需在手机上允许“安装未知来源应用”。
- 覆盖升级需要相同包名、相同 Release 证书和更高的 `versionCode`（v1.3.0 为 7，高于 v1.2.0 的 6、v1.1.1 的 5 与 v1.1.0 的 4）。请保留旧版应用及数据，覆盖安装后核对书库、PDF 文件、旧批注/书签/选区标注、进度和设置；卸载或清除应用数据会删除本地数据（含 IndexedDB 中的 PDF 字节与标注）。v1.3.0 的 DB 会从 v2 自动升级到 v3（新增 `selectionAnnotations`，旧数据保留），升级前建议仍先用「导出数据」备份。
- 本机目前无已连接的真机，也未安装 Android 模拟器及系统镜像；v1.3.0 的覆盖升级、DB v2→v3 真机迁移、分页/触屏选区交互、PDF 渲染、原生系统 TTS 与既有原生交互均待设备验证。

---

## 5. PWA 使用与验证

v1.1.0 定版 PWA 校验 **39/39** 通过，见 [`qa-report.md`](qa-report.md)；以下带具体历史构建指纹的记录属于 v1.0.2。

```powershell
npm.cmd run preview -- --host 127.0.0.1 --port 4183   # 或默认 4173
# 浏览器打开 http://127.0.0.1:4183/ ，地址栏“安装应用”（Chromium/Edge）即可作为独立窗口应用安装
```

验证（需要 preview 正在运行）：

```powershell
node scripts/verify-pwa.mjs http://127.0.0.1:4183
```

> **改名后的预验证（不改动 QA 使用的 `dist/`）**：用当前 `src` 临时构建到仓库外目录（`npx vite build --outDir <temp>`，不执行 `npm run build`），以 `PWA_DIST_DIR=<temp> npx vite preview --outDir <temp> --host 127.0.0.1 --port 4183` 起服务后运行 `node scripts/verify-pwa.mjs http://127.0.0.1:4183`，**39/39 项通过**（新增/更新断言：manifest name / short_name / description 品牌、`application-name`、`apple-mobile-web-app-title`、title、缓存名 `read-ing-shell-v1.0.0`、原生壳不注册 SW）。原生壳模拟已改为同时注入 `window.androidBridge`，因为 `@capacitor/core` 在模块初始化时会用 `getPlatformId(win)` 重写 `window.Capacitor.isNativePlatform()`（真实 Android WebView 同样暴露 `window.androidBridge`）。`dist/` 本身仍待最终统一构建刷新，最终构建后需再跑一次本校验。**最终交付构建完成后已在正式 `dist/` 上重跑本校验，结果仍为 39/39（见第 1 节与 `release/verify-apk.txt`）。**

以下为覆盖项：

- `manifest.webmanifest`：`name "Read I.N.G · 智能阅读"`、`short_name "Read I.N.G"`、description 以 `Read I.N.G` 开头、`start_url/scope "./"`、`display "standalone"`、`background_color "#F3EEE4"`、`theme_color "#C35A3A"`、`lang "zh-CN"`、icons（192 / 512 / maskable-512，PNG 头校验尺寸正确）、2 个 shortcuts（书库 `./#/`、阅读报告 `./#/stats`）。
- `index.html`：`lang="zh-CN"`、title `Read I.N.G · 读懂每一页`、meta description 以 `Read I.N.G` 开头、`application-name` / `apple-mobile-web-app-title` = `Read I.N.G`、`theme-color #C35A3A`、`apple-mobile-web-app-capable/status-bar-style`、apple-touch-icon 180×180、`favicon.svg`、manifest link。
- Service Worker（`public/sw.js`，`SW_VERSION = 'v1.0.0'`，缓存名 `read-ing-shell-v1.0.0`）：生产 bundle 中检测 `import.meta.env.PROD` 且 `!window.Capacitor.isNativePlatform()` 才注册；Edge 实测注册成功、scope `/`、激活并接管页面；安装时预缓存壳与 `index.html` 引用的入口 JS/CSS，运行时缓存 hashed 字体等静态资源；**导航请求 network-first（`cache: 'no-store'`，3.5s 超时回退缓存壳）**，离线 `page.goto('/')` 仍能渲染 `#root`；跨域请求、非 GET、`/chat/completions`、`/v1|ai|api/*` 路径完全不拦截、不缓存；激活时删除所有 `read-ing-*` 旧缓存以及改名前遗留的 `readest-*` 外壳缓存（`CACHE_PREFIXES = ['read-ing-', 'readest-']`）；离线兜底页标题/品牌也已更新为 `Read I.N.G`。
- 模拟 Capacitor 原生环境（注入 `window.Capacitor.isNativePlatform = () => true`）打开同一页面：`navigator.serviceWorker.getRegistrations()` 为 0，确认原生壳不会注册 SW，也不会出现陈旧缓存页面。

> 发布新版本时如调整了缓存策略/预缓存清单，请同步修改 `public/sw.js` 顶部的 `SW_VERSION`，旧缓存会在新 SW 激活时自动清理。入口 JS/CSS 文件名带内容哈希，因此日常内容更新无需修改 SW 版本也能拿到新资源。

---

## 6. 品牌图标与启动图

全部为原创矢量设计（`scripts/generate-brand-assets.mjs` 内联 SVG → Edge 无头渲染），不依赖外网图片/字体：

- 底色：赤陶/砖红渐变 `#D06C47 → #C35A3A → #9C3E25`，叠加左上暖光与轻微暗角，保持设计基线 `--accent #C35A3A` / `--accent-strong #A3452A` 的品牌气质。
- 标记：米白/暖纸色双页打开的书（左页 `#FFFAF1→#F3E7D3`，右页 `#F8EFDF→#E5D4B8`，赤陶淡色书页线），右上金色四芒星（`#FFE7AE→#F2C367→#D69E40`）+ 小纸色星与圆点，呼应“温暖纸张 + 编辑感 + AI 星芒”。
- 安全区：完整图标内容居中，最小尺寸（48px 启动器 / 16–32px favicon）仍清晰可辨；adaptive foreground 透明、内容位于圆形遮罩安全区内；maskable 图标把标记收在中心 80% 安全圈内。

| 文件 | 尺寸 | 用途 |
| --- | --- | --- |
| `resources/icon.png` / `resources/icon-only.png` | 1024×1024 | 完整图标源（`icon-only` 供 `@capacitor/assets` 生成 legacy `ic_launcher.png` / `ic_launcher_round.png`） |
| `resources/icon-foreground.png` | 1024×1024 透明 | Android 8+ adaptive icon 前景 |
| `resources/icon-background.png` | 1024×1024 | adaptive icon 背景渐变 |
| `resources/splash.png` / `splash-dark.png` | 2732×2732 | 纸色 `#F3EEE4` / 夜间 `#15171A` 启动图：居中 App 徽标 + Instrument Serif “Read I.N.G” 字标（两个句点为赤陶强调色）+ “读懂每一页” + “AI 双语精读 · 阅读科学工作台” |
| `public/icons/icon-192.png`、`icon-512.png` | 192 / 512 | PWA 普通图标 |
| `public/icons/maskable-512.png` | 512 | PWA maskable 图标（20% 安全区） |
| `public/icons/apple-touch-icon.png` | 180×180 不透明 | iOS 主屏图标 |
| `public/favicon.svg` | 矢量 | 站点图标（圆角赤陶底 + 书本星芒） |

Android 原生资源由 `@capacitor/assets generate --android` 生成：`mipmap-{l,m,h,xh,xxh,xxxh}dpi/ic_launcher{,_round,_foreground,_background}.png`、`mipmap-anydpi-v26/ic_launcher{,_round}.xml`（adaptive icon，`inset 16.7%`）、`drawable*/splash.png`（竖屏/横屏/夜间共 27 张）。模板残留的默认 Capacitor 矢量 `drawable*/ic_launcher_background.xml`、`drawable-v24/ic_launcher_foreground.xml`、`values/ic_launcher_background.xml` 已删除，APK 中只包含 Read I.N.G 自己的图标与启动图。品牌改名后已重新执行 `npm run pwa:icons` 与 `npm run android:assets`：图标（无文字）保持不变，`resources/splash.png`、`resources/splash-dark.png` 以及全部 `android/app/src/main/res/drawable*/splash.png` 已更新为 “Read I.N.G” 新字标（竖屏/横屏中心裁切仍保持居中）。

---

## 7. Capacitor 配置与原生行为

`capacitor.config.ts`：

```ts
{
  appId: 'com.readest.reader',            // 技术标识：包名保持 com.readest.reader 不变
  appName: 'Read I.N.G',                  // 用户可见应用名（Android label 来源）
  webDir: 'dist',
  backgroundColor: '#F3EEE4',
  android: {
    backgroundColor: '#F3EEE4',
    allowMixedContent: true,             // 允许 https://localhost 页面访问用户自配 http 接口
    captureInput: true,
    webContentsDebuggingEnabled: false,
    adjustMarginsForEdgeToEdge: 'force', // Android 15 edge-to-edge：由 WebView 处理安全区
  },
  server: { androidScheme: 'https' },    // 未配置 server.url，永远加载包内 dist
}
```

- `AndroidManifest.xml`：`android:usesCleartextTraffic="true"`（仅用于本地/用户自配 HTTP 接口，如 Ollama `http://…:11434`、局域网 mock 服务）、`android:allowBackup="false"`（AI Key 等仅存本地且不进系统备份）、仅申请 `INTERNET` 权限。
- 桥接插件（`npx cap sync android` 后）：`@capacitor/app@7.1.2`、`@capacitor/filesystem@7.1.9`、`@capacitor/share@7.0.4` 三个原生插件。`android/capacitor.settings.gradle` 已 include `:capacitor-app` / `:capacitor-filesystem` / `:capacitor-share`；`android/app/capacitor.build.gradle` 已添加对应 `implementation project(...)`；`android/app/src/main/assets/capacitor.plugins.json` 已列出 `AppPlugin` / `FilesystemPlugin` / `SharePlugin`；`assets/capacitor.config.json` 的 `appName` 已同步为 `Read I.N.G`，`appId` 仍为 `com.readest.reader`。Web 端这些插件使用官方 no-op/Web 实现（仅原生分支才会被调用）。
- 文件选择（EPUB / TXT / Markdown / HTML / FB2 / CBZ / PDF）：通过 Capacitor `BridgeWebChromeClient.onShowFileChooser` 调用系统文件选择器，无需额外存储权限；v1.2.0 的 PDF 选择与 IndexedDB 持久化（`pdfFiles`，DB v2）待真机验证。
- 路由：应用使用 `HashRouter`，WebView 加载 `https://localhost/` 即可，无需 history fallback。

### 7.1 原生导出（Phase 1.5 基础能力，UI 侧待接入）

模块 `src/lib/nativeExport.ts`，导出：

```ts
export async function saveBlobForUser(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'>
```

- **浏览器 / PWA**（`!Capacitor.isNativePlatform()`）：`URL.createObjectURL(blob)` + `<a download>` 触发下载，4 秒后 `revokeObjectURL`，返回 `'downloaded'`。
- **原生 App**（`Capacitor.isNativePlatform()`）：
  1. JSON / 文本类内容以 `Encoding.UTF8` 写入 `Directory.Cache`（`recursive: true`，文件名只保留安全 basename，剔除路径分隔符与非法字符）；未知二进制内容退回 base64 写入（不传 encoding）；
  2. `Filesystem.getUri({ path, directory: Directory.Cache })` 取得 `file://` URI（`android/app/src/main/res/xml/file_paths.xml` 的 `cache-path` 已覆盖应用 Cache，Share 插件通过 `${applicationId}.fileprovider` 授权读取，Android 10+ 无需存储权限）；
  3. `Share.share({ title: filename, url: fileUri, dialogTitle: '导出 Read I.N.G 数据' })` 打开系统分享面板：用户选择“保存到文件 / Files”、网盘或其它应用后返回 `'shared'`；用户取消（Android 原生 reject `Share canceled`，或 `AbortError` / dismiss）返回 `'cancelled'`，不抛错；写缓存失败、取 URI 失败或分享面板无法打开等其它失败抛出可读中文 `Error`（`导出失败：…`）。
- 示例调用（UI 侧在 `downloadBlob` 内部分支或调用处替换即可，本 Agent 未修改 `ui-utils.ts` 与页面）：

```ts
import { saveBlobForUser } from '../lib/nativeExport';

const blob = await exportData();
const result = await saveBlobForUser(blob, `read-ing-backup-${formatDateStamp(new Date())}.json`);
if (result === 'cancelled') return; // 用户主动取消，不提示错误
toast(result === 'shared' ? '已打开系统分享/保存面板，可保存到文件或发送到其它应用' : '已开始导出');
```

- **当前状态（最终构建）**：UI 侧已接入——`src/components/ui-utils.ts` 的 `downloadBlob(blob, filename)` 已改为返回 `Promise<SaveBlobResult>` 并委托 `saveBlobForUser`，设置页“导出全部数据”与阅读报告“导出数据”等入口随之生效；最终 APK 已包含 Filesystem / Share 插件与 `nativeExport` 模块。浏览器/PWA 行为不变（`'downloaded'`），原生端通过系统分享面板保存（`'shared'` / `'cancelled'`）；真机分享面板表现仍未实机验证。
- 提示：分享面板里是否出现“保存到文件 / Files”取决于手机是否安装了对应文件管理器或云盘（原生 Android / Google Files / 各家文件管理器 / Drive 等）；少数目标应用可能不接受 `.json`。导出文件位于应用 Cache（系统低存储时可能清理），请提示用户通过分享面板保存到持久位置；缓存文件不做主动删除，同名导出会覆盖。

### 7.2 Android 返回键（Phase 1.5 基础能力）

模块 `src/lib/nativeShell.ts`：

```ts
export async function initNativeShell(): Promise<() => void> // 幂等；返回清理函数；Web 端返回 no-op
export function hasOpenOverlay(): boolean                      // 当前是否有可见弹层/抽屉（供诊断/测试）
export function handleNativeBackButton(): void                 // 单次返回键处理（供单测；正常由 App 监听触发）
export function isRootHashRoute(hash?: string): boolean        // 是否书库根路由
```

- `src/main.tsx` 在 `createRoot(...).render(...)` 前调用一次 `void initNativeShell();`（保留原字体/CSS 导入与渲染逻辑）。
- 仅原生环境注册 `App.addListener('backButton', handler)`。**注意事件名**：Capacitor 7 JS API / 类型定义使用驼峰 `'backButton'`（原生 `AppPlugin` 通过 `notifyListeners("backButton")` 触发）；旧写法的小写 `'backbutton'` 无法通过当前 `@capacitor/app` 类型检查。Web 端直接返回，不注册监听。
- 返回键处理顺序：
  1. **检测到可见弹层 / 抽屉 / popover**：选择器 `[data-readest-overlay]`、`[aria-modal="true"]`、`[role="dialog"]`、`[data-ai-popover]`、`[data-ai-modal]`、`[data-toc-drawer]`、`[data-appearance-drawer]`、`.modal-root`、`.reader-overlay`、`.reader-ai-layer`、`.reader-sheet`、`[data-state="open"]`、`.drawer`；过滤 `hidden`、`aria-hidden="true"`、`inert`（含祖先）以及自身或祖先 `display:none`、`visibility:hidden|collapse` 的元素。命中后向当前焦点元素（无则 `document.body`）派发 `new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })`，由 `useDialog` / `Modal` 既有的 document 捕获阶段 Esc 监听关闭最上层弹层/抽屉；**不会** `history.back()`，因此阅读器抽屉打开时不会离开阅读器。
  2. **无弹层且为书库根路由**（`#/`、`#`、`""`，忽略 `?query` 与尾部斜杠）：调用 `App.exitApp()` 退出应用。
  3. **无弹层且为子路由**（`#/read/...`、`#/stats`、`#/settings` 等）：`window.history.length > 1` 时 `window.history.back()`；否则设置 `window.location.hash = '#/'` 回到书库，避免无法回退而卡死。
- 为什么从焦点元素/body 派发而不是直接在 `window` 上 dispatch：`useDialog.ts` / `Modal.tsx` 的 Esc 监听挂在 `document` 捕获阶段，`window.dispatchEvent` 不会经过 document；从 `document.activeElement`（在抽屉/弹层内即面板自身）或 `body` 派发可经过 document 捕获阶段，并继续冒泡到 `window`（阅读器页面级快捷键监听在 window 上，会因 `defaultPrevented` 或弹层状态而忽略）。
- **真实 DOM 验证**：用当前 `src` 构建并在 Edge 无头浏览器实测 16/16 通过——阅读器基线无误报；目录抽屉（`data-toc-drawer`）、笔记与书签抽屉、排版抽屉（`data-appearance-drawer`）、AI 配置弹层（`data-ai-modal`）、设置页通用确认 Modal（`.modal-root` + `role=dialog`）均被识别为可见弹层，派发 Escape 后全部关闭且 hash 保持在 `#/read/sample-slow-reading` / `#/settings` 不变。另有 9 项临时 Vitest 单测（验证后已删除）覆盖：浏览器下载、Cache+Share 调用参数、`Share canceled` / `AbortError` → `'cancelled'`、可读中文错误、Web 端 no-op、原生幂等注册 `backButton`、根路由退 App、子路由 `history.back`、隐藏弹层过滤。
- **风险 / 限制**：
  - 真机返回键链路（`OnBackPressedCallback` → 原生 `notifyListeners("backButton")` → 本模块）未实机验证。
  - 以后新增的弹层/抽屉若既不带 `role="dialog"` / `aria-modal="true"` / 上述 class 或 data 属性，又没有 Escape 关闭逻辑，返回键将无法关闭它。约定：新弹层请带 `role="dialog"` + `aria-modal="true"`（或 `data-readest-overlay`）并支持 Esc（可直接复用 `useDialog` / `Modal`）。
  - 只对 `Escape` 键语义生效：若某弹层打开时用户正在输入框内，返回键仍会关闭该弹层（与桌面 Esc 一致），不会留给输入法/下拉候选处理。
  - 阅读器无弹层时按返回键回到上一页（通常为书库）；若是深链/状态恢复直接落在 `#/read/...` 且无历史记录，会先回到书库，再按一次才退出。
  - `AiPopover` 的 `aria-modal="false"` 分支已通过 `[data-ai-popover]` / `[role="dialog"]` / `.reader-ai-layer` 纳入检测（单测覆盖）；真实浏览器实测时因示例环境尚未配置 AI，点击 AI 按钮走的是 `AiSetupModal`。

### 7.3 音量键翻页（Android 原生层）

**结论：音量键机制已实现并编译通过，未实机验证**（本机无真机/模拟器，硬件按键事件与各厂商 ROM 行为需真机复核）。

- 实现位置：`android/app/src/main/java/com/readest/reader/MainActivity.java`，重写 `public boolean dispatchKeyEvent(KeyEvent event)`。
- 键位映射：

| 物理按键 | KeyCode | 派发事件 `detail.direction` | 语义 |
| --- | --- | --- | --- |
| 音量下键 | `KeyEvent.KEYCODE_VOLUME_DOWN` | `'next'` | 下一页 |
| 音量上键 | `KeyEvent.KEYCODE_VOLUME_UP` | `'prev'` | 上一页 |

- 注入的 JS（在 UI 线程通过 `webView.evaluateJavascript(script, null)` 执行）：

```js
window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'next' } })) // 音量下
window.dispatchEvent(new CustomEvent('readest:volume-key', { detail: { direction: 'prev' } })) // 音量上
```

- 与 ReaderPage 的契约：ReaderPage 监听 `window.addEventListener('readest:volume-key', handler)`，读取 `event.detail.direction`（`'next' | 'prev'`）执行翻页；**是否有弹层/抽屉打开、是否在输入框中、全文是否已到末尾等由 JS 侧判断并忽略**，原生层不感知 UI 状态，只负责在阅读器路由把按键翻译为事件。ReaderPage 已注册 `readest:volume-key` 监听（`src/pages/ReaderPage.tsx`：有弹层/抽屉、焦点在输入框/可编辑控件、或已到首末页边界时忽略事件；翻页成功后登记为真实交互）。若监听被移除，事件只是无害的 no-op。
- 生效条件（仅阅读器路由）：`getBridge()` 非空 → `getBridge().getWebView()` 非空 → `webView.getUrl()` 非空且包含 `"#/read/"`（Capacitor 实际地址形如 `https://localhost/#/read/sample-slow-reading`，带查询如 `?ai=1` 也命中）。**书库 `#/`、`#/stats`、`#/settings`、`#/read/...` 以外的路由，或 URL 为空 / WebView 尚未就绪时**，直接 `return super.dispatchKeyEvent(event)`，系统音量调节与音量条保持原样。
- 消费策略：在阅读器路由下，音量键的 `ACTION_DOWN` 与 `ACTION_UP` 一律 `return true` 消费掉，不调整系统音量、不弹系统音量条/提示音；音量调节请回到书库/设置等页面操作。
- 连按 / 长按策略：**仅处理 `ACTION_DOWN && repeatCount == 0`**——每按一次翻一页，长按产生的重复 DOWN 事件与 UP 事件被消费但不重复派发，避免长按瞬间连翻大量页面/刷屏 `evaluateJavascript`（用户快速连按音量键可连续翻页）。如以后希望长按连续翻页，可去掉 `getRepeatCount() == 0` 条件并加节流（例如 150ms）。
- 判空与线程：`dispatchKeyEvent` 回调在 Android 主线程（UI 线程）；`event`、`getBridge()`、`getWebView()`、`getUrl()` 均做了 null 检查，正常阅读器路由下 `isReaderRoute` 命中才注入 JS。
- 边界：若直接落在 `#/read/<不存在的书>` 的“未找到这本书”状态，原生层仍会拦截音量键并派发事件（路由仍是 `#/read/...`），由 JS 侧按无书可翻忽略；路由切换瞬间 `getUrl()` 可能仍是旧值，属毫秒级窗口，无实际影响。
- 编译验证（不依赖 `npm run build` / `tsc`，直接编译 Android Java）：
  - 命令：`gradle.bat compileDebugJavaWithJavac --no-daemon`（`JAVA_HOME`/`ANDROID_HOME` 按第 2 节设置）→ **`BUILD SUCCESSFUL in 19s`（75 actionable tasks）**，日志见 `release/compile-debug-java.log`。
  - `javap -p -classpath android/app/build/intermediates/javac/debug/compileDebugJavaWithJavac/classes com.readest.reader.MainActivity` 确认存在 `public boolean dispatchKeyEvent(android.view.KeyEvent)`；字节码中确认调用 `getBridge()`、`WebView.getUrl()`、`String.contains()`、`getAction()`、`getRepeatCount()`、`WebView.evaluateJavascript()`，并在未命中时回退 `BridgeActivity.dispatchKeyEvent`；类常量池包含 `#/read/` 与两条 `CustomEvent('readest:volume-key',{detail:{direction:'next'|'prev'}})` 脚本字符串。
- 未覆盖/风险：**未实机验证**；部分厂商 ROM 的音量键组合（如音量键+电源键截屏）或外接键盘/蓝牙音量键事件序列可能不同；在阅读器内若用户确实想调媒体音量，需要先离开阅读器（或后续改为长按/双击等更复杂手势）。`release/Read-ING-Android-v1.0.2.apk`（以及历史版本 `Read-ING-Android-v1.0.1.apk` / `v1.0.0.apk`）均已包含本拦截逻辑（`MainActivity` 编入 `classes.dex`，v1.0.2 构建日志见 `release/build-android-v1.0.2.log`）；因本机无真机/模拟器，硬件按键行为仍**未实机验证**。

---

## 8. 已知限制与后续事项

1. **未实机验证**：本机无真机/模拟器；v1.1.0 的覆盖升级、启动图裁切、edge-to-edge 安全区、软键盘、返回键、音量键翻页、长按选字、文件选择器及系统分享面板待设备验证。
2. **原生 WebView 导出文件（已实现并接入，待真机复核）**：浏览器 `<a download>` + `blob:` 在 Android WebView 中不可用。`src/lib/nativeExport.ts`（`saveBlobForUser`，走 Filesystem Cache + Share 系统分享面板）已接入 `src/components/ui-utils.ts` 的 `downloadBlob`，最终 APK 已包含 `@capacitor/filesystem` / `@capacitor/share` 插件与该模块；真机上的分享/保存面板行为、目标应用兼容性（`.json`）尚未实机验证。
3. **Android 返回键（已实现并打入最终 APK，待真机复核）**：`src/lib/nativeShell.ts` 已在原生环境注册 `App.addListener('backButton')`，按“有弹层 → 派发 Escape 关闭；无弹层且根路由 → `App.exitApp()`；子路由 → `history.back()`，无历史时回 `#/`”处理（见 7.2）。最终 APK 已包含该模块（`src/main.tsx` 调用 `initNativeShell()`）；真机返回键行为与延迟需复核。
4. **CORS / HTTP**：AI 翻译由 WebView 直接请求用户配置的接口，接口必须允许跨域（CORS）。`allowMixedContent: true` + `usesCleartextTraffic: true` 已允许 `https://localhost` 页面访问 `http://` 本地接口；但 Ollama 需以 `OLLAMA_ORIGINS=*`（或包含 `https://localhost`、`http://localhost`）启动才能跨域，局域网自建 mock 同理。`localhost` 在手机上指向手机自身，访问电脑上的服务需填写电脑局域网 IP。
5. **数据存储**：全部数据位于 WebView IndexedDB（`readest-db`），卸载 App 或清除应用数据会丢失；`allowBackup=false` 故不参与系统自动备份；跨设备迁移请用后续修好的导出/导入或浏览器备份。PWA 与 APK 的数据互不相通。
6. **字体体积**：离线中文字体分片使 APK 约 31 MB（`noto-serif-sc-extra` 6.26 MB、`noto-sans-sc-extra` 4.49 MB 最大）；SW 仅在运行时按需缓存实际用到的字体分片，不预缓存全部字体。
7. **WebView 与浏览器差异**：无地址栏/安装提示/浏览器下载管理器；导出走系统分享面板；单词透镜会提供维基百科外链，其打开行为待 Android 设备验证。`webContentsDebuggingEnabled: false` 为发布默认，需要 `chrome://inspect` 调试时可在 `capacitor.config.ts` 临时改为 `true` 重新构建。
8. **PWA 仅在生产构建注册 SW**：`npm run dev`（Vite 开发服务器）不注册；`vite preview` 与静态托管注册。`index.html` 内联的注册脚本会被 Vite 提升进入口 bundle，已实测生产 bundle 中包含注册逻辑且原生环境跳过。
9. **v1.2.0 新增能力的已知限制（均未实机验证）**：
   - **PDF**：单页 canvas 渲染（一次仅保留当前页），保留原始页面外观但不支持重排/文字选择样式设置；加密 PDF 仅提示“已加密，需要密码”而不提供解密；不支持表单填写、注释编辑、文档内脚本与外部链接跳转；扫描版页面只按图像显示（无文本层，不参与语言检测）；导入时整份 PDF 原始字节写入 IndexedDB `pdfFiles`，受 WebView 存储配额限制，超大 PDF 可能导入失败；PDF 进度复用 `ReadingProgress` 的页码语义，不写阅读时长 sessions。Edge 实测 4 页样例在桌面 1404×1986（dpr=2）与移动端 390 宽均正常，但大页数/大幅面 PDF 的 WebView 内存与渲染耗时未在真机验证。
   - **朗读**：Android 上原生插件 `NativeTts` 优先于 Web Speech（Android WebView 通常不提供 `speechSynthesis`）；原生插件以 `Locale.forLanguageTag` 设置语言，设备缺少对应中文/英文系统语音包时提示“当前设备没有可用的中文/英文语音”，需用户在系统设置中安装/启用 TTS 语音数据；Android `TextToSpeech` 没有系统级 pause，原生端的“继续”会重读当前分块（不是从句中续读）；`onDone/onError` 经主线程 Handler 回传，`TTS_SERVICE` 包可见性查询需真机复核。浏览器端 Web Speech 若只提供在线音色（`localService=false`），面板会显示联网提示；自动化仅在 Edge 中以 mock 的 `speechSynthesis` 验证状态流，未真实发声。
   - **PWA 离线 PDF**：Service Worker `v1.2.0` 安装时预缓存 PDF.js worker/CMaps/标准字体（`pdfjs/manifest.json` 187 项）与按需 PDF 代码分片（`pdfjs/precache.json`），并忽略 `Vary` 以兼容静态托管/预览服务器；已用 Edge 断网实测导入并渲染第 1、2 页。首次访问必须在线完成安装与预缓存后才能离线使用（与 PWA 既有行为一致）；原生 APK 不注册 SW，资源全部在包内。
10. **最终交付构建**：v1.0.0 于 2026-12-28 完成（`release/Read-ING-Android-v1.0.0.apk`，32,634,454 字节，SHA-256 `b7149f14…b415c`，历史产物保留）；v1.0.1（CEFR 最终版，`release/Read-ING-Android-v1.0.1.apk`，38,400,346 字节，SHA-256 `07ada232…8d9e2`，`versionCode 2`，历史产物保留）之后，**v1.0.2 最终构建完成**（构建时间 2026-12-29T00:26:55.975Z）：`npm.cmd run android:apk`（web build 15.3s → cap sync 2.1s → `BUILD SUCCESSFUL in 41s`）产出 `release/Read-ING-Android-v1.0.2.apk`（39,102,636 字节 / 37.29 MB，SHA-256 `d8e36f00…d352a2`，`versionCode 3` / `versionName 1.0.2`），包含 TXT GBK/GB18030 自动识别与 CEFR 8276 词表单词透镜（入口 JS `index-Cf-qnJ_Z.js` 3.16 MB）；`assets/public` 与最终 `dist/` 337/337 一致，PWA 39/39，完整校验记录见 `release/verify-apk.txt`。后续如再修改代码，请重新执行 `npm run build`、`npm test`、`npm run android:apk` 并更新校验记录。
