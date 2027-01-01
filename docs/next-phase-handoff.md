# 下一阶段 Handoff（v1.10.0 已实现并通过本地 QA 后）

> 供新一轮会话最短上下文使用。基线 **1.10.0 / versionCode 14**（2027-01-01）：在已发布 v1.9.0 之上交付 **D 切片：无 DRM MOBI 6 导入**（原创 PalmDB/MOBI 6/EXTH/NCX/PalmDOC 解析、原始字节 `bookFiles` + 备份逐字节往返、DRM/KF8/损坏/越界/炸弹拒绝、书库全文搜索/进度/删除级联、旧库 v5 兼容）；**KF8/AZW3 与 HUFF/CDIC 明确不支持**。本地提交与 `v1.10.0` tag 已创建，**未推送远端**；发布由组长复核后完成。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` `version`（1.10.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.10.0'`、Android `versionName`；Android `versionCode 14`；`scripts/e2e.mjs` 断言 `v1.10.0`；`tests/core-version.test.ts` 同步。
- 不可违反：不复制 Readest（AGPL-3.0）源码/界面文本/素材/迁移脚本；不改项目许可证；不新增未核源数据/组件；不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点；自动化 AI 只到本地 mock。
- 不覆盖历史 APK（`release/Read-ING-Android-v1.0.0` … `v1.9.0`）；**保留本机未跟踪的 v1.1.1 三文件**（`release/Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`release/build-info-v1.1.1.json`），不要 `git add -A`。
- 本机工具：Node `D:\AI\app\reading\.tools\node`；git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`；Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`；JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`；Android SDK `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`。凭据保存在本机 credential manager，**不要打印密钥或触发交互提示**。
- 本机无 Android 真机/模拟器：所有 Android WebView/系统 IME/触摸原生行为只能静态校验并如实标注「未真机验证」。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

- Stores：`books`、`progress`、`sessions`、`translations`、`annotations`、`settings`、`pdfFiles`、`bookFiles`、`selectionAnnotations`、`vocabulary`。
- v1.10.0 **未升级 DB 版本、未新增 store**；旧库 v2–v5 直接可用；完整备份 manifest schema 仍为 1。
- `BookFormat` 增为 11 种：`epub/txt/md/sample/html/fb2/cbz/pdf/docx/rtf/mobi`。**没有 `azw3`/KF8 格式**（`.azw3/.azw/.kf8` 明确拒绝）。
- MOBI 原始字节存 `bookFiles`（`BookFileRecord`：`bookId/data/size/sha256/fileName/mediaType/addedAt`；空 MIME 时 `application/x-mobipocket-ebook`）；完整备份路径 `files/books/<id>.mobi`，`SOURCE_EXT.mobi='mobi'`，文件头校验 `BOOKMOBI`；删除书籍级联清理 `bookFiles`。
- 本地词典包仍存 `settings` store 独立 key `dictionaries`（v1.9.0 遗留，无变化）。

## 3. v1.10.0 关键实现位置

- **解析器（原创）** `src/lib/parsers/mobi.ts`：
  - 导出 `parseMobiData`、`isMobiFileName`、`isKf8FileName`、常量 `MOBI_MAX_BYTES=50MiB`、`MOBI_MAX_RECORDS=8192`、`MOBI_MAX_TEXT_RECORDS=4096`、`MOBI_MAX_TEXT_RECORD_BYTES=1MiB`、`MOBI_MAX_RECORD_BYTES=4MiB`、`MOBI_MAX_RECORD_OUTPUT=1MiB`、`MOBI_MAX_TEXT_BYTES=24MiB`、`MOBI_MAX_IMAGE_BYTES=4MiB`、`MOBI_MAX_IMAGE_TOTAL_BYTES=12MiB`、`MOBI_MAX_IMAGES=64`、`MOBI_MAX_CHAPTERS=2000`、`MOBI_MAX_BLOCKS=50000`、`MOBI_MAX_CHARS=4000000`。
  - 支持：PalmDB `BOOKMOBI`、MOBI 6（version 6、头长 ≥228）、PalmDOC 压缩 1/2（含尾部附加数据/多字节尾部）、UTF-8/Windows-1252（显式映射）/GBK/Big5、MOBI 全名 + EXTH（503/100/103/105/524/201/202 等）、NCX（INDX/TAGX/CNCX，CNCX 键为记录内字节偏移，支持多位掩码，条目硬上限 20,000）、标题切章（h1–h6 最浅层级）、封面/正文白名单位图（PNG/JPEG/GIF/WebP 魔数识别→data URL）。
  - 拒绝：PalmDOC encryption ≠0；MOBI DRM 字段异常；version ≥8 / KF8；压缩 17480（HUFF/CDIC）；记录表/偏移/长度边界、正文截断与长度不一致、LZ77 回指/字面量越界、解压输出/总量超预算、章节/标题/段落/字符上限、未知编码/版本/压缩。
  - HTML：`prepareMobiBody` 先移除危险标签与 `on*` 属性、只保留 `http(s)` 链接、内联 `img[recindex]`；再复用 `extractBlocksFromElement` → `sanitizeHtml`（DOMPurify 白名单）。不执行脚本、不加载远程资源/危险 SVG。
- **解析入口** `src/lib/parsers/index.ts`：`SupportedBookFormat` 增 `mobi`；`detectBookFormat` 识别 `.mobi/.prc` 与 `application/x-mobipocket-ebook`；`parseBookFile` 在 `detectBookFormat` 前优先对 `.azw3/.azw/.kf8` 抛 KF8/AZW3 可读错误，并对 MOBI 调用 `parseMobiData`；不支持格式提示更新为含 MOBI。
- **类型/备份**：`src/types.ts` `BookFormat` 增 `mobi`；`src/lib/backup.ts` `BOOK_FORMATS`/`SOURCE_EXT` 增 `mobi`，`validateZipData` 校验 `BOOKMOBI` 文件头（第 60–68 字节）。
- **集成/UI**：`src/store/AppContext.tsx` 非 PDF 路径已自动保存原始字节；空 MIME 的 `mobi` 记 `application/x-mobipocket-ebook`；`src/components/BookCard.tsx` 角标 `MOBI`；`src/pages/LibraryPage.tsx` 选择器 accept 增 `.mobi/.prc`/MOBI MIME 与 aria-label；`src/pages/SettingsPage.tsx` 关于页文案改为 `MOBI 6（PalmDOC，无 DRM；KF8/AZW3 暂不支持）`。
- **夹具与许可**：`scripts/generate-mobi-fixtures.mjs` 生成原创 CC0-1.0 夹具 `tests/fixtures/sample-original-zh.mobi`（3,160 B，sha256 `29cf0482…86b7a`，PalmDOC/UTF-8/NCX/封面/内嵌 PNG/XSS 载荷）、`sample-original-cp1252.mobi`（871 B，sha256 `5998e8d0…070fd`，Windows-1252/标题切章）、`sample-original-raw.mobi`（800 B，sha256 `6387ae72…4d04e`，压缩 1）、`sample-kf8-reject.azw3`（784 B，sha256 `c8d4551e…17ec`，version 8 拒绝）与 `mobi-fixtures.json`。
- **foliate-js 审计（未捆绑）**：`foliate-js@1.0.1` MIT（Copyright (c) 2022 John Factotum）；tarball sha256 `e8f55b3d6d9467e875274d6147be5db42034e91ba0e5bd6a446a6704ea6b43b9`、`dist.integrity sha512-Cj4h2ub5aVA+yUgbhvVhCyxwi0GPF4pyNBa6Lw9+6WKY1ReBxipItn2kEBO6u7Vu/xYXjK711R74+t+yW/0u5w==`；`mobi.js` 46,799 B sha256 `ad291b8d798014724c27fae554470d654796b994f3245ec0a4d4059c78d1ec84` 自包含无 `import`；包级运行时依赖仅 `construct-style-sheets-polyfill ^3.1.0`（`mobi.js` 未使用，未安装/未打包）；因缺少严格长度/解压预算，未安装、未复制、未执行，本轮未新增任何 npm 依赖。
- **测试/QA**：`tests/core-mobi.test.ts` 12 项；`scripts/qa-v1100.mjs` 7 步 29 断言（preview 4310）；`scripts/qa-v180.mjs` 一处关于页文案断言同步；`tests/core-parsers.test.ts` 不支持格式提示同步；`tests/core-version.test.ts`/`scripts/e2e.mjs` 版本同步。

## 4. v1.10.0 验证结果（2027-01-01 本地实测）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/qa-v1100.mjs        # preview 4310
node scripts/qa-v180.mjs         # preview 4298
node scripts/qa-v170.mjs         # preview 4297
node scripts/qa-v160.mjs         # preview 4296
node scripts/qa-v140.mjs         # preview 4294 + mock 8794
node scripts/qa-v130.mjs         # preview 4293
node scripts/qa-v120.mjs         # preview 4283
node scripts/qa-v120-offline.mjs # preview 4284
# verify-pwa：先 preview 4183，再 node scripts/verify-pwa.mjs http://127.0.0.1:4183
node scripts/e2e.mjs
```

实测（v1.10.0）：typecheck 通过；Vitest **31 文件 / 442 项**；`qa-v1100` **7/7 步 / 29/29 断言**（页面错误 0、未预期 console error 0、外部请求 0）；`qa-v180` 6/6 步 / 21/21 断言；runtime 0 异常；`qa-v170` 8/8 步 / 39/39 断言；runtime 0 异常；`qa-v160` 7/7 步 / 30/30 断言；runtime 0 异常；`qa-v140` 14/14 步 / 97/97 断言；runtime 0 异常；`qa-v130` 78/78 断言通过；`qa-v120` 71/71 断言通过；`qa-v120-offline` 5/5 通过（SW 预缓存 198 项含 pdfjs 187 项与 PDF 分片；断网导入并渲染 PDF 第 1/2 页）；`verify-pwa` 39/39 通过（缓存 read-ing-shell-v1.10.0，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW）；完整 E2E  28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）；E2E  28/28 步 / 283/283 断言通过（444.8 秒；未预期异常 0；故意异常放行 6；Recharts 警告 0；本地 mock AI 请求 30；截图刷新）；PWA 39/39 通过（缓存 read-ing-shell-v1.10.0，入口 JS/CSS 预缓存，离线回退壳，原生壳不注册 SW）。真实样本交叉验证：Gutenberg #1342 `.mobi`（1,827,576 B）解析 64 章/130,940 词/封面；`-kf8.mobi`（1,940,532 B）被拒绝为 KF8/AZW3（临时文件未入库）。

## 5. 发布物（v1.10.0，本地已提交并打 tag，待组长复核后推送/发布）

- **尚未执行**：git push / GitHub Release；组长复核后完成，不覆盖历史 tag/资产。
- APK：`release/Read-ING-Android-v1.10.0.apk`，**41,775,187 字节（39.84 MB）**，SHA-256 **`a81110ff2281aa3e0c35720a08137e685a4f2ba0f96eecdb84a09dd108e5fb6a`**（`.apk.sha256` 一致）；`versionCode 14` / `versionName 1.10.0`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与历史一致）；zipalign 通过；ZIP 995 文件 / 解压 52,319,465 字节；assets/public 与 dist 528/528 逐文件一致；pdfjs 189 (3.22 MB)。
- 定版 `dist/`：528 文件；`index.html` SHA-256 `935174a95b59afdddae10a6af79f14b04e2570ecb59d5a9a695850239dcb0073`；入口 JS `assets/index-DR2BoeW0.js`（3,780,438 B）；CSS `index-DPtVDibH.css`（652,179 B）。
- 记录文件：`release/verify-apk-v1.10.0.txt`、`release/build-info-v1.10.0.json`、`release/build-android-v1.10.0.log`、`.tools/apk-audit-v1100.txt`、`docs/release-notes-v1.10.0.md`、`docs/qa-v1100-report.md`、`docs/screenshots/v1100-*.png`、`.tools/qa-v1100.log`。
- 历史 APK（v1.0.0–v1.9.0）哈希逐一复核未变；本机未跟踪 v1.1.1 三文件保持未跟踪/未暂存/未提交。

## 6. 下一阶段 backlog（简要）

1. **KF8 / AZW3**（独立切片）：若复用 `foliate-js` 1.0.1 MIT，须固定版本、保留 LICENSE 原文并审计全部复制/改写部分与传递依赖，或扩展自写解析器；需 skeleton/fragment/FDST/CSS、KF8 DRM 与资源安全边界，并补原创/公版 KF8 夹具与 Edge/APK QA。**本版明确不支持，不得在 UI/README/Release 声称已支持**。
2. **HUFF/CDIC（17480）**：实现受限 Huffman/CDIC 解码（字典/回指/解压预算与越界夹具）后再宣称支持；当前明确拒绝。
3. MOBI 6 增强（如需要）：GBK/Big5 真实样本验证、目录标签清洗、更多图片格式/字体嵌入（需安全与许可审计）、目录页/封面选择优化。
4. v1.9.0 遗留 backlog 保持：AI 问书对话持久化/流式/语义检索/章节摘要；Yomitan ZIP/RDICT 词典包；L1 正则/模糊/搜索历史；PDF 文本层；音频/笔记增强等（详见 `docs/readest-parity-plan.md`）。

## 7. 本轮未验证/限制（必须如实转述）

- **KF8/AZW3 与 HUFF/CDIC 未支持**：`.azw3/.azw/.kf8`、version ≥8、压缩 17480 均明确拒绝且不写库；仅支持无 DRM MOBI 6（PalmDOC 1/2，UTF-8/Windows-1252/GBK/Big5，NCX/标题切章，白名单位图，封面）。
- **Android 真机/模拟器未安装实测**：390px 移动布局仅在 Edge 视口验证；真实系统输入法/软键盘、触摸手感、WebView 文件选择、旧库 v5 覆盖升级均未真机验证；APK 仅完成签名/v2、zipalign、Manifest/badging 与包内 Web 资源逐文件哈希静态审计。
- **真实样本限制**：真实公版 MOBI 仅在本地临时目录交叉验证（未入库）；GBK/Big5 MOBI 无真实样本，仅代码路径支持；不提供 DRM 绕过。
- **既有全部限制保持**：搜索为字面子串、无文本层 PDF 不参与全文搜索、完整备份明文、AI 自动化仅本地 mock（无真实计费）、TTS 使用 mock 未真实发声。
