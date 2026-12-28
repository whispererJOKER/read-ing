# Read I.N.G · QA 与端到端验收报告（最终交付版）

> 结论：**最终构建（Read I.N.G 品牌）全链路通过**。`npm test`、`npm run typecheck`、`npm run build`、`npm run pwa:verify`、`npm run e2e` 全部通过；E2E **25/25 步骤、234/234 断言 PASS**，未预期的 console error / pageerror / 失败网络请求 / Recharts 警告均为 **0**。本轮最终构建上未发现需要修复的产品缺陷（此前调试中出现的失败均为 E2E 脚本选择器/断言问题，已修脚本，见 §7）。
>
> **品牌说明**：本报告与 `docs/screenshots/` 中所有截图均来自 **Read I.N.G** 最终构建（界面字标、空态文案、关于页、PWA manifest/index、导出 JSON 的 `app` 字段与导出文件名 `read-ing-data-YYYYMMDD.json` 均为新品牌）。仅以下技术标识沿用旧名以保持兼容：包名 `com.readest.reader`、IndexedDB 库名 `readest-db`、音量键事件 `readest:volume-key`、原生浮层标记 `data-readest-overlay`。旧品牌构建的截图已在最终运行前全部清除，未作为交付物保留。

---

## 1. 环境与构建信息

| 项目 | 值 |
| --- | --- |
| 验收日期 | 2026-12-28（最终全链路运行 23:38–23:44 +08:00；`ranAt` 2026-12-28T15:43:37Z） |
| 操作系统 | Windows，`win32 x64` |
| 浏览器 | 系统 Microsoft Edge 159.0.4402.78（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），`headless: true`，`chromium.launchPersistentContext` |
| Node | v22.14.0（`.tools\node` 便携版，`npm.cmd` / `npx.cmd`） |
| 生产预览 | `http://127.0.0.1:4173`（`vite preview --strictPort`，由 E2E 脚本自动启动/关闭） |
| Mock AI | `http://127.0.0.1:8788/v1`（`scripts/mock-ai-server.mjs`，模型 `mock-translator`，`MOCK_AI_CHUNK_DELAY_MS=14`，由 E2E 脚本自动启动/关闭） |
| 构建信息 | 无 git 仓库；新品牌 `dist` 构建时间 **2026-12-28 23:03:11 +08:00**（`dist/index.html` mtime；`npm.cmd run build` 于改名完成后重建，`dist` 内 title/manifest 均为 `Read I.N.G · 读懂每一页`） |
| E2E 脚本 | `scripts/e2e.mjs`（`package.json` 新增 `"e2e": "node scripts/e2e.mjs"`，未改其它字段/依赖） |
| 干净 profile | 每次运行删除并重建 `%TEMP%\opencode\qa-e2e\profile-main`；`serviceWorkers: 'block'`（SW 由 `pwa:verify` 单独验证）；桌面 1440×1000，移动 390×844（`isMobile: true, hasTouch: true`，同一 profile 延续真实数据） |
| 产物 | 截图 `docs/screenshots/*.png`；断言明细 `%TEMP%\opencode\qa-e2e\results.json`；导出校验副本 `export-stats.json` / `export-settings.json`；失败证据（本次无）`fail-*.png/html` |

## 2. 测试命令与结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm.cmd test` | **PASS** | 10 个测试文件 / **181** 个用例全部通过（含 `tests/tracker-paging.test.ts` 18 个音量键翻页纯逻辑用例、tracker-helpers 27、core-* 等） |
| `npm.cmd run typecheck` | **PASS** | `tsc --noEmit` 退出码 0 |
| `npm.cmd run build` | **PASS** | `tsc --noEmit && vite build`，3.5s 完成；主 JS 1,249.86 kB（gzip 390.99 kB）、CSS 470.62 kB（gzip 159.62 kB），字体本地打包 |
| `npm.cmd run pwa:verify`（对 4183 临时 preview） | **PASS 39/39** | manifest 名称/短名/描述/图标/主题色、SW 注册与激活、缓存 `read-ing-shell-v1.0.0`、离线导航回退、原生壳不注册 SW；新品牌字段全部通过 |
| `npm.cmd run e2e`（等价 `node scripts/e2e.mjs`） | **PASS 25/25 步 / 234/234 断言** | 耗时 345s；unexpected console/page/network = **0**；故意触发并放行的预期错误 6 条（见 §2.2）；Recharts 警告 **0**；对本地 mock 的 AI 请求共 30 次 |

复现：

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
cd D:\AI\app\reading
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run e2e        # 自动启动/关闭 preview(4173 或 4183) 与 mock(8788)，全新 profile，输出 docs/screenshots 与 results.json
```

可选参数：`--base-url=` / `--mock-url=`（复用已启动服务）、`--read-seconds=32`、`--no-screenshots`、`--stop-after=<步骤ID>`、`--skip-mobile`、`--keep-temp`。

### 2.1 E2E 步骤表

| 步骤 | 内容 | 结果 | 关键实测数值 |
| --- | --- | --- | --- |
| A1 | 全新 profile 书库：3 本示例书、封面、0 数据、品牌 | PASS 12/12 | 3 本示例书封面 203×305（2:3），title/字标/版本行均 `Read I.N.G`，sessions/progress/annotations/translations 全 0，seeded=true，无旧品牌可见文本 |
| A2 | 搜索 / 筛选（全部/在读/未读/已读完）/ 排序 / 空态 | PASS 9/9 | 搜索 Lantern→1 本；无结果空态可读；筛选空态正确；按书名顺序符合 zh-CN localeCompare；最近添加 慢读→Lantern→纸上星空 |
| A3 | 导入 TXT / MD / EPUB（真实最小 EPUB）、损坏文件、拖放蒙层、删除确认 | PASS 23/23 | 6 本书；角标 TXT/MD/EPUB；TXT 2 章 190 字、MD 1 章 124 字、EPUB 2 章 163 字（第一章 灯下 / 第二章 归途，含 nav 目录与元数据）；TXT 中 `<b>`、`<img onerror>` 按纯文本显示（boldEls=0 imgEls=0）；损坏 EPUB 弹出「未导入「损坏的书.epub」/ 未能解析该 EPUB：文件不是有效的 EPUB 压缩包」；取消删除保留 6 本、确认后 5 本且 DB 同步 |
| A4 | 删除全部书籍→空书架→恢复示例书 | PASS 8/8 | 空态文案含「欢迎来到 Read I.N.G」；恢复后 3 本 builtin=true |
| B-prep | /settings 空闲阈值改 30s 并持久化（为 B7 真实空闲暂停做准备） | PASS 1/1 | 90→30，刷新后仍 30，DB=30 |
| B5 | 目录切章、Aa 抽屉主题/字体/字号/行距/版心、持久化 | PASS 11/11 | paper/serif/19px/1.9/720px 默认；sepia `rgb(242,228,201)`、dark `rgb(21,23,26)`；改 sans/21px/2.0/700px 刷新保持；恢复默认再刷新保持 |
| B6 | **真实阅读 32s**（滚轮 17 次，1.6–2.2s 节奏） | PASS 10/10 | HUD `00:34`（activeMs 34.0s）· 1075 字 · **1897 字/分钟**（期望区间 1843–1897）；DB progress.totalWordsRead=1075=chapterWords[0]/1075，percent=17.44%；DB session activeMs=33,505、wordsRead=1075（wpm 1925，与 HUD 同量级，差值来自 4s 节流落库） |
| B7 | 手动暂停/继续 + 30s 空闲自动暂停/滚动恢复 | PASS 9/9 | 暂停 2.6s 时钟 `00:34→00:34`；继续 `00:34→00:37`；静置 32.2s 后「自动暂停」+ 提示，2.6s 内 `01:04→01:04` 冻结；自动暂停前增量 ≈27s（≤30s 截止点，不含挂机时长）；滚动一次恢复「阅读中」`01:04→01:06` |
| B8 | 章中刷新恢复位置 | PASS 4/4 | 刷新前后 scrollTop 1122→1122，参考段落 top 181→181；totalWordsRead 1075→1075（无虚假增量）；新会话 HUD `00:01`、sessionWords=0 |
| B9 | 划线 / 笔记 / 书签、刷新保留、抽屉跳转/删除 | PASS 10/10 | 划线 blockId=6、笔记 blockId=7（「慢读笔记：把注意力放回句子本身…」）、书签 blockId=8；抽屉同时显示 笔记/划线/书签 3 类；切到第 3 章后点笔记跳回第 1 章且段落 top=252（工具栏底 63）；删除书签后 DB 仅剩 highlight+note |
| B10 | 切到第 3 章继续累计；回看已读不重复计 | PASS 7/7 | 跳章后 totalWordsRead 仍 1075 且 chapterWords[1] 无值；第 3 章真实阅读后 chapterWords[2]=1019/1019、total 1075→2094、percent 17.44%→33.97%、同一 session wordsRead 0→1019；回第 1 章向上滚 3 次：total 2094→2094、sessionWords 1019→1019 |
| C11 | 未配置 AI 点翻译→配置弹层；无效 Base URL 测试连接 | PASS 5/5 | 弹层「连接你的 AI 翻译」+ 内嵌面板（未配置），无译文/无报错；`http://127.0.0.1:59999/v1` 测试→「连接失败 无法连接到 AI 服务：请检查 Base URL 与网络连接，并确认该接口允许浏览器跨域访问（CORS）。」，页面不崩溃（预期失败已放行） |
| C12 | /settings 配置 mock AI、测试、保存、刷新持久化 | PASS 6/6 | custom / `http://127.0.0.1:8788/v1` / Key 空（localhost 允许）/ mock-translator / 简体中文 / 流式开 / 启用开；测试连接「连接成功 15 ms · 模型 mock-translator」；保存后徽章已配置；刷新后字段与 DB 一致，Key 为空且输入框 password |
| C13 | The Lantern Library 单段流式翻译、内联、缓存、刷新免请求 | PASS 10/10 | 先真实阅读 8.2s：`00:09`、2172 词/分钟、326/585 词（首章未读完）；首段翻译 1 次请求，流式采样 10 次、8 个递增片段（长度 18→36→…→158），见到骨架与忙碌态；最终 158 字自然中文（含「马罗比」「提灯」），眉题「AI 译文 · 简体中文 · mock-translator」，位于原文正下方；DB key=`sample-lantern-library:0:简体中文:0`；刷新后直接命中缓存，新增 AI 请求 0 |
| C14 | 整章翻译进度/持久化、隐藏显示、清除、取消 | PASS 11/11 | 可翻译 8 段，已有 1 段→候选 7；进度采样 `0/7 → 1/7 → 2/7 → 4/7 → 5/7 → 6/7`（完成后进度条卸载），toast「整章翻译完成，共 7 段」，DB=8、DOM=8、请求=7；隐藏后 DOM=0 缓存仍 8，显示恢复 8；清除后 DOM=0、DB=0、请求 +0；取消：`已停止翻译：完成 0 / 8 段`，1.7s 后 DB 0→0、DOM 0→0，停止按钮消失，2 个预期 ERR_ABORTED 已放行 |
| C15 | mock-401 错误卡片→恢复 mock-translator 重试 | PASS 5/5 | 错误卡片可读中文：「翻译失败 认证失败（401）：API Key 无效、已过期或未正确填写，请检查密钥。」+ 重试按钮，不落库、不崩溃；恢复模型后点重试成功（158 字自然中文，缓存 model=mock-translator） |
| C16 | 切换目标语言 日本語：按语言分别缓存 | PASS 4/4 | 切 日本語 后已有中文（DB 1 条）不显示、日语缓存空；翻译得 `【模拟译文】The lantern…`，眉题「AI 译文 · 日本語」，DB 简体中文 1 + 日本語 1；切回简体中文直接命中中文缓存，新增请求 0 |
| C17 | 刷新保持（配置/缓存/showTranslations）+ 最终翻译与截图 | PASS 5/5 | 第 1 章简体中文 8 段缓存；showTranslations=false 刷新：DOM 0、缓存 8、偏好 false、请求 0；true 刷新：DOM 8、眉题简体中文、请求 0；截图前 HUD `00:13` · 458 词/分钟 · 103 词，译文卡片 561–780px、HUD 934–982px（1440×1000）；随后整章翻译第 2 章（8 段，`【模拟译文】`）并真实阅读（`00:29`、677 词/分钟、338 词，滚动 1260/3895），为移动端保留未读前沿 |
| D18 | /stats 全量真实数据、口径核对、7/14/30 天切换 | PASS 20/20 | sessions=10、total 168,875ms/2,758 字、平均 980 字/分、今日目标环 9%（目标 30 分）、阅读 1 天/连续 1 天；4 个 Recharts 图 + 热力图（84 格中真实 78 格 + 今日之后 6 格留空，今日 data-minutes=2.8）；7/14/30 天 X 轴首刻度 `12/22`→`12/15`→`11/29`、末刻度均 `12/28`；书籍明细 2 本数值与 DB 分组一致；最近记录 10 行；无 NaN/Infinity/undefined、无 Recharts 警告 |
| D19 | /stats 与 /settings 导出下载 + JSON 校验 | PASS 8/8 | 文件名 `read-ing-data-20261228.json`；`app: "Read I.N.G"`、version 1、sessions 10、progress 2、books 3、annotations 2、含 stats；`settings.ai` 无 `apiKey` 键（仅 provider/baseUrl/model/targetLanguage/customPrompt/temperature/stream/enabled），全文无 `apiKey` 字符串；books 仅元数据（无 chapters）；两个入口各导出一次 |
| D20 | 设置持久化、报告目标同步、快捷键小抄、重置统计、最终真实阅读与截图 | PASS 16/16 | AI 已配置；小抄列「音量下/音量上 → 下一页/上一页（Android App 阅读器内）」；关于区 `关于 Read I.N.G` / `Read I.N.G v1.0.0`；改每日目标 15 分 + 空闲 45 秒→刷新保持；报告目标环 9%→19%（期望 19%，目标 15 分钟）；重置确认文案说明保留书库/进度/笔记/书签/译文；取消 sessions 仍 10；确认后 sessions 0，保留 books 3/3、progress 2/2、annotations 2/2、translations 17/17；空态 `--`/`0 分钟`/`0字词`/`0天`/`完成度 0%`、3 个图表空态、重置按钮禁用、无 Recharts 警告；随后第 4 章「重读的勇气」真实阅读 10.5s：`00:14`、4364 字/分钟、1024 字（截图 reader.png），切夜间主题截图 reader-dark.png 后恢复纸感 |
| E22 | 键盘可用性与焦点 | PASS 11/11 | Tab 焦点 `outline: solid 2px rgb(185,85,47)`；Space `0→850`（0.85 视口）；j/k `850→990→570`；p 暂停/继续；b 书签 0→1→0；←/→ 与 [ / ] 换章 3→4→3→4→3；目录抽屉打开时 ←/→ 不切章；Esc 关闭抽屉；笔记 textarea 聚焦时输入 `p b [ ] Space 不会被当成快捷键` 不触发暂停/换章/书签，Esc 取消编辑不保存 |
| E22b | **手机音量键翻页**（`window.dispatchEvent(new CustomEvent('readest:volume-key', {detail:{direction}}))`） | PASS 14/14 | 无弹层 next：0→850（期望 850，0.85 视口）；prev：850→0；章末 next 3 次→下一章顶部（3→4，scrollTop=0，totalWordsRead 3118→3118）；章顶 prev→上一章底部（4→3，scrollTop=990/990，字数 3118→3118→3118）；目录弹层打开时 next/prev：scrollTop 990→990、章 3→3、字数 3118→3118；AI 弹层打开时同样不翻页不误计；手动暂停时：卷键仍翻页（0→850）但保持「已暂停」、时钟 `00:39→00:39`；静置 45s 自动暂停（`01:24`）后派发 next：翻页并恢复「阅读中」，时钟 `01:24→01:24→01:27`；非法/缺失 direction 安全忽略、无报错 |
| E23 | 全流程 console error / pageerror / 失败请求汇总 | PASS 2/2 | 未预期 = **0**；放行 6 条（C11 无效地址 ERR_CONNECTION_REFUSED+console、C14 取消触发 2×ERR_ABORTED、C15 mock-401 HTTP 401+console）；Recharts 宽高警告 = 0；其它 warning 仅 `serviceWorkers: 'block'` 导致的 Service Worker 注册拦截提示 |
| E21 | 移动端 390×844（isMobile+hasTouch）冒烟 | PASS 13/13 | 书库/阅读器/报告/设置 `scrollWidth=390 ≤ innerWidth+1`；侧栏隐藏、底部 Tab 显示；HUD 58–332×782–832 在视口内且不压顶栏；AI 面板底部弹层 0–390×471–844；触摸滑动 4 次（scrollTop 2230→3290）产生 `00:09`、492 词/分钟、78 词；mobile-reader.png 取景：第 2 章 A Catalogue of Rain 完整译文卡 295–772px、HUD 782px、`00:11`、407 词/分钟；报告页 667 字/分、1,102 字词、11%、2 次阅读、3 个图表；设置页已配置、目标 15/空闲 45、小抄含音量键 |

### 2.2 控制台与网络异常

- **未预期** console error / pageerror / requestfailed / HTTP≥400：**0**。
- **故意触发并在对应阶段放行**（共 6 条，均为测试设计所需）：
  - C11：`POST http://127.0.0.1:59999/v1/chat/completions` → `net::ERR_CONNECTION_REFUSED` + 浏览器资源加载 error（验证无效地址可读错误）。
  - C14：取消整章任务时 `AbortController.abort()` → 2 条 `net::ERR_ABORTED`（验证取消不继续请求）。
  - C15：模型 `mock-401` → `HTTP 401` + 浏览器资源加载 error（验证错误卡片与重试）。
- **Recharts 宽高/尺寸警告**：0；其它 console warning 仅 Playwright 拦截 Service Worker 注册的提示（`serviceWorkers: 'block'`）。

## 3. 真实数据摘要（本轮 E2E 实测，来自 IndexedDB 与界面读取）

**数据全部由本轮真实交互产生**：阅读时长来自阅读器真实计时（滚轮/触摸滚动 + 等待，空闲 30s/45s 自动暂停实测），字数来自真实滚动前沿；译文由本地 mock（`mock-translator`）返回（首章前 5 段为内置自然中文译文，其余为 `【模拟译文】`+原文），未使用任何注入会话或假速度。

### 3.1 核心阅读统计

| 指标 | 实测值 |
| --- | --- |
| B6 首次真实阅读（《慢读的艺术》第 1 章） | 17 次滚轮 / 32.6s；HUD `00:34`、**activeMs 34.0s**、**wordsRead 1075/1075 字**、**1897 字/分钟**；落库 session `activeMs=33,505ms`、`wordsRead=1075`（wpm 1925） |
| B7 暂停 / 自动暂停 | 手动暂停 2.6s 时钟不动；空闲 30s 自动暂停（结算到截止点，增量 ≈27s），滚动恢复 |
| B10 第 3 章续读 | chapterWords[2]=1019/1019；totalWordsRead 1075→**2094**；percent 17.44%→33.97%；回看不重复计（2094→2094，sessionWords 1019→1019） |
| The Lantern Library 真实阅读 | 首轮 9s：326/585 词、2172 词/分钟；最终章 13s：103 词、458 词/分钟；第 2 章 29s：338/686 词、677 词/分钟 |
| 重置统计前（D18 时点） | **10 条真实 sessions**（慢读 6 条 / Lantern 4 条），今日/累计 **168,875ms（2 分钟）**、**2,758 字词**（约 9 页）、平均 **980 字/分**；时长 1 天、连续 1 天；今日目标 30 分→9%；目标改 15 分→19% |
| 书籍明细（D18 时点） | 《慢读的艺术》6 次 / 101,116ms / 2,094 字 / 1,243 字/分 / 进度 34%；The Lantern Library 4 次 / 67,759ms / 664 词 / 588 字/分 / 进度 21% |
| 重置统计后 | sessions 10→0；保留 books 3、progress 2、annotations 2（笔记+划线）、translations 17（简体中文 16 + 日本語 1）；报告回到空态且无 NaN |
| 重置后最终再读（D20） | 第 4 章真实阅读 10.5s：HUD `00:14`、**4364 字/分钟**、**1024 字**（本轮最终会话；`reader.png` / `reader-dark.png` 取景即为该状态） |
| 移动端（同一 profile 续读） | 打开 The Lantern Library 第 2 章，触摸滑动 4 次：`00:11`、407 词/分钟、78 词；手机报告显示 2 次阅读 / 1,102 字词 / 667 字/分 / 11%（目标 15 分） |

> 状态说明：最终 profile 状态为「重置统计后再真实阅读 1 段（慢读第 4 章）+ 移动端再读 1 段」；`stats.png` 拍摄于重置前的 10 条 sessions 状态（数据最丰富），`mobile-stats.png` 拍摄于重置后新产生的 2 条 sessions 状态；两种状态均为真实会话，不含任何注入数据。

### 3.2 AI 翻译与缓存（本地 mock）

| 项目 | 实测值 |
| --- | --- |
| 配置 | provider=custom、baseUrl=`http://127.0.0.1:8788/v1`、apiKey=`""`、model=`mock-translator`、targetLanguage=`简体中文`、stream=true、enabled=true；测试连接 `15 ms · mock-translator` |
| 单段流式（第 1 章 block 0） | 1 次请求；10 次采样 / 8 个递增片段（18→158 字）；最终 158 字自然中文；缓存 key `sample-lantern-library:0:简体中文:0`；刷新后 0 新请求 |
| 整章翻译（第 1 章） | 8 段可翻译，跳过已有 1 段，请求 7 段；进度 `0/7→1/7→2/7→4/7→5/7→6/7`；DB 8 段、DOM 8 段；隐藏/显示缓存不变；清除后 DB 0；取消：完成 0/8 后不再增加 |
| 错误与重试 | mock-401 → 中文错误卡片（401 说明）；恢复 mock-translator 重试成功（158 字，缓存 model=mock-translator） |
| 多语言缓存 | 日本語 1 段（`【模拟译文】`+原文，眉题 日本語）+ 简体中文 1 段共存；切回中文命中缓存 0 请求 |
| 最终缓存（重置统计时点，重置后保留） | 17 段：第 1 章简体中文 8 段 + 第 2 章简体中文 8 段 + 第 1 章日本語 1 段；重置统计后仍为 17 段 |
| 最终截图 HUD | `reader-translation.png`：`00:13`、458 词/分钟、103 词、眉题 `AI 译文 · 简体中文 · mock-translator`；`mobile-reader.png`：`00:11`、407 词/分钟、78 词（第 2 章 `【模拟译文】`） |

### 3.3 导入格式

| 夹具 | 解析结果 | 验证点 |
| --- | --- | --- |
| `导入测试-中文随笔.txt` | 2 章 / 190 字 / 角标 TXT | 打开阅读、目录 2 章切章；`<b>这不是加粗</b>` 与 `<img src=x onerror=alert(1)>` 按纯文本显示，DOM 中无对应元素 |
| `笔记样例.md` | 1 章「山间笔记」/ 124 字 / 角标 MD | 标题、加粗（strong×2）、引用、列表项×2、小节 heading×2 正常渲染 |
| `灯下小书.epub`（JSZip 构造的最小 EPUB3） | 2 章 / 163 字 / 角标 EPUB | mimetype + `META-INF/container.xml` + OPF + nav 目录 + spine 两章；目录标题「第一章 灯下」「第二章 归途」与章节标题一致、作者「测试作者」、两章正文可读、目录可切章 |
| `损坏的书.epub` | 未入架 | 错误 toast：「未导入「损坏的书.epub」/ 未能解析该 EPUB：文件不是有效的 EPUB 压缩包」 |
| 拖放 | 合成 `DragEvent`（含 Files） | `.lib-drop` 蒙层出现（文案「松开以导入 EPUB / TXT / Markdown」），离开后消失；真实文件导入由 filechooser 覆盖 |

### 3.4 导出数据

| 入口 | 文件名 | 校验 |
| --- | --- | --- |
| `/stats` 导出数据 | `read-ing-data-20261228.json`（15,622 B） | `app: "Read I.N.G"`、version 1、sessions 10（=DB 10）、progress 2、books 3（仅元数据，无 chapters/正文）、annotations 2、含 stats；`settings.ai` 键为 `[provider, baseUrl, model, targetLanguage, customPrompt, temperature, stream, enabled]`，**无 `apiKey` 键**、无 `apiKey` 字符串；model=mock-translator、baseUrl=`http://127.0.0.1:8788/v1` |
| `/settings` 导出数据 | `read-ing-data-20261228.json`（15,622 B） | 同上；导出 JSON 全文不含旧品牌字符串 |

## 4. 口径核对（界面数字 vs IndexedDB 原始 sessions）

在 D18 时点对 `readest-db` 的 `sessions` 表独立重算并与 `/stats` 界面读取值逐项比对：

| 核对项 | IndexedDB 原始 sessions 计算 | 界面显示 | 一致性 |
| --- | --- | --- | --- |
| 今日/累计阅读时长 | Σ activeMs = 168,875 ms = 2.81 分钟（10 条会话全部为今天） | 累计阅读时长 `2 分钟`（`formatDuration` 不足 1 分钟进位显示、满 60 分钟进位小时）；今日目标环「已读 2 分钟」 | 一致 |
| 累计读完字词 | Σ wordsRead = 2,758 | `2,758 字词`；约当页数 `round(2758/300)=9` → `约 9 页` | 一致 |
| 平均阅读速度 | 2758 ÷ (168,875 / 60,000) = **979.9** → 980 字/分钟 | `980 字/分`（副文案：最佳单日 980 字/分） | 一致 |
| 今日目标环 | round(168,875 / (30×60,000) × 100) = 9.38% → **9%**；改目标 15 分钟后 round(168,875 / 900,000 × 100) = 18.76% → **19%** | `完成度 9%`（目标 30 分钟）→ 改设置后 `完成度 19%`（目标 15 分钟） | 一致 |
| 阅读天数 / 连续天数 | 本地日期集合 {2026-12-28} → 1 天；连续 1 天、最长 1 天 | `阅读天数 1 天`、`连续阅读 1 天 · 最长 1 天` | 一致 |
| 书籍明细《慢读的艺术》 | 6 条：Σ 101,116 ms、Σ 2,094 字；速度 2094 ÷ (101116/60000) = 1242.5 → 1,243 | 累计时长 `1 分钟`、读完字词 `2,094`、平均速度 `1,243 字/分`、阅读次数 `6 次` | 一致 |
| 书籍明细 The Lantern Library | 4 条：Σ 67,759 ms、Σ 664 词；速度 664 ÷ (67759/60000) = 587.9 → 588 | `1 分钟`、`664`、`588 字/分`、`4 次` | 一致 |
| HUD 速度（B6 抽样） | 落库 session：1075 ÷ (33,505/60,000) = **1925 字/分**；HUD 显示 `1897 字/分钟`（按实时 activeMs≈34.0s 计算 1075 ÷ (34.0/60) = 1897，期望区间 1843–1897 命中） | `1897 字/分钟`、时钟 `00:34`、tip「本次新读完 1075 字词」 | 一致（差值来自 HUD 实时值与 4s 节流落库快照时差） |

## 5. 截图清单（全部来自 Read I.N.G 最终构建 + 本轮真实数据）

目录：`docs/screenshots/`。桌面 1440×1000（`stats.png`、`settings-ai.png` 为全页长图），移动 390×844。截图时均已等待字体加载、关闭 toast，无骨架/加载态。

| 文件 | 尺寸 | 内容说明 |
| --- | --- | --- |
| `library.png` | 1440×1000 | 带真实阅读进度后的书库首屏：`Read I.N.G` 侧栏、继续阅读 Hero（The Lantern Library 第 2 章 · 21% · 已读 664 词）、今日脉搏（2 分钟 / 980 字/分 / 1 天 / 0 本）、书架计数（全部 3 · 在读 2 · 未读 1） |
| `reader.png` | 1440×1000 | 《慢读的艺术》第 4 章「重读的勇气」纸感主题正文 + HUD（`阅读中 00:14 · 4364 字/分钟`，重置统计后真实阅读 10.5s 的会话，1024 字） |
| `reader-dark.png` | 1440×1000 | 夜间主题（`#15171A`）同章节正文 + HUD（最终数据） |
| `reader-translation.png` | 1440×1000 | *The Lantern Library* 第 1 章 *The Lamp on the Quay*：原文 + 内联中文译文卡（眉题「AI 译文 · 简体中文 · mock-translator」，译文由本地 mock 提供，首章为内置自然中文）+ HUD（`00:13 · 458 词/分钟`） |
| `stats.png` | 1440×2610（fullPage） | 有数据的完整阅读报告：今日目标环 9%（30 分钟目标）、平均速度 980 字/分、累计 2 分钟、2,758 字词 / 约 9 页、1 天；速度趋势面积图、每日时长柱状图、时段分布（深夜）、12 周热力图（今日高亮）、书籍明细 2 本、最近 10 条真实会话；侧栏底部 `Read I.N.G v1.0.0` |
| `settings-ai.png` | 1440×2839（fullPage） | 设置页全页：AI 面板「已配置」（custom、`http://127.0.0.1:8788/v1`、mock-translator、简体中文、流式/启用开、Key 空）、阅读与统计（目标 30 / 空闲 30 秒——拍摄于 D19 时点，之后 D20 改为 15/45）、数据管理、关于 `Read I.N.G` 与快捷键小抄（含 音量下/音量上 → 下一页/上一页） |
| `reader-notes.png` | 1440×1000 | 笔记与书签抽屉（全部 3：书签 / 笔记「慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。」/ 划线）+ 背景划线高亮与笔记卡 |
| `library-import.png` | 1440×1000 | 导入 3 个夹具后的书架（6 本）：Hero 为《灯下小书》（2 章 · 约 163 字 · EPUB 描述），下方书架区（TXT/MD/EPUB 角标） |
| `mobile-library.png` | 390×844 | 移动书库：`Read I.N.G` 顶栏、真实进度 Hero（慢读 51%）、底部 Tab 栏 |
| `mobile-reader.png` | 390×844 | 移动阅读器：*The Lantern Library* 第 2 章 *A Catalogue of Rain* 原文 + 完整内联译文卡（`AI 译文 · 简体中文 · mock-translator`，mock `【模拟译文】`）+ HUD（`阅读中 00:11 · 407 词/分钟`） |
| `mobile-stats.png` | 390×844 | 移动阅读报告（重置后再读的真实数据）：11%、今日已读 1 分钟、目标 15 分钟、连续 1 天、今日 2 次阅读、底部 Tab 栏 |

> 说明：`reader-translation.png` 与 `mobile-reader.png` 中的译文由本地 mock 服务生成（首章为内置中文译文，其余段落带 `【模拟译文】` 前缀），不是真实模型输出；其余所有时长、字词、速度、图表、会话均为本轮真实浏览器交互产生。`library-import.png` 在最终全流程运行后使用同一最终 profile 的既有真实数据重新导入同一组夹具补拍（原因：夹具 EPUB 描述文案需与新品牌一致，脚本已同步更新，下一次完整运行会直接产出该图）。

## 6. 缺陷列表

### 6.1 未解决的产品缺陷

**无。** 在最终 Read I.N.G 构建上，E2E 25/25 步骤、234/234 断言通过，无未预期 console error / pageerror / 失败请求 / Recharts 警告。

### 6.2 已修复（本轮 QA 期间）

- 无产品代码修复。本轮发现的所有失败经最小复现确认均为 **E2E 脚本自身的选择器/断言/时序问题**，已修脚本并连续两次完整运行全绿（详见 §7）。

### 6.3 观察项 / 设计口径说明（非缺陷，不需要修复）

1. **音量键与手动暂停**：自动暂停（空闲超阈值）状态下派发 `readest:volume-key` 会翻页并恢复计时（「暂停状态下事件使计时恢复」在自动暂停场景实测通过）；**手动暂停**（用户显式点击 HUD 或按 P）状态下音量键仍可翻页，但计时保持暂停，不会自动解除显式暂停，需用户点击继续/按 P。若产品期望「手动暂停也被音量键解除」，需要 Lead 确认口径（当前实现更符合“显式暂停由用户主动继续”的直觉）。
2. **整章翻译完成瞬间不渲染 `N / N`**：任务完成时进度条立即卸载，最后一个可见进度为 `(N-1) / N`（或并发跳号），最终结果通过 DB 段数、面板「本章已有 N 段译文」与完成 toast 确认。
3. **单日数据时 Recharts 柱状图只渲染 1 根非空柱**：Recharts 3 对 0 值不绘制柱体；7/14/30 天总量相同（数据均在当天），范围切换体现在两张趋势图 X 轴起止刻度变化。
4. **E22 键盘**：合同（design-spec 5.2 与设置页小抄）绑定 Space / Shift+Space / j / k / ← / → / [ / ] / b / p / t / Esc；未绑定原生 `PageDown` 键（B6 真实阅读使用滚轮；键盘步骤验证了 Space/j/k 等 3 个以上快捷键）。
5. **设备/真机范围**：Android 原生侧音量键 → `readest:volume-key` 事件桥接、APK 重建（`Read-ING-Android-v1.0.0.apk`）与真机安装验证不在浏览器 QA 范围；本项目 `tests/tracker-paging.test.ts`（18 用例）已覆盖音量键翻页纯逻辑，浏览器端已按合同事件实测，原生桥接与真机按键需由 Android Agent / Lead 在 APK 重建后验证。
6. **AI 错误卡片**中 `mock-401` 的原始 detail（`Mock: invalid API key or unauthorized`）未展示，仅展示中文 401 说明；属可读性取舍，不影响功能。

## 7. E2E 脚本调试记录（均为测试脚本问题，已修复，不涉及产品代码）

| 现象（调试阶段） | 根因 | 脚本修复 |
| --- | --- | --- |
| 旧构建首次试跑：打开书卡失败 | hover 时 `.book-card-overlay` 覆盖封面链接（属正常交互设计） | 改为点击卡片标题链接进入阅读 |
| B5 初始排版断言失败 | 断言把 `chapter.blocks` 数组当数量比较；首段文本长度阈值为整章长度；主题背景在 220ms 过渡中读取 | 改为 `.blocks.length`、整章文本长度 >800、主题点击后等待 700ms 再读背景色 |
| B6 HUD 速度与持久化 session 差值超阈 | HUD 时钟只显示到秒（±1s 截断） | 用时钟区间 `[ms, ms+999]` 计算期望速度区间 |
| C13/C14 抛 `Cannot set properties of undefined` | `data.translation` 未初始化 | 初始化 `data.translation = {}` |
| C14 进度末值、取消后失败 | 完成时进度条立即卸载（无 `N/N` 帧）；取消触发的 `ERR_ABORTED` 未列入预期 | 进度断言改为递增且末值 ≥ N-1；对 C14 `ERR_ABORTED` 加放行规则 |
| C17 截图前 HUD 速度为 `--` | C13 真实阅读把第 1 章读满（585/585 词），重读不重复计导致 sessionWords=0 | C13 滚动到约 50% 即停，保留未读前沿；C17 从恢复位置继续读产生新词 |
| D18 指标卡读出空字符串 / 柱数=1 / 热力图 78 格 / 范围图例相同 | `metric-card--speed` 类名不存在（类名是配色 tone）；Recharts 3 只为非零值渲染柱且坐标轴文字在 `.recharts-xAxis-tick-labels`；今日周一，84 格中今日之后 6 格留空；单日数据下 7/14/30 合计相同 | 按中文标签定位指标卡；用 `recharts-bar-rectangles > g` 与 `.recharts-xAxis-tick-labels text`；热力图按 `84 - 今日之后天数` 计算真实格数；范围断言改为 X 轴首末刻度与 `aria-pressed/is-active` |
| D20 抛 `issues is not defined` | `page.evaluate` 内引用了 Node 端变量 | 将 Recharts 警告判断移出浏览器上下文，并修正空态指标选择器 |
| E22 点击笔记按钮被顶栏/正文拦截 | 目标段落贴近视口上缘、hover 过渡中点击不稳定 | 选择完整位于顶栏与 HUD 之间的段落并等待 180ms 过渡结束 |
| E22b 手动暂停检查 `scrollTop 990→0` | 鼠标停在顶栏按钮上导致滚轮未作用在阅读容器，暂停时实际位于章末，next 触发切章 | 滚轮操作前 `mouse.move(700, 480)` 回到正文区域 |
| `library-import.png` 英雄区描述含旧品牌字样 | 夹具 EPUB 的 `dc:description` 写了旧品牌词 | 夹具描述改为 `Read I.N.G` 并用最终 profile 补拍该截图 |
| `library.png` 缺失 | 脚本只拍了导入态与移动书库 | 在 D18 进入报告前补拍带真实进度与今日脉搏的书库首屏（含在最终脚本中） |

## 8. 未覆盖项与已知限制

- **Android 原生桥接与真机**：音量键物理按键 → 原生事件 → WebView 派发 `readest:volume-key` 的链路、APK 构建（`Read-ING-Android-v1.0.0.apk` 将由 Lead 在本报告通过后重建）与真机安装/WebView 差异未在浏览器 QA 中覆盖；浏览器端已按合同事件完整模拟验证。
- **真实外部 AI 服务**：仅使用本地 mock（OpenAI 兼容、SSE 流式）；真实第三方接口的 CORS、限流与长文本行为未验证（由 `tests/core-ai.test.ts` 单测覆盖错误映射）。
- **Service Worker / 离线**：E2E 使用 `serviceWorkers: 'block'` 避免缓存干扰；SW 注册、缓存、离线回退与原生壳不注册 SW 由 `npm run pwa:verify` 单独验证（39/39 通过，缓存名 `read-ing-shell-v1.0.0`）。
- **30s / 45s 空闲自动暂停**：本轮均真实等待验证（非跳过）；总耗时较长（完整 E2E ≈ 5 分 45 秒），属预期。
- **真实拖放导入**：拖放蒙层用合成 `DragEvent`（含 Files）验证出现/消失；真实文件导入由 `filechooser` 覆盖（覆盖 TXT/MD/EPUB/损坏文件）。
- **数据口径边界**：v1 仅支持无 DRM 重排 EPUB、UTF-8/UTF-16 TXT、Markdown；不支持 PDF/固定版式/加密书；数据保存在当前浏览器 IndexedDB，导出 JSON 不含 API Key、正文与译文；阅读速度为“新读完字词 ÷ 活跃分钟”的近似量化口径。
- **环境相关**：E2E 依赖系统 Edge 路径（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）与本机 `.tools\node`；预览/mock 端口被占用时脚本会自动回退到 4183/8798 并在 `results.json` 中记录实际地址。

## 9. 交付物路径

- E2E 脚本：`scripts/e2e.mjs`（`npm.cmd run e2e`；测试夹具在运行时生成到 `%TEMP%\opencode\qa-e2e\fixtures`，不提交仓库）
- 最终截图：`docs/screenshots/`（11 张，见 §5）
- 报告：`docs/qa-report.md`（本文件）
- 运行产物（临时目录，不提交）：`%TEMP%\opencode\qa-e2e\results.json`、`export-stats.json`、`export-settings.json`、`stdout.log`、`pwa-verify.log`
- 未改动任何产品代码（`src/**`、`public/**`、`android/**`、`release/**` 等）；`package.json` 仅新增 `"e2e": "node scripts/e2e.mjs"`。
