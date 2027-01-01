# Read I.N.G v1.10.0 发布说明（待组长复核发布）

> 版本：`1.10.0`（`versionCode 14`） · 基线：已发布 `v1.9.0` · DB 仍为 `readest-db` v5（10 stores 不变），完整备份 schema 仍为 1，旧库与旧备份直接兼容。  
> 本版只交付 **D 切片：无 DRM MOBI 6 导入**；**KF8/AZW3 与 HUFF/CDIC 明确不支持**，不声称未验证格式；不提供任何 DRM 绕过。不新增运行时依赖、不联网、不调用真实计费 AI。提交/tag/推送/GitHub Release 由组长复核后执行，本版不推送远端。

## 新增

### 1. 无 DRM MOBI 6 导入（`.mobi` / `.prc`）

- **原创解析器**：`src/lib/parsers/mobi.ts` 自写受限 PalmDB/MOBI 6 解析器，无新增运行时依赖、未复制 Readest（AGPL-3.0）或任何第三方解析器源码。
- **实际支持范围**：
  - 容器：PalmDB `BOOKMOBI`、MOBI 6（file version 6）、MOBI 头长度 ≥228。
  - 压缩：PalmDOC 压缩类型 1（未压缩）与 2（LZ77 长度/距离回指，含尾部附加数据标志与多字节尾部处理）。
  - 编码：UTF-8（65001）、Windows-1252（1252，显式映射不依赖运行环境标签差异）、GBK（936）、Big5（950）。
  - 元数据：MOBI 全名与 EXTH 503/100/103/105/524/106/101 等；语言映射（`zh`/`en`，其余按正文自动检测）；EXTH 201/202 封面偏移。
  - 目录与章节：优先 NCX（INDX/TAGX/CNCX；标签 1 偏移、2 长度、3 CNCX 字节偏移、4 层级），缺失或格式异常时按标题（h1–h6 最浅层级）切章，单标题/无标题回退单章；前言保留为独立章。
  - 图片：封面与正文 `<img recindex>` 记录按魔数识别 **PNG / JPEG / GIF / WebP**，以 `data:` URL 内联并保留 `alt`；单图 ≤4 MiB、封面+正文共享 ≤64 张 / ≤12 MiB；非白名单（含 SVG/脚本伪装）、越界或缺失记录被安全忽略。远程图片、字体、音频/视频与内嵌脚本不加载/不执行。
  - HTML：复用现有 `extractBlocksFromElement` → DOMPurify 白名单净化；导入前移除 `script/style/iframe/object/embed/svg/form/...`、清除 `on*` 事件属性、仅保留 `http(s)` 文本链接（新窗口 + `noopener noreferrer`），`filepos`/`javascript:` 链接不保留。阅读、目录、书内搜索、书库全文搜索、统计、进度恢复、标注、删除级联均走既有通用流程。
- **明确不支持（均有可读中文错误或安全降级）**：
  - **DRM/加密**：PalmDOC encryption 非 0 或 MOBI DRM 字段（offset/count/size/flags）异常 → 拒绝“该文件受 DRM/加密保护，暂不支持导入”，不写库。
  - **KF8 / AZW3**：version ≥ 8、`.azw3`/`.azw`/`.kf8` 扩展名、`application/vnd.amazon.ebook` → 明确拒绝“暂不支持 KF8/AZW3 格式（当前仅支持无 DRM 的 MOBI 6）”。本版**不解析、不导入、不声称支持 AZW3/KF8**（含 MOBI/KF8 双段 combo 文件中的 KF8 部分）。
  - **HUFF/CDIC 压缩（17480）**：明确拒绝“不支持 HUFF/CDIC 压缩（17480）的 MOBI 文件”。
  - 字体、音频/视频、远程资源、固定版式、DRM 绕过：不支持。
- **安全边界与预算**：
  - 文件 ≤ **50 MiB**；PalmDB 记录数 ≤ **8,192**；记录偏移必须 ≥ 记录表末尾、单调递增、全部落在文件内，单记录长度 ≤ **4 MiB**。
  - 文本记录数 ≤ **4,096**，单文本记录 ≤ **1 MiB**；解压输出总量 ≤ **24 MiB**，单记录解压输出 ≤ **1 MiB**，正文总长与头信息不一致（截断）拒绝。
  - LZ77 距离为 0/超出已解压缓冲、复制长度越过记录边界、输出超预算均拒绝；恶意膨胀炸弹在写入前失败。
  - 章节 ≤ **2,000**、段落 ≤ **50,000**、正文纯文本字符 ≤ **4,000,000**；NCX 条目与标题数量设硬上限。
  - 任何解析失败都在 `bookFiles`/`books` 写入前抛出，书库不变。
- **原始字节持久化与备份往返**：
  - 导入时原始 `.mobi` 字节按既有路径写入 IndexedDB `bookFiles`（`sha256` / `size` / `fileName` / `mediaType`；空 MIME 时记为 `application/x-mobipocket-ebook`）。
  - 完整 ZIP 备份白名单/扩展名 `SOURCE_EXT.mobi = 'mobi'`，路径 `files/books/<id>.mobi`，原始文件头校验 `BOOKMOBI`（第 60–68 字节）；解析备份旧版本缺省兼容，DB 仍 v5 / 备份 schema 1。
  - 导入 → 导出备份 → 删除（级联清理 `bookFiles`）→ 合并导入还原 → 离线重开 → 再次导出，原始字节逐字节一致（见 QA 证据）。
- **UI/兼容**：书库选择器接受 `.mobi`/`.prc`；书卡格式角标 `MOBI`；设置“关于”更新为“MOBI 6（PalmDOC，无 DRM；KF8/AZW3 暂不支持）”；`BookFormat` 由 10 种增至 11 种（新增 `mobi`），旧数据无迁移。

### 2. 许可与夹具（可核验）

- **foliate-js 1.0.1（MIT）审计结论（仅审计，未安装/未复制/未执行）**：
  - npm 包 `foliate-js@1.0.1`，许可 MIT（包内 `LICENSE` 原文 Copyright (c) 2022 John Factotum）；tarball `sha256 e8f55b3d6d9467e875274d6147be5db42034e91ba0e5bd6a446a6704ea6b43b9`，`dist.integrity sha512-Cj4h2ub5aVA+yUgbhvVhCyxwi0GPF4pyNBa6Lw9+6WKY1ReBxipItn2kEBO6u7Vu/xYXjK711R74+t+yW/0u5w==`。
  - 具体源码 `mobi.js`（46,799 B，sha256 `ad291b8d798014724c27fae554470d654796b994f3245ec0a4d4059c78d1ec84`）自包含（无 `import`）；包级运行时依赖仅 `construct-style-sheets-polyfill ^3.1.0`（`mobi.js` 未引用，本项目未安装/未打包）；其余 `@zip.js/zip.js`/`fflate`/`rollup` 等为构建/开发依赖。
  - 未采用原因：其解析路径未对全部记录/回指/解压输出施加本项目要求的严格预算，且直接处理 KF8/字体/媒体；因此仅参考公开格式知识，自写受限解析器。详见 `THIRD_PARTY_NOTICES.md`。
- **原创 CC0-1.0 夹具**（`tests/fixtures/`，由 `scripts/generate-mobi-fixtures.mjs` 确定性生成，`mobi-fixtures.json` 记录大小与 SHA-256）：
  - `sample-original-zh.mobi`（3,160 B，sha256 `29cf0482d844ecac98ade7db48acff1cf354397fe2b0191cf5d2bada71286b7a`）：PalmDOC/UTF-8、EXTH 中文元数据、NCX 两章、封面 PNG、正文 PNG、非白名单 SVG 记录、脚本/事件属性/`javascript:`/远程图片 XSS 载荷。
  - `sample-original-cp1252.mobi`（871 B，sha256 `5998e8d0de2946ef0a922e7a3bf49b5c7518d4debe125afb3506629eded070fd`）：PalmDOC/Windows-1252、重音元数据与正文、无 NCX 标题切章。
  - `sample-original-raw.mobi`（800 B，sha256 `6387ae72f2b249708552e84e822b327dadf161375e635661526259f6f634d04e`）：压缩类型 1。
  - `sample-kf8-reject.azw3`（784 B，sha256 `c8d4551e88911a37719adb475dd92ae3cb2a044446d440eed0adc49d3dc217ec`）：version 8 拒绝夹具。
- **真实样本交叉验证（仅本地临时目录，未入库/未入 APK）**：Project Gutenberg #1342 *Pride and Prejudice* 的 `.mobi`（MOBI 6/PalmDOC/UTF-8/NCX，1,827,576 B）解析为标题/作者/Jane Austen、64 章、130,940 词、封面可用；同书 `-kf8.mobi`（KF8/version 8，1,940,532 B）被明确拒绝为 KF8/AZW3。

### 3. 版本与兼容性

- `package.json / package-lock.json` → `1.10.0`；`public/sw.js` `SW_VERSION='v1.10.0'`（缓存 `read-ing-shell-v1.10.0`）；Android `versionCode 14` / `versionName 1.10.0`；`tests/core-version.test.ts` 与 `scripts/e2e.mjs` 同步。
- **DB 仍为 v5**（10 stores 未变，无迁移）；备份 schema 1；`BookFormat` 11 种（新增 `mobi`）。
- `scripts/qa-v180.mjs` 仅更新一处因 v1.10.0 设置关于页文案变更而失效的旧断言（`MOBI/AZW3 后续支持` → `MOBI 6（PalmDOC，无 DRM；KF8/AZW3 暂不支持）`），其余断言未放宽；`tests/core-parsers.test.ts` 不支持格式错误提示同步加入 MOBI。

## 未包含 / 明确边界

- **KF8/AZW3 与 HUFF/CDIC 不支持**：本版不解析、不导入、不声称支持；尝试导入会得到可读中文错误且不改书库；后续需独立切片（固定许可兼容组件或扩展自写解析器并加同等安全边界/夹具/QA）。
- **Android 真机/模拟器未验证**：390×844 仅为 Edge 移动视口验证；真实 Android WebView 文件选择、IME/软键盘、触摸手感、旧库 v5 覆盖升级与既有原生 ActionMode/选区/PDF/TTS/音量键/返回键/分享面板均待真机复核；APK 仅完成签名/v2、zipalign、Manifest/badging 与包内 Web 资源一致性静态审计。
- 无 DRM 绕过；不联网核验书籍来源；MOBI 文件不参与 AI 问书以外的特殊处理（与既有格式一致：文本块参与搜索/统计/翻译/问书）。

## 验证与发布物（本地实测，待组长复核后提交/发布）

- **类型检查**：`tsc --noEmit` 通过。
- **单元测试**：Vitest **31 文件 / 442 项通过**（新增 `tests/core-mobi.test.ts` 12 项：原创 UTF-8/Windows-1252/未压缩夹具、NCX 目录、封面/正文 PNG、HTML 净化与不执行脚本、原始字节 IndexedDB+备份往返逐字节一致与删除级联、DRM 字段/encryption、KF8/AZW3、HUFF/CDIC、空/超限/坏标识/截断记录表/越界/重复偏移/坏头长/坏版本/坏编码、截断正文/长度不一致/正文超限、LZ77 回指越界/字面量越界/解压预算炸弹；既有 430 项全部回归）。
- **定向 Edge QA**：`scripts/qa-v1100.mjs` **7/7 步 / 29/29 断言通过**（`v1.10.0` / DB v5 10 stores / 关于文案 / `.mobi` 选择器；UTF-8 与 Windows-1252 导入、NCX 目录、封面、内嵌 PNG 加载、HTML 净化无脚本/事件/js 链接、目录切章、书内搜索跳转、进度写入与刷新恢复、书库全文搜索覆盖 MOBI 并高亮/跳转、7 个 DRM/KF8/损坏/HUFF/LZ77 夹具全部拒绝且书库与 `bookFiles` 不变、ZIP 备份含 `.mobi` 原始字节、删除级联清空、合并还原后离线重开并再次导出逐字节一致、390px 书库/阅读器/目录；页面错误 0、未预期 console error 0、外部请求 0；截图 `docs/screenshots/v1100-*.png`）。
- **全量回归**：`qa-v180` 6/6 步 / 21/21 断言；runtime 0 异常；`qa-v170` 8/8 步 / 39/39 断言；runtime 0 异常；`qa-v160` 7/7 步 / 30/30 断言；runtime 0 异常；`qa-v140` 14/14 步 / 97/97 断言；runtime 0 异常；`qa-v130` 78/78 断言通过；`qa-v120` 71/71 断言通过；`qa-v120-offline` 5/5 通过（SW 预缓存 198 项含 pdfjs 187 项与 PDF 分片；断网导入并渲染 PDF 第 1/2 页）；`verify-pwa` 39/39 通过（缓存 read-ing-shell-v1.10.0，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW）；完整 E2E  28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）
- **完整 E2E**： 28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）
- **PWA**：39/39 通过（缓存 read-ing-shell-v1.10.0，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW）
- **签名 APK**：`release/Read-ING-Android-v1.10.0.apk`，**41,775,187 字节（39.84 MB）**，SHA-256 `a81110ff2281aa3e0c35720a08137e685a4f2ba0f96eecdb84a09dd108e5fb6a`（`.apk.sha256` 一致）；`versionCode 14` / `versionName 1.10.0`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.9.0 相同）；`zipalign -c -P 16 4` 通过；ZIP 995 文件（995 条目）/ 解压 52,319,465 字节；`assets/public` 与定版 `dist/` 528/528 逐文件一致（530 文件；额外 2 cordova.js(0B), cordova_plugins.js(0B)）；`pdfjs/` 189 文件；`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；OVERALL PASS；入口 JS `assets/index-DR2BoeW0.js`（3,780,438 B），CSS `index-DPtVDibH.css`（652,179 B），`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；入口 JS 含 MOBI 解析/拒绝/关于文案标记与注入 `1.10.0`，不含 `v1.1.1`。
- **记录文件**：`docs/qa-v1100-report.md`、`docs/release-notes-v1.10.0.md`、`release/verify-apk-v1.10.0.txt`、`release/build-info-v1.10.0.json`、`release/build-android-v1.10.0.log`、`.tools/apk-audit-v1100.txt`、`docs/screenshots/v1100-*.png`、`tests/fixtures/mobi-fixtures.json`、`scripts/generate-mobi-fixtures.mjs`、`scripts/qa-v1100.mjs`。
- **历史产物保留**：v1.0.0–v1.9.0 APK 哈希经复核未变；本机未跟踪 v1.1.1 三文件（`release/Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`release/build-info-v1.1.1.json`）保持未跟踪/未暂存/未提交。
- **发布流程**：本轮只完成实现、测试、本地签名 APK 与发布材料准备，并创建本地提交与 `v1.10.0` tag；**不推送远端**，待组长复核后发布，不覆盖历史 tag/资产。
