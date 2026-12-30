# Read I.N.G v1.8.0 · QA 报告

日期：2026-12-31 · 基线：v1.7.0（`8c4b62b`）→ v1.8.0 · 版本 `1.8.0` / `versionCode 12` / SW `v1.8.0` · DB 仍 **v5**（无迁移）

## 1. 范围

本版交付 A/B/C 三项并完成发布闭环；D（MOBI/KF8）、E（AI 就本书对话/RAG）、F（词典覆盖 / 词典包 / 逐词 AI 释义）**经评估后 defer，未实现**，计划见 `docs/next-phase-handoff.md` 第 6 节。

- **A**：移动端底部导航 4 项同一行、触摸目标与键盘焦点可见。
- **B**：书库全文搜索 CJK/IME 组合输入即时更新、`compositionend` 跳过防抖立即搜索、旧查询可取消且旧结果不串入。
- **C**：删除/压缩书库、全文、标注、生词本、报告、设置、阅读器空态中的冗长功能说明；保留范围/费用/密钥/失败提示与用户标注/笔记数据逻辑；未删除源码注释。

## 2. 新增与修改测试

- 新增 `tests/core-library-search-ui.test.tsx`（3 项）：`searchCommit` 跳过防抖 <130ms 出结果；关键词变化立即调用 `AbortController.abort()` 并隐藏旧结果；清空关键词卸载并 abort。
- 新增 `scripts/qa-v180.mjs`（Edge 真实生产构建 + preview 4298，6 步 / 21 断言）：
  1. 版本 `v1.8.0`、IndexedDB 仍 v5、10 个 store 名称不变、4 个底部入口；
  2. 通过 CDP `Input.imeSetComposition('g'→'guang')` + `Input.insertText('光')` 触发浏览器真实 `compositionstart/compositionupdate/input/compositionend`：组合阶段输入框值即时更新为 `g`/`guang` 并可搜索；上屏后输入框为「光」、焦点保持、**51ms** 内出 9 条跨书结果，`mark.lib-search-mark` 全部为「光」；快速切到「星空」后仅显示最终词结果、无 `lantern` 旧结果；
  3. 文案整理：14 类旧长文案在书库/全文/标注/生词/报告/设置均不存在；全文空态仅 232 字符（保留范围 + PDF 限制 + 示例词）；标注空态保留可执行提示；生词本保留「无释义也可保存」；报告保留统计口径一行；设置保留密钥本地保存/英文词表/MOBI 后续/备份/快捷键，移除重复「AI 隐私承诺」；
  4. 390×844 移动：`grid-template-columns` 实测 `93px 93px 93px 93px`，4 项同 top/bottom=788/838，宽 93 高 50，无横向溢出、无标签截断；触摸依次进入标注中心/阅读报告/设置/书库，选中态同步；
  5. 320×568 窄屏：4 列 `75.5px`，每项 76×50，仍一行、无溢出/截断；键盘 Tab 真实聚焦「标注中心」时 `outline: solid 2px rgb(163,69,42)`、`outline-offset: -2px`，Enter 进入 `#/notebook`；320px 亦全部 ≥44px；
  6. 运行期：console/page/外部请求/坏响应/失败请求均为 0。
- 截图（`docs/screenshots/`）：`v180-ime-committed-results.png`、`v180-library-full-compact.png`、`v180-library-book-compact.png`、`v180-notebook-compact.png`、`v180-stats-compact.png`、`v180-settings-compact.png`、`v180-mobile320-tabbar.png`、`v180-mobile390-tabbar.png`、`v180-mobile390-tabbar-focus.png`。

## 3. 自动化结果

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm test` | **26 文件 / 404 项通过** |
| `node scripts/qa-v180.mjs`（新 A/B/C，Edge） | **6/6 步、21/21 断言**，runtime 0 异常 |
| `node scripts/qa-v170.mjs`（书库全文搜索回归） | **8/8 步、39/39 断言**；大库 4 本/10,104 段/952,362 字符，稀有词纯耗时 3.3ms、输入到渲染 286ms |
| `node scripts/qa-v160.mjs`（粘贴/DOCX/RTF/备份回归） | **7/7 步、30/30 断言**；备份 appVersion 1.8.0、schema 1，DOCX/RTF/TXT 原始字节合并还原哈希一致 |
| `node scripts/qa-v140.mjs`（标注/生词本/备份/预翻译回归） | **14/14 步、97/97 断言**；含费用/手动启动提示（desc 保留「从当前位置向后」「可能产生费用（按服务商计费）」「不会自动启动」） |
| `node scripts/qa-v130.mjs`（分页/选区回归） | **78/78** |
| `node scripts/qa-v120.mjs`（PDF/TTS/TXT 回归） | **71/71** |
| `node scripts/qa-v120-offline.mjs`（断网 PWA PDF） | **5/5** |
| `node scripts/verify-pwa.mjs`（PWA 校验） | **39/39 checks passed**（`read-ing-shell-v1.8.0`，入口 JS/CSS 预缓存、离线导航、原生壳不注册 SW） |
| `node scripts/e2e.mjs`（完整 E2E，最终 dist） | **28/28 步、283/283 断言通过**（441.4 秒；0 未预期 console/page/网络问题；6 条故意触发异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新） |
| Android 签名 APK 静态审计 | **PASS**：`release/Read-ING-Android-v1.8.0.apk`，41,756,615 字节（39.82 MB），SHA-256 `d2d7c4b1b4162cc9157cae52589f6592d5b68b279baa650faf5eb9cf21e5fb1c`（sidecar 一致），`versionCode 12` / `versionName 1.8.0`，v1/v2 签名有效、证书 `6f13d7f1…8266a`（与 v1.0.2–v1.7.0 相同），`zipalign -c -P 16 4` 通过，ZIP 995 文件/解压 52,260,103 字节，`assets/public` 与定版 `dist/` **528/528** 逐文件一致（另 2 个 0 字节 cordova 文件），`pdfjs/` 189 文件；详见 `release/verify-apk-v1.8.0.txt` 与 `.tools/apk-audit-v180.txt` |

## 4. 兼容性与数据

- IndexedDB `readest-db` 保持 v5；10 个 store 与 `BookFormat` 10 种格式未变；无 DB 迁移。
- 完整 ZIP 备份 schema 1；`qa-v160` 实测 appVersion=1.8.0、schema=1、DOCX/RTF/TXT 原始文件导出→删除→合并导入还原一致、凭据排除。
- `qa-v140` 实测用户标注/笔记/书签/生词本/新旧备份流程全部通过（97/97），C 文案修改未影响任何用户内容。
- 既有 v1.7.0 及更早 APK 原样保留；本机未跟踪 v1.1.1 三文件未纳入提交。
- 未新增第三方依赖、未新增词典数据、未新增解析器、未调用外部付费 AI（自动化 AI 请求仅本地 mock）。

## 5. 未验证 / 限制

- **IME 自动化性质**：`qa-v180` 使用 Chromium DevTools Protocol 的 `Input.imeSetComposition` / `Input.insertText` 触发真实浏览器 `composition` 事件，能覆盖组合阶段受控输入与 `compositionend` 提交逻辑；**不是实际中文系统输入法/软键盘（微软拼音、Gboard、搜狗等）人工测试**。真实系统候选窗/上屏时序、Android WebView IME 与软键盘遮挡未验证。
- **Android 真机/模拟器不可用**：v1.8.0 未真机验证首次安装、旧库 v5 覆盖升级、底部导航触摸/安全区、键盘/读屏、WebView 系统 IME、v1.7.0 既有 PDF/TTS/ActionMode/音量键/返回键/分享；APK 只做签名、zipalign、Manifest/badging 与 `assets/public` 逐文件哈希静态审计。
- **D/E/F 未交付**：无 MOBI/KF8 导入（仅做候选 `foliate-js` 1.0.1 MIT 元数据评估，未捆绑/解析），DRM/加密电子书明确不支持；无 AI 就本书对话；无新词典数据/自定义词典包/逐词 AI 释义，生词本无释义保存仍可用。
- 既有边界保持：全文搜索字面子串、全库 100/每本 20、无文本层 PDF 跳过；DOCX/RTF 不导入图片；完整备份明文；自动化触摸为 Playwright 输入调度，AI 使用本地 mock，TTS 使用 mock 未真实发声，未调用真实付费模型。

## 6. 结论

A/B/C 实现与新增/既有回归全部通过；Android 真机与真实系统 IME 未验证已明确披露；D/E/F 按「未达完整 QA 不发布」原则 defer 并给出可执行切片计划。发布物与远端摘要见 README、`docs/release-notes-v1.8.0.md` 与 `release/verify-apk-v1.8.0.txt`。
