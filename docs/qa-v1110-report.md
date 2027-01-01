# Read I.N.G v1.11.0 QA 验收报告

> 版本：`1.11.0`（`versionCode 15`，`SW_VERSION='v1.11.0'`）· 基线：已发布 `v1.10.0` · 日期：2027-01-01（本地时区）
> 范围：**内置 FreeDict+WikDict eng-zho 离线英汉词典（CC BY-SA 4.0）**、按需分片查词、PWA 断网与 Android 包内可用、生词本一键本地批量补空释义；保留 CEFR、用户词典包、AI 单次逐词释义与旧库/备份兼容。
> 无 Android 真机/模拟器：APK 仅完成签名/zipalign/Manifest/包内资源逐文件哈希静态审计；PWA 断网使用 Edge 实测；自动化未调用真实计费 AI；未推送远端。

## 1. 功能覆盖（实际实现与真实覆盖）

| 需求 | 实际实现 | 真实覆盖证据 | 未覆盖 / 限制 |
| --- | --- | --- | --- |
| 验证并复用前任未跟踪词典产物 | 核验源 TEI（9,261,275 B / SHA-256 `bdc5ccd3…5411797` / edition 2026.12.07 / 19,345 词头 / CC BY-SA 4.0 头部）；`scripts/build-freedict-en-zh.mjs` 向临时目录重建并与仓库产物逐文件比对 | 28/28 JSON + `precache.json` SHA-256 完全一致（0 差异）；18,102 词头 / 19,271 义项 / 25,823 中文译文，0 异常；未重新生成/改写仓库数据 | 源 TEI 保存在本机 `.tools/freedict/eng-zho.tei`（不入库）；重建需自备源文件（脚本不下载） |
| 数据许可明确、更新 notices/生成方法 | CC BY-SA 4.0；保留版权归属（Wiktionary contributors / Karl Bartel / FreeDict）；`public/dict/freedict-en-zh/NOTICE.md` + `LICENSE-CC-BY-SA-4.0.txt`；`THIRD_PARTY_NOTICES.md`、`docs/bundled-dictionary.md`、`docs/dictionary-package-format.md`、`docs/release-notes-v1.11.0.md` | 单测检查 NOTICE/LICENSE、脚本固定哈希/字节数/词头数；`verify-pwa` 检查 dist 内 LICENSE/NOTICE；APK 审计检查 LICENSE/NOTICE 与 31 个 dict 文件入包 | 许可是数据源声明与原文固化；应用不联网核验上游许可；再分发须保留声明并遵守相同方式共享 |
| 扩大内置离线英汉释义覆盖 | 18,102 词头（27 分片 JSON 1,087,858 B + manifest/precache）；与 Word Lens 归一化唯一词形 8,219 交集 4,665，新增 13,437 英语词头 | 单测全量遍历所有分片/词条/义项校验中文译文；QA 实测新增词 `futile`=徒劳、`fable`=寓言、`taxonomy`=分类学、`ubiquitous`=无处不在、`quill`=笔/羽毛、`lantern` 合并 燈籠；边界词 `plinth`/`zzzqx` 无释义 | 阅读辅助词表非完整词典：含繁体/异体（蘋果）、偏门或不精确义项（`machine`→機、`futile` 含 徒勞的），缺部分屈折/常见词（books/went/serendipity）；未机器翻译/未编造 |
| 查词按需加载 | `src/lib/bundledDictionary.ts` 按首字符取分片、同源 `fetch`、内存缓存、schema/大小/数量/长度校验、失败返回 null；`lookupLexiconCandidatesAsync` 合并候选；编辑弹窗先同步基础层再异步合并；阅读器选区收藏异步查词 | `qa-v1110`：启动 0 分片请求、打开词典面板 0 请求、添加生词 0 请求；`futile`→仅 f.json、`fable`→0 新请求、`taxonomy`→仅 t.json、`lantern`→仅 l.json、`zzzqx`→仅 z.json；会话内 f/t/l/z 各 1 次，其余 23 分片未加载；Resource Timing 2.1–3.6 ms（本地 preview）；单测覆盖缓存/损坏/404/错误重试/中文跳过 | 只覆盖英语→中文；非英语/中文不追加英语候选；首次查词依赖本地静态分片可取（PWA 已预缓存/APK 包内）；慢网/真机延迟未实测；未做屈折词形回退 |
| 保留 CEFR、用户词典包、AI 单次释义 | 同步基础层顺序不变（生词本 > Word Lens CEFR/原创词表 > 用户包），合并候选保留 CEFR；内置词典排在用户包之后；Word Lens 透词/弹层不变；AI 单次释义 UI/流程不变 | 单测优先级 sources 顺序：本机生词本 → WordMaster → 测试词典包 → FreeDict，CEFR 保留；`qa-v1110`：`lantern` 释义含 CEFR/WordMaster 与 FreeDict，`zzzqx` 命中用户包 QA 原创测试词典 · CC0-1.0；旧 `qa-v190` 7/7 步 28/28 断言回归（AI 问书/词典包/逐词 AI 释义/取消重试/390px，无真实 AI）；旧 `core-dictionary`/`core-vocab-ai`/`core-word-lens` 单测回归 | AI 自动化仅本地 mock，未真实计费；用户词典包仍限 `read-ing-dictionary-v1` JSON（≤2 MiB）；不支持 Yomitan/RDICT/MDX ZIP |
| 生词本一键本地批量补空释义 | `src/lib/vocabularyFill.ts` 只遍历空/空白 `definition`；按本地词表/已导入包/内置 FreeDict 解析；只更新 `definition` 与 `updatedAt`，保留其余字段；未命中保持空不写占位；编辑弹窗/结果栏按钮、汇总提示 | 单测 3 项（只补空/字段保持/不覆盖/异常未找到/用户包补非英语/已有释义不调用 resolver）；`qa-v1110`：8 条空释义补全 7 条、未找到 `plinth` 1 条、保留已有 2 条（`velvet`/`serendipity` 释义与 `updatedAt` 逐字段不变）；二次点击已补 0/未找到 1/保留 9 且数据库完全不变；只请求未缓存分片 u/q/p；无 AI/外站请求 | 仅离线本地补全，不是 AI 批量释义、不保证生僻词收录；未在真机大生词本（数千条）测试耗时；无后台/自动补全 |
| PWA 断网可用 | `public/sw.js` 版本 v1.11.0；安装时读取 `dict/precache.json` 预缓存 28 个 JSON；`/dict/` 缓存优先后失败回退缓存；原生壳仍不注册 SW | `qa-v1110`：SW 激活/控制，缓存 `read-ing-shell-v1.11.0` 含 28 个词典 JSON + 入口 JS；断网导航 `#/notebook` 成功；断网点击批量补空 `taxonomy`=分类学、`quill`=笔/羽毛，保留手工 `lantern`；390px 无横向溢出（docSw=390）；`verify-pwa` 校验 dist 词典完整、SW 预缓存、离线分片 fetch 成功 | Edge 移动视口断网实测，非真机；断网前需完成首次 SW 安装缓存；未测试配额极低/缓存被清理场景 |
| Android 包内可用 | `public/dict/**` 随 Vite 构建进 `dist/dict/**`，`cap sync` 打包入 APK `assets/public/dict/**`；应用从本地 `https://localhost/dict/...` 读取 | 签名 APK 审计：assets/public 与定版 dist 逐文件一致；APK 内 `dict/` 31 个文件（28 JSON + NOTICE + LICENSE + precache）完整、28 个 precache 文件 0 缺失；manifest 18,102/2026.12.07/CC BY-SA 4.0；z.json 含 zephyr 释义；入口 JS 含 freedict-en-zh/vocab-fill-missing/FreeDict+WikDict/CC BY-SA 4.0 且未把词典正文打进 JS | **Android 真机/模拟器未安装实测**：断网/飞行模式 WebView 读取包内分片、软键盘、触摸、覆盖升级均未真机验证；仅静态审计包内资源与 PWA 断网实测 |
| 测量：词条/覆盖、加载时间、包体变化 | 词条/覆盖：18,102 词头、19,271 义项、25,823 译文、新增 13,437；加载时间：分片 3.2–3.9 ms（最终构建本地 preview Resource Timing），自动化 click→显示 0.255–0.285 s 含轮询/渲染；包体：public/dict 1,115,237 B，入口 JS 3,787,893 B（较 v1.10.0 +7,455 B，未内联 1.09 MB 词典），APK +336,818 B（+0.32 MB） | 单测/QA 实测见下表与日志；`docs/screenshots/v1110-*.png` | 加载时间为本地 preview 数值，非慢网/真机；APK 压缩后增量见第 4 节实测 |
| 旧库/备份兼容、版本/许可与交付 | DB v5 / 10 stores / 备份 schema 1 / BookFormat 11 不变；无新增 npm 运行时依赖；`package.json/package-lock.json` 1.11.0；Android versionCode 15；SW v1.11.0；`tests/core-version`/`e2e` 同步 | 单测 `core-dictionary`/`core-vocabulary`/`core-backup`/`core-db` 等全量回归；`qa-v1110` DB v5/10 stores；`qa-v190` 词典包/备份相关回归；完整 E2E 回归；本地提交/tag 不推送 | 未真机验证覆盖升级数据保留；未推送远端/GitHub Release（组长复核后执行）；v1.1.1 三个本机未跟踪文件保留未提交 |

## 2. 数据源与许可核验记录

- 源 TEI 本地路径 `.tools/freedict/eng-zho.tei`（不入库）：9,261,275 字节，SHA-256 `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797`，edition `2026.12.07`，`<extent>19345 headwords</extent>`，头部含 CC BY-SA 4.0 URL 与版权归属（Wiktionary contributors、Karl Bartel (WikDict)、FreeDict project）。
- 重建校验：`node scripts/build-freedict-en-zh.mjs --input .tools/freedict/eng-zho.tei --out <临时目录>` 输出 28 个 JSON + `precache.json`，与 `public/dict/` 的 28 个 JSON 逐文件 SHA-256 一致、precache 完全相同（28/28，0 差异）。
- 仓库产物（`public/dict/` 共 31 文件 **1,115,237 字节**）：`freedict-en-zh/manifest.json`（3,726 B）、27 个分片（合计 1,087,858 B）、`NOTICE.md`（2,631 B）、`LICENSE-CC-BY-SA-4.0.txt`（20,138 B）、`precache.json`（884 B）。
- 词条覆盖：18,102 归一化词头 / 19,271 词性义项 / 25,823 中文译文；与 Word Lens 归一化词集合（8,219 唯一词形，对应 8,276 词条）交集 4,665，新增覆盖 13,437 词头。
- 披露限制：数据为 Wiktionary 自动生成阅读辅助词表，非完整/权威词典；含繁体/异体及少量偏门/不精确义项，缺部分屈折形式与常见词；未由本项目机器翻译、改写或编造释义；不包含英文释义。

## 3. 自动化结果（2027-01-01 本地实测）

| 项目 | 结果 | 证据/日志 |
| --- | --- | --- |
| `tsc --noEmit` | 通过 | `npm.cmd run typecheck` |
| Vitest 全量 | **32 文件 / 454 项通过**（既有 442 + 新增 `core-bundled-dict` 12） | `.tools/test-all-v1110.log` |
| 定向浏览 QA `scripts/qa-v1110.mjs` | **4/4 步 / 26/26 断言通过**；页面错误 0、未预期 console error 0、badResponses 0、failedRequests 0、外部请求 0、无 AI 请求 | `.tools/qa-v1110.log`；`%TEMP%\opencode\qa-v1110\qa-v1110-summary.json`；截图 `docs/screenshots/v1110-*.png` |
| 加载时间实测 | 最终构建 Resource Timing：f.json 8.8ms / t.json 4.2ms / l.json 4.7ms / z.json 2.9ms（本地 preview；transferSize 13,441 / 18,115 / 11,880 / 1,852 B）；自动化 click→释义显示 0.255–0.285 s（含 React 渲染与轮询，不等于网络 RTT） | `.tools/qa-v1110.log` SUMMARY metrics |
| 包体变化 | 入口 JS `assets/index-DYlt8Bcl.js` 3,787,893 B（v1.10.0 为 3,780,438 B，+7,455 B）；CSS `index-BaUURJM0.css` 652,543 B；词典以 `dist/dict/` 静态资源单独分发（31 文件 1,115,237 B）；dist 528 → **559 文件**（+31）；APK 41,775,187 → **42,112,005 B**（**+336,818 B / +0.32 MB**） | `.tools/build-v1110.log`、`.tools/apk-audit-v1110.txt`、`release/verify-apk-v1.11.0.txt` |
| 回归 `qa-v1100` | **7/7 步 / 29/29 断言通过**；runtime 0 异常（页面/console/坏响应/失败请求/外部请求均为 0） | `.tools/qa-v1100-v1110.log` |
| 回归 `qa-v190` | **7/7 步 / 28/28 断言通过**；2 条故意 mock 500 预期 console error，runtime 0 未预期异常、0 外部请求 | `.tools/qa-v190-v1110.log` |
| 回归 `qa-v180` | **6/6 步 / 21/21 断言通过**；runtime errors=0 pageErrors=0 external=0 badResponses=0 failedRequests=0 | `.tools/qa-v180-v1110.log` |
| 回归 `qa-v170` | **8/8 步 / 39/39 断言通过**；runtime 0 异常；大库 10,104 段/952,362 字符查询仍约 289ms | `.tools/qa-v170-v1110.log` |
| 回归 `qa-v160` | **7/7 步 / 30/30 断言通过**；runtime 0 异常 | `.tools/qa-v160-v1110.log` |
| 回归 `qa-v140` | **14/14 步 / 97/97 断言通过**；runtime 0 异常 | `.tools/qa-v140-v1110.log` |
| 回归 `qa-v130` | **78/78 断言通过**（0 失败步骤） | `.tools/qa-v130-v1110.log` |
| 回归 `qa-v120` | **71/71 断言通过**（0 失败步骤） | `.tools/qa-v120-v1110.log` |
| 断网 PWA `qa-v120-offline` | **5/5 通过**（SW 预缓存 187 个 PDF.js 资源+分片，断网导入并渲染 PDF 第 1/2 页，worker 由 SW 响应） | `.tools/qa-v120-offline-v1110.log` |
| PWA 校验 `verify-pwa.mjs` | **43/43 通过**（原 39 + 新增 4：dist/dict 完整与 manifest 18,102/CC BY-SA 4.0、SW 预缓存词典逻辑、安装缓存 28 个词典 JSON、离线读取解析 `u.json`；缓存 `read-ing-shell-v1.11.0`，入口预缓存，离线回退壳，原生壳不注册 SW） | `.tools/verify-pwa-v1110.log` |
| 完整 E2E `scripts/e2e.mjs` | **28/28 步 / 283/283 断言通过**；435.2 秒；未预期 console/page/网络异常 0；故意触发并放行异常 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新 | `.tools/e2e-v1110.log`；`%TEMP%\opencode\qa-v110\regression\results.json` |
| 签名 APK 构建与审计 | `release/Read-ING-Android-v1.11.0.apk` **42,112,005 字节 / 40.16 MB**；SHA-256 `941f48ef819bcdc8cf903b6cc73aa69e8d1a40a767d6cf4c6025343e76b80d61`；较 v1.10.0 **+336,818 字节**；`versionCode 15` / `versionName 1.11.0`；v1/v2 签名有效，证书 `6f13d7f1…8266a`（与 v1.0.2–v1.10.0 相同）；zipalign 通过；ZIP 1,026 文件 / 解压 53,450,489 字节；`assets/public` 与定版 `dist/` **559/559** 逐文件一致（+2 个 0B cordova 文件）；`dict/` **31 文件 / 1,115,237 字节**、precache 28 文件 0 缺失、LICENSE/NOTICE 入包；`pdfjs/` 189 文件；入口 JS `index-DYlt8Bcl.js` 3,787,893 B、CSS `index-BaUURJM0.css` 652,543 B、`index.html` SHA-256 `256065ba53ad009801161ae4d6d1170ff6f7206a0db15774eb128f83ff0f170b`；`OVERALL: PASS` | `release/verify-apk-v1.11.0.txt`、`release/build-info-v1.11.0.json`、`release/build-android-v1.11.0.log`、`.tools/apk-audit-v1110.txt` |

## 4. APK 审计与设备未验声明

- **构建**：清理 `android/app/src/main/assets/public` 与 `android/app/build` 后执行 `node scripts/build-android.mjs --release --skip-build`（`cap sync android` + Gradle `assembleRelease --no-daemon`，`BUILD SUCCESSFUL in 40s`，229 tasks: 74 executed / 155 up-to-date），构建完成 `2027-01-01T13:19:26.356Z`；`release/build-info-v1.11.0.json` 与 `release/build-info.json` 同内容；日志 `release/build-android-v1.11.0.log`。
- **产物**：`release/Read-ING-Android-v1.11.0.apk` = **42,112,005 字节（40.16 MB）**，SHA-256 `941f48ef819bcdc8cf903b6cc73aa69e8d1a40a767d6cf4c6025343e76b80d61`，sidecar `Read-ING-Android-v1.11.0.apk.sha256` 一致；`build-info` 的 version/size/sha256/distIndexSha256 均一致；较 v1.10.0（41,775,187 字节）增加 **336,818 字节**，主要来自 31 个词典资产（1,115,237 字节未压缩，其中 JSON 28 文件 1,091,584 字节）与入口 JS 小幅增加（+7,455 字节）；压缩后词典净增约 0.32 MB。
- **版本/签名/Manifest**：`aapt2 dump badging`：`com.readest.reader`、`versionCode 15`、`versionName 1.11.0`、`minSdk 23`、`targetSdk 35`、label `Read I.N.G`、launchable `com.readest.reader.MainActivity`；`apksigner verify --verbose --print-certs`：`Verifies`、v1/v2 有效（v3/v3.1/v4 未启用，与历史一致）、证书 SHA-256 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`；`zipalign -c -P 16 4` exit 0；`TTS_SERVICE` `<queries>` 仍在（`aapt2 dump xmltree` 日志 `.tools/apk-manifest-tree-v1110.txt`）。
- **包内资源**：ZIP 1,026 文件（1,026 条目，0 目录），解压 53,450,489 字节（50.97 MB），无 `node_modules/src/.map/keystore/.git/.env/local.properties` 等意外文件；`dist/` 559 文件（v1.10.0 为 528，新增 31 个 `dict/` 文件），APK `assets/public` 561 文件，**559/559 逐文件哈希一致**，额外仅 2 个 0 字节 `cordova.js`/`cordova_plugins.js`；`pdfjs/` 189 文件（3.22 MB）；`woff2` 324 分片。
- **词典包内审计**：`assets/public/dict/` 31 文件共 1,115,237 字节（`freedict-en-zh/manifest.json` + 27 分片 + `NOTICE.md` + `LICENSE-CC-BY-SA-4.0.txt` + `precache.json`）；precache 列出 28 个 JSON，APK 缺失 0；manifest 18,102 词 / version `2026.12.07` / license `CC BY-SA 4.0`；`z.json` 可解析出 `zephyr` 中文译文；入口 JS 含 `freedict-en-zh`、`vocab-fill-missing`、`FreeDict+WikDict`、`CC BY-SA 4.0` 与注入版本 `1.11.0`，不含 `v1.1.1`；入口 JS 字符数 3,282,019（3,787,893 B），未把词典正文内联进 JS；`OVERALL: PASS`。
- **历史产物保留**：v1.10.0 `a81110ff…e5fb6a` / 41,775,187 B、v1.9.0 `acdd2869…ad594` / 41,768,792 B、v1.8.0 `d2d7c4b1…5fb1c` / 41,756,615 B 哈希与大小复核未变；v1.1.1 三个本地未跟踪文件保持未跟踪/未暂存/未提交。
- **设备未验**：未在 Android 真机/模拟器安装；断网/飞行模式 WebView 读取包内 `dict/`、软键盘/触摸/覆盖升级/原生 ActionMode/PDF/TTS/音量键/返回键/分享均未真机验证（PWA 断网已在 Edge 实测）。

## 5. 未验证 / 限制（如实转述）

- **Android 真机/模拟器未实测**：所有 Android 行为仅完成签名 APK 静态审计（v1/v2 签名、zipalign、Manifest/badging、包内 Web 资源与定版 `dist/` 逐文件哈希、dict 31 文件与 precache 28 项完整、入口 JS 标记）；断网/飞行模式下 WebView 读取包内 `dict/`、系统输入法/软键盘、触摸、覆盖升级旧库 v5 与既有 ActionMode/PDF/TTS/音量键/返回键/分享均待真机复核。
- **词典数据限制**：非完整词典；部分词条为繁体/异体或偏门义项，部分常见词/屈折形式缺失；未做屈折词形回退；非英语不能使用内置英汉词典（仅原有原创基础词表与用户词典包）。
- **加载耗时**：3.2–3.9 ms 为最终构建本地 preview 的浏览器 Resource Timing；自动化点击到释义显示约 0.255–0.285 s 含 React 与轮询；未测慢网/低端真机。
- **离线边界**：PWA 断网已验证（SW 预缓存 28 个 JSON）；Android 包内资源静态确认，但未真机运行；首次安装前断网不可用。
- **AI**：AI 单次逐词释义保持原样（显式确认、单次、可取消/重试、不自动覆盖）；批量补空完全本地、不调用 AI；自动化仅本地 mock，未调用真实计费模型。
- **既有格式边界保持不变**：KF8/AZW3 与 HUFF/CDIC 未支持，DRM/加密电子书不支持；Yomitan/RDICT/MDX ZIP 词典包未支持。
- **发布状态**：仅本地提交/tag，未推送远端；v1.1.1 三个本地未跟踪历史文件保持未跟踪/未暂存/未提交；历史 APK 未覆盖。
