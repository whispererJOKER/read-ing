# Read I.N.G v1.10.0 QA 验收报告

> 版本：`1.10.0`（`versionCode 14`，`SW_VERSION='v1.10.0'`）· 基线：已发布 `v1.9.0` · 日期：2027-01-01（本地时区）  
> 范围：无 DRM **MOBI 6** 导入（原创解析器）、原始字节持久化、完整备份往返、DRM/KF8/损坏拒绝、旧库/旧备份兼容、版本/本地签名 APK 静态审计。**KF8/AZW3 与 HUFF/CDIC 明确不支持**，不声称未验证格式。  
> 无 Android 真机/模拟器；APK 仅静态/签名/zipalign/资源一致性校验；自动化未调用真实计费 AI；未推送远端。

## 1. 功能覆盖（实际实现与真实覆盖）

| 需求 | 实际实现 | 真实覆盖证据 | 未覆盖 / 限制 |
| --- | --- | --- | --- |
| 无 DRM MOBI 6 解析 | `src/lib/parsers/mobi.ts` 自写受限解析器：PalmDB `BOOKMOBI`、MOBI 6 头/EXTH、PalmDOC 压缩 1/2、尾部附加数据/多字节尾部 | 单测 `core-mobi` 12 项；`qa-v1100` 真实 Edge 导入 UTF-8 与 Windows-1252 原创夹具；真实 Gutenberg #1342 `.mobi`（1,827,576 B）本地临时验证解析 64 章/130,940 词/封面（未入库） | 仅 MOBI 6（version 6）；旧 MOBI 版本 <6 明确拒绝 |
| 编码 | UTF-8（65001）、显式 Windows-1252 映射（1252）、GBK（936）、Big5（950）；EXTH 语言 524 + locale 映射 + 正文自动检测 | 单测 UTF-8 中文与 cp1252 重音元数据/正文（`Café`/`Renée`/`—`/`’`）；`qa-v1100` 两本入库与渲染正确 | 不支持的编码给可读错误；未用真实 GBK/Big5 MOBI 样本实测（仅代码路径） |
| 章节与目录 | NCX（INDX/TAGX/CNCX，标签 1 偏移/2 长度/3 CNCX 字节偏移/4 层级；支持多位掩码与越界校验）优先；无 NCX/异常按 h1–h6 最浅层级标题切章，单标题/无标题单章；前言独立 | 单测 NCX 两章标题与标题切章；`qa-v1100` 目录抽屉 2 章、切章；真实 Gutenberg 64 章（`Chapter I.`/`CHAPTER II.` 等） | 目录标签原样来自 NCX（可能含插图题注，如 Gutenberg 部分标签为 “I hope Mr. Bingley will like it. CHAPTER II.”），不做语义清洗；不生成目录页 |
| 元数据 | MOBI 全名 + EXTH 503/100/103/105/524/106/101 等；书名/作者/简介/语言；封面 EXTH 201/202；HTML 去标签 | 单测与 QA 断言标题/作者/简介/语言/封面 `<img>`；cp1252 重音正确 | 不导入 ISBN/出版者等展示字段；简介仅 EXTH 103，缺失时显示“由 MOBI 文件导入，共 N 章。” |
| 图片/封面 | 封面与正文 `img[recindex]`：按魔数识别 PNG/JPEG/GIF/WebP，data URL 内联并保留 alt；单图 ≤4 MiB、共享 ≤64 张 / ≤12 MiB；SVG/未知/越界/缺失忽略 | 单测封面+正文 PNG data URL、SVG 记录被忽略；`qa-v1100` img 元素 `naturalWidth=12` 加载成功、移动端可见；Gutenberg 封面存在 | 不支持 SVG/远程图片/字体/音视频；超预算图片静默忽略而非失败；图片仅在块中内联，不导出为独立文件 |
| HTML 净化与不执行脚本 | `prepareMobiBody` 移除 script/style/iframe/object/embed/svg/form 等，清理 `on*` 属性，仅保留 `http(s)` 链接，`filepos`/`javascript:` 不保留；块抽取复用统一 DOMPurify 白名单净化 | 单测与 `qa-v1100`：无 `<script>`、无 `onerror/onclick/style`、无 `javascript:`、无远程图片/危险 SVG、`window.__mobiPwned` 未定义、无外部请求 | DOMPurify 与浏览器 DOMParser 限制复用既有策略；不执行任何书内脚本/事件 |
| DRM 拒绝 | PalmDOC encryption 非 0；MOBI DRM offset/count/size/flags 异常（期望 offset=0xFFFFFFFF、count=0 或 0xFFFFFFFF、size=0、flags=0）→ 写库前拒绝 | 单测 4 种字段变体；`qa-v1100` encryption 与 DRM offset 两夹具显示“该文件受 DRM/加密保护，暂不支持导入”，书籍/`bookFiles` 不变 | 无任何 DRM 解析/绕过；不解密 |
| KF8/AZW3 明确不支持 | version ≥ 8、`.azw3`/`.azw`/`.kf8`、Amazon MIME 均拒绝并说明仅支持无 DRM MOBI 6 | 单测 version=8、`.azw3`、Amazon MIME、`.azw3` 携带真实 MOBI 字节；`qa-v1100` `sample-kf8-reject.azw3` 拒绝；真实 Gutenberg `-kf8.mobi` 被拒绝；`detectBookFormat('x.azw3')===null` | **KF8/AZW3 未支持**；MOBI/KF8 双段 combo 不解析 KF8 部分 |
| HUFF/CDIC 明确不支持 | 压缩类型 17480 在读取头时拒绝并给出可读原因 | 单测与 `qa-v1100` `huff-unsupported.mobi` 显示“不支持 HUFF/CDIC 压缩（17480）的 MOBI 文件” | **HUFF/CDIC 未支持**（未实现解码器，仅明确拒绝） |
| 损坏/越界/预算拒绝 | ≤50 MiB；记录数 ≤8,192；偏移必须在记录表后、递增、落在文件内；单记录 ≤4 MiB；文本记录 ≤4,096、单记录 ≤1 MiB；解压总量 ≤24 MiB、单记录输出 ≤1 MiB；正文不完整/不一致拒绝；LZ77 回指/字面量越界拒绝；章节 ≤2,000、段落 ≤50,000、字符 ≤4,000,000；NCX 条目/标题硬上限 | 单测覆盖空/超限/短文件/坏 BOOKMOBI/截断记录表/0 记录/超记录数/偏移越界/重复偏移/坏头长/坏版本/坏编码/截断正文/正文超限/LZ77 回指越界/字面量越界/300KB→1.5MB 解压炸弹；`qa-v1100` 截断/坏头/LZ77 拒绝且书籍与 `bookFiles` sha256 完全不变 | 仅单记录膨胀炸弹直接单测；多记录累计 24 MiB 预算由同一上限逻辑约束（未单独构造 24MB 夹具） |
| 原始字节持久化与备份往返 | 原始 `.mobi` 字节入 `bookFiles`（sha256/size/fileName/mediaType；空 MIME 记为 `application/x-mobipocket-ebook`）；备份 `files/books/<id>.mobi`、`SOURCE_EXT.mobi='mobi'`、文件头校验 `BOOKMOBI`；删除级联清理；旧库 v5/旧备份兼容 | `qa-v1100`：DB sha256/长度/字节一致；备份 manifest 与源文件哈希/字节一致；删除 2 本 MOBI 后 `bookFiles` 0；合并还原后 sha256/字节一致、离线重开（封面与正文插图）并再次导出逐字节一致；单测 IndexedDB 往返+删除级联 | 完整备份仍为明文 ZIP；旧备份不含 MOBI 时直接兼容 |
| 书库全文搜索与阅读定位 | MOBI 作为普通文本块书籍进入既有阅读器/搜索/统计/进度流程；书内搜索与书库全文搜索字面匹配并高亮；进度写 IndexedDB，刷新恢复章节 | `qa-v1100`：书内搜索“防波堤”命中并切到第二章；进度 `chapterIndex=1`；刷新后恢复第二章；书库全文搜索命中“墨色灯塔”并高亮、点击跳转第二章；移动端目录切章 | 沿用既有字面子串搜索限制（无正则/语义）；不涉及 PDF 文本层 |
| 书库/UI/旧数据兼容 | `BookFormat` 新增 `mobi`（共 11 种）；书卡角标 MOBI；选择器接受 `.mobi/.prc` 与 MOBI MIME，不含 `.azw3`；关于页说明边界；DB 仍 v5 10 stores、备份 schema 1 | 单测 `detectBookFormat`；`qa-v1100` 版本 v1.10.0、DB v5 10 stores、选择器 accept、关于文案、书卡角标；既有 `core-backup`/`core-db`/`core-app` 回归 | 旧书库无需迁移；未真机验证覆盖升级 |
| 许可/夹具 | 原创 CC0-1.0 夹具与生成脚本；`foliate-js@1.0.1` MIT 审计（tarball sha256、`mobi.js` 自包含、运行时依赖 `construct-style-sheets-polyfill` 未使用/未安装），未捆绑/未复制 | `THIRD_PARTY_NOTICES.md`、`tests/fixtures/mobi-fixtures.json`、生成脚本可复现；`package.json` 无新增依赖 | 许可合规与来源已核验；未对用户自行提供书籍做联网版权核验 |

## 2. 自动化结果（2027-01-01 本地实测）

| 项目 | 结果 | 证据/日志 |
| --- | --- | --- |
| `tsc --noEmit` | 通过 | `npm.cmd run typecheck` / build 内执行 |
| Vitest 全量 | **31 文件 / 442 项通过**（既有 430 + 新增 `core-mobi` 12） | `.tools/test-all-v1100.log` |
| 定向浏览器 QA `scripts/qa-v1100.mjs` | **7/7 步 / 29/29 断言通过**；页面错误 0、未预期 console error 0、外部请求 0、坏响应 0、失败请求 0 | `.tools/qa-v1100.log`；摘要 `%TEMP%\opencode\qa-v1100\qa-v1100-summary.json`；功能/移动截图 `docs/screenshots/v1100-*.png` |
| 回归 `qa-v180` | 6/6 步 / 21/21 断言；runtime 0 异常 | `.tools/qa-v180-v1100.log` |
| 回归 `qa-v170` | 8/8 步 / 39/39 断言；runtime 0 异常 | `.tools/qa-v170-v1100.log` |
| 回归 `qa-v160` | 7/7 步 / 30/30 断言；runtime 0 异常 | `.tools/qa-v160-v1100.log` |
| 回归 `qa-v140` | 14/14 步 / 97/97 断言；runtime 0 异常 | `.tools/qa-v140-v1100.log` |
| 回归 `qa-v130` | 78/78 断言通过 | `.tools/qa-v130-v1100.log` |
| 回归 `qa-v120` | 71/71 断言通过 | `.tools/qa-v120-v1100.log` |
| 断网 PWA `qa-v120-offline` | 5/5 通过（SW 预缓存 198 项含 pdfjs 187 项与 PDF 分片；断网导入并渲染 PDF 第 1/2 页） | `.tools/qa-v120-offline-v1100.log` |
| PWA 校验 `verify-pwa.mjs` | 39/39 通过（缓存 read-ing-shell-v1.10.0，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW） | `.tools/verify-pwa-v1100.log` |
| 完整 E2E `scripts/e2e.mjs` |  28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新） | `.tools/e2e-v1100.log` |
| 签名 APK 构建与审计 | `release/Read-ING-Android-v1.10.0.apk` 41,775,187 字节 / 39.84 MB；SHA-256 `a81110ff2281aa3e0c35720a08137e685a4f2ba0f96eecdb84a09dd108e5fb6a`；`versionCode 14` / `versionName 1.10.0`；v1/v2 签名有效，证书 `6f13d7f1…8266a`（同 v1.0.2–v1.9.0）；zipalign 通过；ZIP 995 文件 / 解压 52,319,465 字节；`assets/public` 与定版 `dist/` 528/528 逐文件一致；`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；入口 JS `assets/index-DR2BoeW0.js`（3,780,438 B），CSS `index-DPtVDibH.css`（652,179 B）；入口 JS 含 `application/x-mobipocket-ebook`/`KF8/AZW3`/`HUFF/CDIC`/`PalmDOC`/`LZ77`/`MOBI 6` 与注入 `1.10.0`，不含 `v1.1.1` | `release/verify-apk-v1.10.0.txt`、`release/build-info-v1.10.0.json`、`release/build-android-v1.10.0.log`、`.tools/apk-audit-v1100.txt` |

说明：具体构建过程为 `node scripts/build-android.mjs --release --skip-build`（`cap sync android` + Gradle `assembleRelease --no-daemon`，最终定版 `dist/` 未再修改；构建时间 `2027-01-01T07:27:43.295Z`，`release/build-android-v1.10.0.log`）。首次产物审计发现 `android/app/src/main/assets/public/assets/noto-serif-sc-extra-wght-normal-CgZvrNjz.woff2` 仍为旧构建遗留副本（与定版 `dist/` 仅 527/528 一致，其余文件一致）；删除 `android/app/src/main/assets/public` 清理本地构建缓存并重新 `cap sync` 后，移除 `android/app/build` 重建最终 APK（`--release --skip-build --skip-sync`，Gradle `BUILD SUCCESSFUL in 40s`，229 tasks: 43 executed / 186 up-to-date），最终审计 `assets/public` 与定版 `dist/` **528/528** 逐文件一致、`OVERALL: PASS`。该问题属于本地旧构建产物缓存，不是源码或定版 `dist/` 缺陷；已清理后重新生成并审计最终 APK。首次批量回归脚本运行中出现 2 次 Edge 页面/目标崩溃（`qa-v160` 备份导出等待下载、`qa-v140` 中途渲染进程崩溃），清理残留无头 Edge 进程后逐项重跑均全绿（`qa-v160` 7/7 步 30/30、`qa-v140` 14/14 步 97/97），记录为环境瞬时问题，未修改或放宽任何断言（除 `qa-v180` 关于页文案随版本更新一处）。

## 3. 定向 QA `qa-v1100.mjs` 断言摘要

1. **版本/旧库兼容**：侧栏 `Read I.N.G v1.10.0 · 读懂每一页`；DB v5，10 stores 与 v1.9.0 一致；`.mobi/.prc` 与 MOBI MIME 进入选择器且不含 `.azw3`；关于页写明 MOBI 6（PalmDOC，无 DRM）与 KF8/AZW3 暂不支持。
2. **导入**：UTF-8 原创夹具（标题“墨色灯塔：MOBI 原创样本”/作者林澈/2 章 NCX 目录/封面 data URL/269 词）与 Windows-1252 夹具（`Café by the Harbour` / `Renée Aubert` / 2 章标题切章）入库；`bookFiles` 原始字节 sha256/长度/文件名/mediaType 与夹具一致；书卡角标 MOBI、作者与封面显示。
3. **阅读器**：第一章“第一章 潮声”正文（中英/引用/列表）正确；内嵌 PNG 为 data URL、`naturalWidth=12`、保留 alt，无远程图片/危险 SVG；无 script、无事件/内联样式属性、无 `javascript:`、脚本未执行；目录两章并可切到“第二章 灯芯”；第二章正文正确、非白名单位图记录被忽略、仍无脚本。
4. **搜索与定位**：书内搜索“防波堤”命中 1 条并跳到第二章；进度写入 IndexedDB（`chapterIndex=1`）；刷新后恢复到第二章；书库全文搜索命中 MOBI 正文与书名分组、`<mark class="lib-search-mark">` 高亮、点击跳转到第二章。
5. **拒绝路径**：`drm-encryption.mobi`、`drm-field.mobi`、`sample-kf8-reject.azw3`、`truncated.mobi`、`huff-unsupported.mobi`、`lz77-oob.mobi`、`bad-header.mobi` 共 7 个夹具全部显示可读中文错误；拒绝前后书籍数、`bookFiles` 及 sha256 完全不变。
6. **备份往返**：备份 appVersion=1.10.0、schema=1、5 本书/2 个原始文件；2 本 MOBI 的 `files/books/<id>.mobi` 路径/hash/字节与夹具一致；删除后只剩 3 本示例书且 `bookFiles` 为空；合并导入还原 2 本 MOBI 及原始字节；重新打开阅读（切到第一章验证正文与插图加载）；再次导出 `.mobi` 字节逐字节一致。
7. **移动 390×844**：书库无横向溢出且 MOBI 角标可见；MOBI 阅读器无横向溢出、正文与插图可见、无脚本执行；目录可打开（2 章）并切换第二章。

## 4. 未验证 / 已知限制（必须如实转述）

- **KF8/AZW3 不支持**：本版仅支持无 DRM MOBI 6；`.azw3/.azw/.kf8` 与 version ≥8 明确拒绝；未实现 KF8 的 skeleton/fragment/FDST/CSS 等解析，不声称支持。
- **HUFF/CDIC（17480）不支持**：仅明确拒绝；未实现 Huffman/CDIC 解码。
- **MOBI 6 限制**：仅压缩类型 1/2；仅列出的四种文本编码（UTF-8/Windows-1252/GBK/Big5）；不支持字体、音视频、远程资源、SVG；图片仅白名单位图且受共享张数/字节预算限制（超出安全忽略）；HTML 仅提取基础块结构（段落/标题/引用/列表/代码/分隔/图片/表格行文本化），不保留出版商样式/排版；目录标签不做语义清洗。
- **Android 未真机验证**：390px 移动布局仅在 Edge 桌面视口验证；真实 Android WebView 文件选择（系统 MIME 可能为空，已用文件扩展名兜底并记录 mediaType）、系统输入法/软键盘、触摸手感、覆盖升级旧库 v5 保留均未真机验证；APK 仅完成签名/v2、zipalign、Manifest/badging 与包内 Web 资源逐文件哈希静态审计。
- **其他既有边界保持**：完整备份为明文 ZIP；搜索为字面子串；无文本层 PDF 不参与全文搜索；AI 自动化仅本地 mock；不提供 DRM 绕过。
- **真实样本**：Gutenberg #1342 `.mobi` 仅在本地临时目录做解析交叉验证，未纳入仓库/APK；`-kf8.mobi` 仅用于验证明确拒绝。

## 5. 产物与发布状态

- 版本材料：`package.json`/`package-lock.json` `1.10.0`、`public/sw.js` `v1.10.0`、`android/app/build.gradle` `versionCode 14`、`scripts/e2e.mjs` `v1.10.0`、`tests/core-version.test.ts` 同步。
- 新增文档/脚本：`docs/release-notes-v1.10.0.md`、`docs/qa-v1100-report.md`、`src/lib/parsers/mobi.ts`、`tests/core-mobi.test.ts`、`scripts/generate-mobi-fixtures.mjs`、`scripts/qa-v1100.mjs`、`tests/fixtures/sample-original-*.mobi`、`sample-kf8-reject.azw3`、`mobi-fixtures.json`；更新 `README.md`、`docs/android.md`、`docs/next-phase-handoff.md`、`docs/readest-parity-plan.md`、`THIRD_PARTY_NOTICES.md`、`scripts/qa-v180.mjs`（一处关于页文案断言）。
- 本地发布物（待组长复核后发布）：`release/Read-ING-Android-v1.10.0.apk`、`release/Read-ING-Android-v1.10.0.apk.sha256`、`release/build-info-v1.10.0.json`、`release/build-info.json`、`release/build-android-v1.10.0.log`、`release/verify-apk-v1.10.0.txt`。
- 历史 APK（v1.0.0–v1.9.0）哈希逐一复核未变；本机未跟踪 v1.1.1 三文件（`Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`build-info-v1.1.1.json`）保持未跟踪/未暂存/未提交。
- 本轮仅本地提交与 `v1.10.0` tag，**不推送远端**；等组长复核后发布。
