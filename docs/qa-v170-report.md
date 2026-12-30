# Read I.N.G v1.7.0 · 书库离线全文搜索 QA 与性能实测报告

**结论：v1.7.0 书库离线全文搜索实现通过类型检查、Vitest 单测、Edge 定向 QA、既有回归、断网 PWA、PWA 校验、完整 E2E 与签名 APK 静态校验；Android 真机未实测。**

测试日期：2026-12-30 · 环境：Windows x64、Node v22.14.0（`.tools/node`）、Microsoft Edge 159（Playwright 无头）、生产构建 `dist/`（Vite 7）。桌面视口 1440×900，移动视口 390×844（`isMobile` + `hasTouch`）。

## 1. 功能验收（Edge 真实浏览器，`scripts/qa-v170.mjs`）

脚本自动启动 `vite preview`（127.0.0.1:4297），**8/8 步、39/39 断言通过**；运行期未预期 console error / pageerror / 外部请求 / 失败请求 / 4xx-5xx 均为 **0**。结果 JSON 位于 `%TEMP%\opencode\qa-v170\results.json`，截图 11 张见 `docs/screenshots/v170-*.png`。

| 步骤 | 关键实测 |
| --- | --- |
| 1. 版本 / 入口 / 旧库兼容 | 侧栏 `Read I.N.G v1.7.0 · 读懂每一页`；DB 仍为 **v5**、10 个 store 未变、3 本示例书可读（旧库无需迁移）；搜索区有「书目 / 全文」切换，默认书目；切全文后主区替换为全文面板、输入框占位与焦点更新；空态展示 `3 本书 · 104 段正文 · 约 24,538 字符`，明确显示「无文本层 PDF 暂不支持全文搜索」。 |
| 2. 中文跨书 + 滚动跳转 | 关键词「光」命中 2 本中文示例书（《慢读的艺术》《纸上星空》）9 条；每条摘要 `<mark class="lib-search-mark">` 高亮且文本等于关键词；点击《慢读的艺术》第 6 章（`chapter=5&block=3`）靠后结果：滚动态 `is-jump-flash` 生效，目标段 `top=83px`（视口 900px，位于工具栏下方），章节标题「慢读者的日常」一致。 |
| 3. 英文跨书 + 分页跳转 | 先在示例书排版面板切为「左右翻页」再返回书库；`LANTERN`（大写输入）仅命中 *The Lantern Library* 第 1 / 5 章 2 条，摘要保留原大小写并高亮；点击第 5 章结果后阅读器为 `page` 布局、2 页中的第 2 页可见块 `[3,4,5,6]` 包含目标块 6，`is-jump-flash` 生效；随后还原滚动偏好。 |
| 4. PDF 限制 | 导入 4 页无文本层 PDF（0 章 / 0 段）后：入口提示「已跳过书库中的 1 本 PDF」；搜索 `PDF Fixture` 为 0 条空态并再次提示已跳过 1 本 PDF；搜索 `lantern` 仅命中示例书，不出现 PDF 假命中，结果面板同样显示 PDF 跳过提示；删除 PDF 后书库恢复 3 本示例书。 |
| 5. 导入 / 删除 / 恢复一致 | 全文模式保持关键词「光」期间导入自定义 TXT：结果自动刷新，新增第 3 本书命中出现且旧结果保留；唯一标记「星图标记Zeta」命中 1 条且高亮正确；删除该书后唯一标记为空态、「光」恢复两本示例书；删除全部书籍出现空状态→点击「恢复示例书」→ DB 仍 v5 回到 3 本示例书→全文搜索 `lantern` 重新命中。 |
| 6. 大库性能与结果限制 | 导入 10 章 / 10,000 段 / 927,824 字符大型 TXT（拖慢主线程的章节排版不涉及），书库合计 4 本 / 10,104 段 / 952,362 字符；入口统计与 DB 一致。命中最后一段稀有词 `needle-rare` 需全量扫描：命中 1 条（第 10 章 block 999），扫描 4 本 / 10,104 段，**搜索纯耗时 4.6ms、输入到渲染 300ms**。高频词 `lantern`：命中 22 条（大书按单本上限截断为 20 条 + 示例书 2 条），仅扫描 124 段、纯耗时约 0.2ms，显示「全库最多 100 条 / 每本最多 20 条」截断提示。快速连续切换 4 个关键词（间隔 25ms），最终仅显示 `needle-rare` 的 1 条结果，无旧结果串入、无 loading / error 残留。 |
| 7. 移动端 390×844 | 书库无横向溢出（`scrollWidth=390`），模式切换 59×24 两个按钮、输入框宽 193px、粘贴 43px、导入按钮右边界 376px 均在视口内；全文空态与 2 条英文结果面板 `scrollWidth=clientWidth=360`、结果卡片宽 328px 完整落在视口内；触摸第二条结果后打开 *The Last Borrower* 第 5 章 block 6，目标段 `top=128px` 在视口内且闪亮。 |
| 8. 运行期异常 | 0 console error / 0 pageerror / 0 外部请求 / 0 失败请求 / 0 4xx-5xx。 |

## 2. 性能实测（可复现数据）

### 2.1 Edge 生产构建（`qa-v170` 第 6 步）

| 指标 | 数值 |
| --- | --- |
| 书库规模 | 4 本可搜索书（3 示例书 + 1 本 10 章大型 TXT），10,104 段正文，952,362 字符 |
| 大型 TXT | 10 章 / 10,000 段 / 927,824 字符（约 0.89 MiB UTF-8） |
| 全量扫描查询 `needle-rare`（命中位于最后一章最后一段） | 扫描 4 本 / 10,104 段 / 952,362 字符；搜索纯耗时 **4.6 ms**；输入→结果渲染 **300 ms**（含 140ms 防抖与 Playwright 轮询等待） |
| 高频词 `lantern`（上限保护） | 22 条结果（大书 20 + 示例书 2）；扫描 124 段即提前停止；搜索纯耗时约 **0.2 ms**；输入→渲染 300 ms；显示截断提示 |
| 快速切换 4 个关键词 | 最终仅展示最后关键词 1 条结果；无重复 / 错配 / 残留 loading |

### 2.2 Vitest 纯函数（`tests/core-library-search.test.ts`）

- 数据：10 本书 × 1,000 段 = **10,000 段 / 928,040 字符**，稀有词位于每本最后一段以迫使全量扫描。
- 冷查询（含首次按 `chapters` 构建小写文本 WeakMap 缓存）：**4–11 ms**；缓存命中：**2–5 ms**（多次运行区间；最近一次 11.1ms / 5.4ms）；预算断言 `< 1000ms`。
- 缓存失效：替换 `chapters` 数组后立即命中新内容、不再命中旧内容；删除书籍后不再命中。
- 中止：预中止立即返回 `aborted=true` 且 0 扫描；扫描中（chunkSize=20，`onChunk` 回调内 abort）在 40–60 段内停止并返回 `aborted=true`；未中止时按分片回调进度并完整扫描。
- PDF 跳过：1 本 PDF 被跳过并计入 `pdfCount`；空章节 / 缺失 `chapters` 字段的异常旧数据不报错。

## 3. 单测与回归

| 检查 | 结果 |
| --- | --- |
| `npm.cmd run typecheck` | 通过（exit 0） |
| `npm.cmd test` | **25 个测试文件 / 401 项通过**（原 24 / 384；新增 `core-library-search` 17 项；`core-version` 更新为 1.7.0 / versionCode 11 / SW v1.7.0） |
| `npm.cmd run build` | 通过（Vite 生产构建 `dist/`；仅既有入口 chunk > 1600kB 非阻断提示） |
| `node scripts/qa-v170.mjs` | **8/8 步 / 39/39 断言**，运行期异常 0 |
| `node scripts/qa-v140.mjs` | **14/14 步 / 97/97 断言**，异常 0 |
| `node scripts/qa-v130.mjs` | **78/78** 检查通过，0 失败步骤 |
| `node scripts/qa-v120.mjs` | **71/71** 检查通过，0 失败步骤 |
| `node scripts/qa-v120-offline.mjs` | **5/5**（断网导入并渲染 PDF 第 1、2 页，worker 由 SW 响应） |
| `node scripts/verify-pwa.mjs http://127.0.0.1:4183` | **39/39**（缓存 `read-ing-shell-v1.7.0`；离线导航回退、入口 JS/CSS 预缓存、原生壳不注册 SW） |
| `node scripts/e2e.mjs` | **28/28 步、283/283 断言通过**（433.6 秒；0 意外 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新） |

## 4. 签名 APK

- 构建：`node scripts/build-android.mjs --release --skip-build`（复用上述 QA 定版 `dist/`，`cap sync android` 1.3s → Gradle `assembleRelease --no-daemon` `BUILD SUCCESSFUL in 25s`，229 actionable tasks：46 executed / 183 up-to-date，总 25.8s；构建时间 `2026-12-30T07:21:39.779Z`；日志 `release/build-android-v1.7.0.log`，信息 `release/build-info-v1.7.0.json` / `release/build-info.json`）。
- 产物：`release/Read-ING-Android-v1.7.0.apk`，**41,760,243 字节（39.83 MB）**，SHA-256 `99959f184015b4cc3c6a2b42d38884f3f5b9591123f7987df6241c853b8becb1`（与 `release/Read-ING-Android-v1.7.0.apk.sha256` 一致）。
- 元数据 / 签名：`aapt2` → `com.readest.reader`、`versionCode 11`、`versionName 1.7.0`、`minSdk 23` / `targetSdk 35`、application-label / launchable-activity `Read I.N.G` / `com.readest.reader.MainActivity`；`apksigner verify` → `Verifies`、v1 `true`、v2 `true`、证书 SHA-256 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.6.0 同证书，可覆盖升级）；`zipalign -c -P 16 4` 通过。
- 包内资源：ZIP **995** 文件，解压总计 **52,269,845** 字节（49.85 MB），无 `node_modules`/`src`/`.map`/keystore/`.git`/`.env`/`local.properties`；`assets/public/**` 与定版 `dist/` **528/528** 逐文件 SHA-256 一致，仅多 2 个 0 字节 Capacitor cordova 文件；`dist/index.html` SHA-256 `08a3af136d62069a9daa0a6fc0d5c0d3607d3d2bb00875bf460dadec68437910`；入口 JS `assets/index-CTSBAif2.js`（3,739,497 B）、CSS `assets/index-CkrzRlDu.css`（643,501 B）、PDF 分片 `assets/pdf-z6sF223D.js`（379,017 B）、324 个 woff2 字体分片；`pdfjs/` 189 文件 3.22 MB。
- DEX / Web bundle 核对：`classes.dex` 含 `MainActivity`、`NativeTtsPlugin`、`readest:volume-key`、`onActionModeStarted`；入口 JS 含 `library-search-mode-full` / `library-search-result` / `library-search-pdf-note` / `lib-search-mark` /「无文本层 PDF 暂不支持全文搜索」及既有全部标记，注入 `1.7.0`，不含 `v1.1.1`；Manifest 含 `TTS_SERVICE` 查询、`allowBackup=false`。
- 历史产物保留：v1.6.0 APK `c2f5fd94…d0a6`、v1.5.0 APK `19dad4c2…1a1e7`、v1.3.0 APK `b147497b…8f61`、v1.2.0 APK `c4967dae…5e` 与 sidecar 均未改变；未跟踪的 v1.1.1 APK/sha256/build-info 原样保留且未纳入提交。
- 完整记录：`release/verify-apk-v1.7.0.txt`、`.tools/apk-audit-v170.txt`（本地）。**Android 真机/模拟器未安装实测**。

## 5. 限制与未验证（如实记录）

- **匹配范围**：书库全文搜索为字面子串匹配（与书内搜索一致），每段只取首次命中；不支持正则、近似/模糊匹配、分词、跨段落整句、搜索历史或持久化倒排索引。
- **结果上限**：全库默认最多 100 条（上限 200）、每本最多 20 条；达到上限提前停止扫描并显示截断提示，因此高频词不会返回全部命中。
- **PDF**：无文本层 PDF 不参与全文搜索（入口 / 空态 / 结果均提示已跳过数量）；扫描 PDF OCR、PDF 文本层/选区仍为后续项。
- **旧查询中止**：UI 输入防抖 140ms 并 `AbortController.abort()` 旧查询；引擎在段落/分块间检查取消信号。单测确定性覆盖预中止与扫描中中止；Edge QA 覆盖快速连续切换 4 个关键词后的最终一致性。Android 中文输入法组合输入（composition）期间是否频繁触发/取消未真机验证。
- **性能边界**：以上为桌面 Edge 合成数据（约 95 万字符）实测；数十万段超大书库、低端 Android 真机 WebView 的内存/主线程表现未验证；小写文本缓存为内存 `WeakMap`，刷新后首次查询会重新构建（本次冷查询约 4–11ms）。
- **Android 真机**：本机无真机/模拟器，v1.7.0 仅完成签名 APK 静态校验（aapt2 / apksigner / zipalign / 包内资源逐文件哈希）；书库全文搜索在 Android WebView 中的中文 IME 输入、结果深链跳转、滚动/分页定位、大书库内存与旧库 v5 覆盖升级均未真机复核。
- **自动化模拟**：触摸/点击为 Playwright 真实鼠标/触摸输入调度；AI 与 TTS 回归使用本地 mock，未调用真实付费模型；v1.6.0 既有限制（DOCX/RTF 不含图片、PDF 无文本层 OCR、ZIP 备份明文等）保持不变。
