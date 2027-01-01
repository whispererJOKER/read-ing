# Read I.N.G v1.11.0 发布说明（待组长复核发布）

> 版本：`1.11.0`（`versionCode 15`）· 基线：已发布 `v1.10.0` · DB 仍为 `readest-db` v5（10 stores 不变），完整备份 schema 仍为 1，旧库与旧备份直接兼容；`BookFormat` 11 种不变；无新增 npm 运行时依赖。
> 本版交付 **内置离线英汉词典（FreeDict+WikDict eng-zho，CC BY-SA 4.0）**、**查词按需加载**、**PWA/Android 包内离线可用**与**生词本一键本地批量补空释义**。保留 CEFR 词表、用户词典包、AI 单次逐词释义与旧库/备份兼容；不自动联网、不调用外部翻译/词典服务、不产生费用。仅创建本地提交与 `v1.11.0` tag，**不推送远端**；推送与 GitHub Release 由组长复核后执行。

## 接手核验（前任未跟踪产物）

前任留下的未跟踪文件 `public/dict/`（27 个分片 + manifest + NOTICE + CC BY-SA 4.0 原文 + `precache.json`）与 `scripts/build-freedict-en-zh.mjs` 已先核验并直接复用，未重复研究：

- 源 TEI（本地 `.tools/freedict/eng-zho.tei`，不入库）：**9,261,275 字节**，SHA-256 `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797`，edition `2026.12.07`，19,345 词头，CC BY-SA 4.0 头部标记齐全。
- 用脚本向临时目录重新生成并与仓库产物比对：**28/28 JSON（27 分片 + manifest）与 `precache.json` 逐文件 SHA-256 完全一致（0 差异）**，脚本确定性成立；未修改/重新生成仓库数据文件。
- 完整性逐条校验：**18,102 唯一归一化词头 / 19,271 词性义项 / 25,823 条中文译文**，0 条异常（每条至少 1 个义项、每条义项至少 1 条含 CJK 字符译文）；27 分片 JSON 共 **1,087,858 字节**（+ manifest 3,726 B + precache 884 B）；含 `NOTICE.md`（2,631 B）与 `LICENSE-CC-BY-SA-4.0.txt`（20,138 B）的 `public/dict/` 共 **1,115,237 字节**。
- 许可与再分发：**CC BY-SA 4.0**（Copyright (C) 2002-2026 Wiktionary contributors；Copyright (C) 2014-2026 Karl Bartel (WikDict)；FreeDict project），源 URL、固定版本、哈希、修改说明与许可原文均已随数据保留，并更新 `THIRD_PARTY_NOTICES.md`、`docs/bundled-dictionary.md`、`docs/dictionary-package-format.md`。
- 未删除任何他人变更；本机未跟踪的 v1.1.1 三个历史文件（`release/Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`release/build-info-v1.1.1.json`）保持未跟踪/未暂存/未提交。

## 新增

### 1. 内置离线英汉词典（FreeDict+WikDict eng-zho，CC BY-SA 4.0）

- **数据**：18,102 词头 / 19,271 义项 / 25,823 中文译文，27 个首字母分片（`a.json`…`z.json`、`other.json`）+ `manifest.json` + `NOTICE.md` + `LICENSE-CC-BY-SA-4.0.txt` + `public/dict/precache.json`，位于 `public/dict/freedict-en-zh/`。
- **覆盖实测**：与 Word Lens 归一化词集合（8,219 个唯一词形，对应 8,276 词条）交集 **4,665**，为内置词表新增 **13,437** 个英语词头（如 `futile`、`ubiquitous`、`taxonomy`、`quill`、`velvet`、`gargoyle`、`albatross`、`thimble` 等 CEFR 词表外词）。这是阅读辅助词表而非完整词典，含繁体/异体与少量偏门/不精确义项，缺部分屈折形式与常见词；**未机器翻译、未改写/编造源释义**。
- **生成方法**：`scripts/build-freedict-en-zh.mjs` 校验源字节数/SHA-256/edition/词头数/许可头后，提取 `<orth>`、`<pos>`、中文 `<quote>`，清理标记与实体，NFKC+小写归一化词头，合并重复词头/词性、去重译文、每词性最多 6 条，过滤无中文译文条目，按首字母分片并输出确定性 JSON 与 manifest/precache。脚本不下载数据、不修改源文件、保留 LICENSE/NOTICE。

### 2. 查词按需加载与候选优先级

- 新增 `src/lib/lexiconNormalize.ts`（共享词形归一化，`lexicon.ts` 继续导出同名函数）与 `src/lib/bundledDictionary.ts`：
  - 仅按归一化词头首字母加载同源静态分片 `dict/freedict-en-zh/<shard>.json`；应用启动、打开词典面板、添加生词均不请求分片；首次查 `futile` 只请求 `f.json`，同分片 `fable` 命中内存缓存 0 新请求，`taxonomy` 才请求 `t.json`，`zzzqx` 只请求 `z.json` 并在不存在时返回空。
  - 分片解析校验 schema/shard/大小上限 512 KiB/词条上限 6,000/词条与译文长度与数量；损坏、404 或离线不可用时返回 `null`（不抛出、不阻断同步词表），失败分片不缓存以便恢复后重试。
  - 中文/日文/韩文/俄文等非拉丁脚本查询不发起分片请求；非英语查询/词条（如 `fallbackLanguage: 'fr'`）不追加英语内置候选，避免同形词污染；只有占位释义（生词本已收藏、暂无释义）时不再返回占位文本，避免把占位写入 `definition`。
- `src/lib/lexicon.ts`：
  - 同步基础层 `lookupLexiconCandidates` 行为不变：**本机生词本 > Word Lens CEFR + 原创多语言基础词表 > 用户导入词典包**；合并候选时补充保留 CEFR 等级（即使生词本候选在前）。
  - 新增 `lookupLexiconCandidatesAsync` 在基础层后按需加载内置词典并合并同语言候选，内置词典优先级低于上述来源；候选来源标注 `FreeDict+WikDict 英汉词典 · CC BY-SA 4.0`。
- 入口集成：生词本编辑弹窗「离线查词（内置英汉 + 词表 + 词典包）」先同步展示生词本/CEFR/用户包结果，再按需加载分片合并；阅读器选区「收藏生词」异步查词后写入 `definition`，失败仍可无释义收藏；Word Lens 透词释义与 CEFR 等级逻辑不变。
- 词典包面板新增内置词典说明卡（名称、18,102 词、CC BY-SA 4.0、版本 2026.12.07、按需加载/预缓存、来源与 NOTICE/LICENSE 路径）；原用户词典包导入/移除/校验/来源展示不变。

### 3. 生词本一键本地批量补空释义

- 新增 `src/lib/vocabularyFill.ts` 与生词本结果栏「一键补空释义（N）」按钮（`data-testid="vocab-fill-missing"`）：
  - 仅处理 `definition` 为空/空白的词条；对每条按离线候选顺序（CEFR/基础词表、已导入词典包、内置 FreeDict 英语分片）解析；**不覆盖任何已有释义**（含手工释义与已采用 AI 释义），已有释义条目不进入解析也不写库，`updatedAt` 保持不变。
  - 更新时仅设置 `definition` 与 `updatedAt`，保留 `word/language/context/contextBefore/contextAfter/bookId/bookTitle/chapterIndex/blockId/aiDefinition/aiDefinitionModel/aiDefinitionAt/createdAt` 等全部字段；未命中词保持为空，不写占位/伪造释义；resolver 异常按未找到处理，单条失败不影响其他条目。
  - 全程**仅本地**：不调用 AI、不发外部请求、不收费；只按需读取尚未缓存的内置分片（已加载过的同片不再请求）。完成后汇总「已补全 X 条，未找到 Y 条，保留已有释义 Z 条（仅本地词表/词典包，未调用 AI）」，再次点击仅处理剩余空释义。
  - 逐词 AI 释义（显式勾选确认、单次请求、可取消/重试、候选不自动覆盖）保持原样，与批量本地补全相互独立。

### 4. PWA 与 Android 包内离线

- `public/sw.js`：`SW_VERSION='v1.11.0'`（缓存 `read-ing-shell-v1.11.0`）；安装时读取 `./dict/precache.json` 预缓存 28 个词典 JSON；同源 `/dict/` 资源进入缓存优先策略，断网回退缓存；PDF.js 预缓存与原生壳不注册 SW 逻辑不变。
- `src/lib/bundledDictionary.ts` 通过 Vite 构建注入的 `BASE_URL` 解析同源路径；Android WebView 由本地 `https://localhost/dict/...` 读取随 APK 打包的 `assets/public/dict/**`（不依赖 Service Worker），实测 APK 内 31 个 `dict/` 文件与定版 `dist/` 哈希一致。
- 版本同步：`package.json` / `package-lock.json` `1.11.0`；Android `versionCode 15`、`versionName` 仍读取根 `package.json`；`tests/core-version.test.ts` 与 `scripts/e2e.mjs` 同步 `v1.11.0`。

## 未包含 / 明确边界

- **Android 真机/模拟器未实测**：断网/飞行模式下 WebView 读取包内 `dict/`、软键盘、触摸、旧库 v5 覆盖升级与既有原生行为仅完成 APK 静态审计（签名/zipalign/Manifest/包内资源逐文件哈希），未做设备运行验证；PWA 断网在 Edge 实测。
- 内置词典仅为英语→中文阅读辅助数据，非完整词典、不保证释义精确；无发音音频、无 OCR、无图片；中文/其他语言词条仅使用原有原创基础词表与用户导入词典包。
- 查词按需加载的分片是同源静态资源（PWA 安装时预缓存/Android 包内文件），**不访问外站、不自动联网调用 AI、不收费**；内置词典分片加载失败仅降级为既有词表，不报阻断错误。
- **不包含**：AI 批量补释义/后台自动补全/自动计费、Yomitan/RDICT/MDX ZIP 词典包、外部在线词典 API、MOBI/KF8 扩展；**KF8/AZW3、HUFF/CDIC 仍未支持**，DRM/加密电子书始终不支持。
- 本轮未更改 DB schema（仍 v5 / 10 stores）、备份 manifest schema（仍 1）与 `BookFormat`；用户词典包、生词 AI 缓存字段、旧库/旧备份/旧 JSON 直接兼容。

## 验证与发布物（本地实测，待组长复核后发布）

- **类型检查 / 单元测试**：`tsc --noEmit` 通过；Vitest **32 文件 / 454 项通过**（新增 `tests/core-bundled-dict.test.ts` 12 项：manifest/precache/分片/字节数与中文译文校验、NOTICE/LICENSE 与脚本固定哈希、按需分片与缓存/损坏重试、异步聚合与 CEFR/用户包优先级、非英语隔离/占位释义、批量补空不覆盖字段保持、用户词典包补空；既有 442 项全部回归）。
- **定向 Edge QA**：`scripts/qa-v1110.mjs` **4/4 步 / 26/26 断言通过**（版本 v1.11.0 / DB v5 10 stores、内置词典说明面板、启动与面板不加载分片、`futile` 仅取 f.json / `fable` 缓存复用 / `taxonomy` 取 t.json / `lantern` 保留 CEFR+合并 FreeDict / `zzzqx` 命中用户包且来源 CC0-1.0、会话内仅请求 f/t/l/z 各 1 次、批量补空 7 补全/1 未找到/2 保留、二次点击 0 补全数据不变、PWA 预缓存 28 个词典 JSON、断网导航并批量补空 taxonomy/quill、390px 无横向溢出；页面错误 0、未预期 console error 0、外部请求 0、无 AI 请求）。最终构建浏览器 Resource Timing 实测分片加载 **3.2–3.9 ms**（本地 preview；f.json 13,441 B transfer、t.json 18,115 B、l.json 11,880 B、z.json 1,852 B）；自动化点击→显示含渲染与轮询约 255–285 ms，不代表真机/慢网。
- **全量回归**：`qa-v1100` **7/7 步 / 29/29 断言**（runtime 0 异常）；`qa-v190` **7/7 步 / 28/28 断言**（仅 2 条故意 mock 500 预期 console error，runtime 0 未预期异常）；`qa-v180` **6/6 步 / 21/21**（runtime 0）；`qa-v170` **8/8 步 / 39/39**（runtime 0）；`qa-v160` **7/7 步 / 30/30**（runtime 0）；`qa-v140` **14/14 步 / 97/97**（runtime 0）；`qa-v130` **78/78**；`qa-v120` **71/71**；断网 PWA `qa-v120-offline` **5/5**（SW 预缓存 187 个 PDF.js 资源+分片仍通过，断网导入并渲染 PDF 1/2 页）。
- **完整 E2E**：`scripts/e2e.mjs` **28/28 步 / 283/283 断言通过**（435.2 秒；未预期 console/page/网络异常 0；故意触发并放行异常 6；Recharts 宽高警告 0；本地 mock AI 请求 30；截图刷新；A1 品牌/版本 v1.11.0、C12b/D20/E21 英语阅读/设置/移动端、C13–C17 AI 翻译缓存/取消/401、C18 单词透镜/CEFR 嵌套与浮层、B5–B10 阅读计时/续读等全部通过）。
- **PWA**：`scripts/verify-pwa.mjs` **43/43 通过**（原 39 项 + 新增：dist/dict 28 JSON + LICENSE/NOTICE 完整与 manifest 18,102/CC BY-SA 4.0、SW 预缓存词典逻辑、安装时缓存 28 个词典 JSON、离线通过 SW 缓存成功读取并解析 `u.json`；缓存 `read-ing-shell-v1.11.0`，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW）。
- **签名 APK**：`release/Read-ING-Android-v1.11.0.apk`，**42,112,005 字节（40.16 MB）**，较 v1.10.0（41,775,187 字节）**+336,818 字节（+0.32 MB）**；SHA-256 `941f48ef819bcdc8cf903b6cc73aa69e8d1a40a767d6cf4c6025343e76b80d61`（与 `.apk.sha256`/`build-info-v1.11.0.json` 一致）；`versionCode 15` / `versionName 1.11.0` / 包名 `com.readest.reader`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.10.0 一致）；`zipalign -c -P 16 4` 通过；ZIP 1,026 文件（解压 53,450,489 字节 / 50.97 MB）；`assets/public` 与定版 `dist/` **559/559** 逐文件哈希一致（561 文件；额外 2 个 0 字节 cordova 文件）；`dict/` **31 文件 / 1,115,237 字节**（28 个 precache 文件 0 缺失，manifest 18,102 / 2026.12.07 / CC BY-SA 4.0，LICENSE/NOTICE 均在包内，`z.json` 含 `zephyr` 释义）；`pdfjs/` 189 文件（3.22 MB）；`index.html` SHA-256 `256065ba53ad009801161ae4d6d1170ff6f7206a0db15774eb128f83ff0f170b`；入口 JS `assets/index-DYlt8Bcl.js`（3,787,893 B，较 v1.10.0 +7,455 B，未内联词典 JSON），CSS `assets/index-BaUURJM0.css`（652,543 B）；入口 JS 含 `freedict-en-zh`/`vocab-fill-missing`/`FreeDict+WikDict`/`CC BY-SA 4.0` 与注入的 `1.11.0`，不含 `v1.1.1`；`OVERALL: PASS`（`release/verify-apk-v1.11.0.txt`、`.tools/apk-audit-v1110.txt`）。历史 APK v1.10.0/v1.9.0/v1.8.0 哈希复核未变；v1.1.1 三个本地未跟踪文件保留未提交。**Android 真机/模拟器未安装实测**（仅静态审计与 PWA 断网实测）。
- **记录文件**：`docs/release-notes-v1.11.0.md`、`docs/qa-v1110-report.md`、`docs/bundled-dictionary.md`、`release/verify-apk-v1.11.0.txt`、`release/build-info-v1.11.0.json`、`release/build-android-v1.11.0.log`、`.tools/apk-audit-v1110.txt`、`docs/screenshots/v1110-*.png`。
- **发布流程**：完成本地提交与 `v1.11.0` tag；**不推送远端**，不覆盖历史 tag/资产，v1.1.1 三文件保持本地未跟踪；由组长复核后推送并创建 GitHub Release。
