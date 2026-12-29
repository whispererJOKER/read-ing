# Read I.N.G · QA 与端到端验收报告（v1.0.2 最终交付版）

> 结论：**v1.0.2 最终构建全链路通过**。`npm test`（12 文件 / **232** 项）、`npm run typecheck`、`npm run build`、`npm run pwa:verify`（**39/39**）、v1.0.2 AI 定向回归（**8/8 步 / 53/53 断言**）与完整 E2E（**28/28 步 / 283/283 断言**）全部 PASS；E2E 未预期的 console error / pageerror / 失败请求 / Recharts 警告均为 **0**。本轮未发现需要修复的产品缺陷：v1.0.2 源码（CEFR 标准词表阈值语义单词透镜、GBK/GB18030 TXT 自动识别、设置页新文案与版本号）在最终构建上全部通过验收；调试中出现的失败均为测试脚本适配问题（已修脚本，见 §8）。
>
> **版本与品牌说明**：本报告与 `docs/screenshots/` 中 13 张截图全部来自 **Read I.N.G v1.0.2** 最终构建（`dist` 重建于 2026-12-29 08:07:35 +08:00）与本轮真实交互数据。界面字标、空态、关于页、设置页、PWA manifest/index、导出 JSON 的 `app` 字段与导出文件名（`read-ing-data-YYYYMMDD.json`）均为 **Read I.N.G**，可见版本号三处（侧栏 `Read I.N.G v1.0.2 · 读懂每一页`、设置页关于区徽章 `v1.0.2` 与页脚 `Read I.N.G v1.0.2`）均为 **v1.0.2**。仅以下技术标识为兼容沿用旧名：包名/applicationId `com.readest.reader`、IndexedDB 库名 `readest-db`、音量键事件 `readest:volume-key`、原生浮层标记 `data-readest-overlay`、本地签名证书 DN 中的 `Readest`。旧构建截图已全部清空重拍，不作为交付物保留。

---

## 1. 环境与构建信息

| 项目 | 值 |
| --- | --- |
| 验收日期 | 2026-12-29（+08:00）。单测 08:07:06（5.92s）；构建 08:07:35（8.12s）；AI 定向回归 `ranAt 2026-12-29T00:08:50Z`（08:08:50，26.8s）；完整 E2E **08:17:00 – 08:24:18**（`ranAt 2026-12-29T00:24:18Z`，439.5s）；PWA 复验约 08:29 |
| 操作系统 | Windows，`win32 x64` |
| 浏览器 | 系统 Microsoft Edge **159.0.4402.78**（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），`headless: true`，`chromium.launchPersistentContext` |
| Node | v22.14.0（`.tools\node` 便携版，`npm.cmd` / `npx.cmd`） |
| 生产预览 | `http://127.0.0.1:4173`（`vite preview --strictPort`，由 E2E 脚本自动启动/关闭） |
| Mock AI | `http://127.0.0.1:8788/v1`（`scripts/mock-ai-server.mjs`，模型 `mock-translator`，由 E2E 脚本自动启动/关闭） |
| 最终构建 | `npm.cmd run build`（`tsc --noEmit && vite build`）8.12s 成功；`dist/index.html` mtime **2026-12-29T00:07:35.214Z**（= 08:07:35 +08:00）；`dist/` 递归文件数 **337**；`dist/index.html` SHA-256 `f2cbf609e97bdb5e1fed751910bd260c9b8cbe0f738dd3b8afd3842418d9350a`；入口 `dist/assets/index-Cf-qnJ_Z.js`（3,312,837 B，含标准 CEFR 词表数据）与 `dist/assets/index-DyVHkCGm.css`（591,860 B）；仓库无 git |
| 版本 | `package.json` / `package-lock.json` = **1.0.2**；界面版本号三处 v1.0.2（A1 / D20 / E21 / AI 定向步 8 均已断言） |
| E2E 脚本 | `scripts/e2e.mjs`（`package.json` 含 `"e2e": "node scripts/e2e.mjs"`）——v1.0.2 适配后 **28 步 / 283 断言** |
| AI 定向回归脚本 | `scripts/qa-v101-ai-config.mjs`（文件名保留；v1.0.2 版本断言已更新，原文提取排除 ruby/rt 后 **53/53**） |
| 干净 profile | 每次运行删除并重建 `%TEMP%\opencode\qa-e2e\profile-main`；`serviceWorkers: 'block'`（SW 由 `pwa:verify` 单独验证）；桌面 1440×1000，移动 390×844（`isMobile: true, hasTouch: true`，同一 profile 延续真实数据） |
| 新增文档 | `THIRD_PARTY_NOTICES.md`（CEFR-J / Octanove / WordMaster 署名与许可说明，1,989 B）、`docs/readest-parity-plan.md`（7,259 B）已存在；README 由 Lead 更新 |
| 产物 | 截图 `docs/screenshots/*.png`（13 张）；E2E 断言明细 `%TEMP%\opencode\qa-e2e\results.json`；AI 定向明细 `%TEMP%\opencode\qa-v101\results.json` 与 `evidence-*.png`；导出校验副本 `export-stats.json` / `export-settings.json` |

## 2. 测试命令与结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm.cmd test` | **PASS** | **12 个测试文件 / 232 个用例**全部通过（5.92s）。较 v1.0.1 的 229 项新增 3 项：TXT 解码（含 GBK/GB18030 中文 TXT）与标准 CEFR 词表/阈值语义 `meetsWordLensLevel` 等覆盖（`core-parsers.test.ts`、`core-word-lens.test.ts`、`tracker-wordlens.test.ts` 等） |
| `npm.cmd run typecheck` | **PASS** | `tsc --noEmit` 退出码 0 |
| `npm.cmd run build` | **PASS** | 8.12s 完成；重建后的 `dist` 即本轮 E2E / PWA / AI 定向所用构建（`env.distIndexMtime = 2026-12-29T00:07:35.214Z`） |
| `npm.cmd run pwa:verify`（对 4183 临时 preview，最终 dist） | **PASS 39/39** | manifest 名称/短名/描述/图标/主题色、SW 注册与激活、缓存 `read-ing-shell-v1.0.0`、入口 JS/CSS 预缓存（`/assets/index-Cf-qnJ_Z.js`、`/assets/index-DyVHkCGm.css`）、23 个运行时静态资源、离线导航回退、原生壳不注册 SW、无未捕获错误；校验后已停止 preview，4183 端口释放 |
| `node scripts/qa-v101-ai-config.mjs` | **PASS 8/8 步 / 53/53 断言** | 耗时 26.8s；未预期 console/page/network 错误 0（仅 403/400 模拟阶段 3 条预期错误放行） |
| `node scripts/e2e.mjs`（`npm.cmd run e2e`） | **PASS 28/28 步 / 283/283 断言** | 耗时 **439.5s**（7 分 19.5 秒）；未预期 console/page/network = **0**；故意触发并放行的预期错误 **6** 条（见 §2.2）；Recharts 警告 **0**；对本地 mock 的 AI 请求 **30** 次 |

复现（每次 shell 先加入便携 Node 路径）：

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
cd D:\AI\app\reading
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
node scripts/qa-v101-ai-config.mjs   # 自启/自停 preview 与 mock，输出到 %TEMP%\opencode\qa-v101\
node scripts/e2e.mjs                 # 自启/自停 preview(4173) 与 mock(8788)，全新 profile，输出 docs/screenshots 与 %TEMP%\opencode\qa-e2e\results.json
```

E2E 可选参数：`--base-url=` / `--mock-url=`（复用已启动服务）、`--read-seconds=32`、`--no-screenshots`、`--stop-after=<步骤ID>`、`--skip-mobile`、`--keep-temp`。

### 2.1 E2E 步骤表（28 步，按脚本执行顺序）

| 步骤 | 内容 | 结果（断言） | 耗时 | 关键实测数值 |
| --- | --- | --- | --- | --- |
| A1 | 全新 profile 书库：3 本示例书、封面、0 数据、品牌 v1.0.2 | PASS 12/12 | 0.6s | 3 本示例书（慢读的艺术 / The Lantern Library / 纸上星空），sessions/progress/annotations/translations 全 0，标题 `Read I.N.G · 读懂每一页`、侧栏 `Read I.N.G v1.0.2`，无旧品牌可见文本 |
| A2 | 搜索、筛选（全部/在读/未读/已读完）、排序、空态 | PASS 9/9 | 2.1s | 搜索 Lantern → 1 本；无结果空态可读；筛选计数与空态正确；按书名/最近添加/最近阅读排序正确 |
| A3 | 导入夹具（UTF-8 TXT/MD/EPUB）、HTML 转义为纯文本、损坏文件提示、拖放蒙层、删除确认 | PASS 23/23 | 9.9s | TXT 2 章 190 字、MD 1 章 124 字、EPUB 2 章 163 字（第一章 灯下 / 第二章 归途）；`<b>`/`<img onerror>` 按纯文本显示（boldEls=0 imgEls=0）；损坏 EPUB toast 可读；取消删除保留 6 本、确认后 5 本并同步 DB（UTF-8 TXT 回归通过） |
| **A3b** | **v1.0.2 TXT 编码验收（GBK/GB18030）**：导入真实 GBK 字节 `gbk旧信.txt` → 成功 toast、书架出现并带 TXT 角标、点击封面中心进入阅读器、章节标题/正文为正确中文（非乱码/非问号）、目录 2 章可切章；随后删除恢复状态 | **PASS 4/4** | 5.0s | toast「导入成功 / 《gbk旧信》已加入书架」（无 alert）；书架 6 本；DB：format=txt、language=zh、2 章「第一章 旧信 / 第二章 归航」、13 字；正文「雨落在码头上。」「她找到了那封信。」；封面中心点击进入阅读器，lang=zh/zh-CN；目录 `01 第一章 旧信 6 字 正在阅读` / `02 第二章 归航 7 字`，切到第二章标题与正文正确；随后删除回到 5 本 |
| A4 | 删除全部书籍 → 空书架 → 恢复示例书 | PASS 8/8 | 9.1s | 空态含「欢迎来到 Read I.N.G」；恢复后 3 本 builtin=true |
| B-prep | /settings 空闲阈值设 30s 并刷新持久化 | PASS 1/1 | 2.3s | 90 → 30，刷新后仍 30，DB=30 |
| B5 | 书架封面中心点击进入阅读器 + 无底部计时 HUD + 首章排版 + 目录切章 + Aa 抽屉 8 字体/字重/字间距/段间距/缩进/对齐 + 刷新持久化 | PASS 26/26 | 14.0s | 封面中心命中链接 → `#/read/sample-slow-reading`；无 `.reading-hud`/暂停按钮；8 字体；默认 paper/serif/19px/1.9/400/0/1.25/缩进关/两端对齐/720px；改 sepia/kai/21px/600/0.06em/2.0/1.8em/缩进开/700px 后刷新全部保持；恢复默认再刷新保持 |
| B6 | 真实阅读 32s：滚轮人类节奏，IndexedDB sessions/progress 产生真实 activeMs / wordsRead / wpm | PASS 10/10 | 33.1s | 17 次滚轮 / 32.2s，scrollTop 0→1034/1034；落库 session `activeMs=33,513ms`、`wordsRead=1075/1075`、wpm=**1925 字/分钟**；中途 15.0s 探针 activeMs=12,014 → 最终 33,513；totalWordsRead=1075=各章之和=session，percent=17.44% |
| B7 | 空闲 30s 自动暂停：session.activeMs 冻结在空闲截止点；滚动一次自动恢复 | PASS 6/6 | 46.0s | 基线 38,013ms → 自动暂停后 64,157ms（Δ**26.1s**；墙钟 34.0s，差值 7.9s≈4s 额外等待+基线落库延迟）；冻结 3s 后仍 64,157ms；滚动恢复后 68,856ms（+4.7s） |
| B8 | 滚动到章节中部刷新：回到同一章与锚点，无虚假字数增量 | PASS 4/4 | 6.0s | 参考段落回到视口相近位置，totalWordsRead 保持 1075→1075→1075；新会话 activeMs>0、wordsRead=0 |
| B9 | 划线、笔记、书签：内联显示、刷新持久化、抽屉跳转、删除书签 | PASS 10/10 | 10.5s | 划线、笔记「慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。」、书签三类并存；刷新保留；笔记跳转回到第 1 章；删除书签后 DB 仅剩 note+highlight |
| B10 | 切到第 3 章续读累计；回到第 1 章回看不重复计 | PASS 7/7 | 24.6s | 跳第 3 章不计第 2 章（total 1075→1075）；第 3 章 chapterWords[2]=1019/1019、total 1075→**2094**、percent 17.44%→33.97%；同一 session wordsRead 0→1019、activeMs 3299→12,444；回看滚动 1052→152，total 2094→2094、sessionWords 1019→1019 |
| C11 | 未配置 AI 点段落翻译 → 配置弹层不报错；无效 Base URL 测试连接可读错误 | PASS 5/5 | 1.6s | 弹层「连接你的 AI 翻译」+ 内嵌面板（未配置），无译文/无报错；`http://127.0.0.1:59999/v1` → 「连接失败 无法连接到 AI 服务：请检查 Base URL 与网络连接，并确认该接口允许浏览器跨域访问（CORS）。」，页面不崩溃（1 条预期失败已放行） |
| C12 | /settings 配置 mock AI（custom / 127.0.0.1:8788/v1 / 空 Key / mock-translator / 简体中文 / 流式）：测试连接成功、保存、刷新持久化 | PASS 6/6 | 1.6s | 初始「未配置」；localhost 允许 Key 留空；测试连接「连接成功 15 ms · 模型 mock-translator」；保存后「已配置」；刷新后字段与 DB 一致，Key 为空且输入框 password |
| **C12b** | **/settings 英语阅读卡片（v1.0.2）**：新说明/规则提示条/署名脚注；位于 AI 与阅读统计之间；6 个 CEFR 选项默认 B1+透镜开；切 A1/C2/B1 立即持久化并 toast；方向键循环；关闭透镜刷新保持；恢复开启并重拍 `settings-english.png` | **PASS 10/10** | 7.2s | 卡片顺序 set-ai → **set-english** → set-reading → set-about；说明含「内置离线 CEFR 词表（CEFR-J / Octanove，约 8,800 词，含音标、中文释义与例句）」；提示条「单词透镜按当前等级及以上标注：选 B1 会标注 B1–C2 词汇（包括较生僻的进阶词），等级越低标注越密，C2 只标 C2。」；脚注「词表数据来源：CEFR-J / Octanove / WordMaster（详见 THIRD_PARTY_NOTICES.md）；离线运行，不调用 AI 或网络。」；6 个 `data-english-level-option`（a1..c2），默认 b1 选中，徽章「B1 · 单词透镜已开启」；DB b1/true；A1/C2 toast、aria-checked、徽章同步；radiogroup C2→ArrowRight→A1；关闭透镜徽章「B1 · 单词透镜已关闭」，刷新保持；重新开启刷新后 b1/true |
| C13 | The Lantern Library：真实阅读一小段，再对首段触发翻译（mock 流式），译文内联显示并写缓存，刷新后缓存仍在且不发请求 | PASS 12/12 | 15.1s | 英文书默认 lang=en / justify / hyphens=auto；单词透镜默认 B1 阈值（B1 及以上）：首章 43 处/33 词（含 B1/B2/C1/C2 词），全部含中文 rt、role=button、tabindex=0、aria-label；真实阅读 8.5s：activeMs=8512ms、wordsRead=326/585、wpm=2298 词/分钟、scrollTop 780/1348；首段翻译 1 请求、流式采样 10 次/8 个递增片段（18→158 字）、骨架与忙碌态可见；158 字自然中文；眉题「AI 译文 · 简体中文 · mock-translator」；缓存 key `sample-lantern-library:0:简体中文:0`；刷新后新请求 0 |
| C14 | 整章翻译（进度/持久化）、隐藏/显示、清除本章、取消进行中任务 | PASS 11/11 | 8.5s | 可翻译 8 段，已有 1 段 → 候选 7；进度 `0/7→1/7→2/7→3/7→4/7→5/7→6/7`（完成即卸载，无 N/N 帧）；toast「整章翻译完成，共 7 段」，DB=8、DOM=8、请求=7；隐藏 DOM=0 缓存 8；显示恢复 8；清除后 DB=0 请求 +0；取消「已停止翻译：完成 0 / 8 段，已完成内容已保留。」，1.7s 后 DB 0→0、DOM 0→0，停止按钮消失（2 条预期 ERR_ABORTED 放行） |
| C15 | mock-401 错误卡片 → 恢复 mock-translator 重试成功 | PASS 5/5 | 4.0s | 错误卡片「翻译失败 认证失败（401）：API Key 无效、已过期或未正确填写，请检查密钥。重试」；不落库、不崩溃；恢复后重试成功 158 字，缓存 model=mock-translator（1 条 401 预期错误放行） |
| C16 | 切换目标语言 日本語：不复用中文译文，按语言分别缓存；切回简体中文命中缓存不再请求 | PASS 4/4 | 5.6s | 日本語 1 段（`【模拟译文】The lantern…`，眉题 `AI 译文 · 日本語`）；DB 简体中文 1 + 日本語 1 共存；切回简体中文直接命中缓存，新增请求 0 |
| C17 | 整章翻译补齐中文缓存；刷新后 AI 配置、译文缓存、showTranslations 保持（无新请求）；截取 `reader-translation.png`；随后翻译第 2 章并真实阅读，为移动端保留未读前沿 | PASS 6/6 | 40.7s | 第 1 章简体中文 8/8；showTranslations=false 刷新：DOM 0、缓存 8、偏好 false、请求 0；true 刷新：DOM 8、眉题简体中文、请求 0；截图前新会话 activeMs=12,512ms、wordsRead=103、wpm=494 词/分钟；译文卡 563–782px、顶栏底 63px（1440×1000）；第 2 章（index 1，A Catalogue of Rain）整章翻译 8/8（`【模拟译文】`），真实阅读后同会话 activeMs 15,501→28,855ms、wordsRead 103→**266**（Δ163），scrollTop 1530/3821（保留未读前沿） |
| **C18** | **单词透镜与英文排版（v1.0.2 阈值语义）**：默认 justify/hyphens auto；默认 B1 标注 > 25 处（实际 43 处/33 词）且含 C1/C2 生僻词（irreplaceable →「C2 词汇」）；A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2 嵌套且处数递减（A1 220 处、C2 1 处）；徽章显示词自身级别；浮层（词/音标/级别/中文释义/例句）点击/切换/外部/Esc/滚动/抽屉关闭；关闭透镜 0 ruby 刷新保持；重拍 `reader-word-lens.png` | **PASS 16/16** | 48.0s | 默认 B1：43 处/33 词，含 irreplaceable；点击首词 `upper` → 浮层 `role=dialog`、音标 `/ˈʌpər/`、徽章「B1 词汇」、`adj.上面的；较高的`、例句完整，浮层完整位于视口内（440,337–776,500）；点击另一 ruby 切换为 `invitation`（「B1 词汇」）；外部/Esc/滚动/开抽屉关闭均正常；Enter/Space 打开、Esc 关闭；正文划线正常（ruby 43/43 不变）；`reader-word-lens.png`：默认 B1 下点击 `irreplaceable` → 浮层徽章「C2 词汇」（rect 844,419–1180,625），无 HUD/toast。第 1 章各档：A1 220 处/151 词、A2 80/61、B1 43/33、B2 11/10、C1 2/2、C2 1/1（irreplaceable）；严格嵌套 + 处数严格递减；独有词抽样徽章：A1 ago/ask→「A1 词汇」、A2 after/all→「A2 词汇」、B1 aboard/brass→「B1 词汇」、B2 coastline/draft→「B2 词汇」、C1 slanting→「C1 词汇」、C2 irreplaceable→「C2 词汇」；默认 B1 下点 irreplaceable →「C2 词汇」；切回 B1 词集与初始一致（33 词/43 处）；关闭透镜 0 ruby（8 段正文完整、justify、lang=en）、刷新仍 0；重新开启恢复 43/43、b1/true；结束时位于第 2 章章首（61 个 ruby、justify、scrollTop 0、chapterWords[1]=313 < 686） |
| D18 | /stats：今日目标环、平均速度、累计时长、字词、天数/连续、速度趋势、每日时长、时段、热力图、书籍明细、最近记录；7/14/30 天切换；`library.png`、`stats.png` | PASS 20/20 | 7.0s | **19 条真实 sessions**（慢读 6 次 / Lantern 13 次）；累计 **224,099ms（3.7 分钟）**、**2,925 字词**（约 10 页）、平均 **783 字/分**、今日目标环 **12%**（目标 30 分钟）、阅读 1 天/连续 1 天；4 图表 + 84 格热力图（真实 79 格，今日之后 5 格留空，今日 3.7 分钟）；《慢读的艺术》6 次 / 119,167ms / 2,094 字 / 1,054 字/分 / 34%；The Lantern Library 13 次 / 104,932ms / 831 字 / 475 字/分 / 27%；最近 10 行与 DB 逐行一致（正速度 2 行、0 值 8 行）；7/14/30 天 X 轴首刻度 12/23→12/16→11/30、末刻度 12/29；无 NaN/Infinity/undefined、无 Recharts 警告 |
| D19 | /stats 与 /settings 导出数据：捕获 download，JSON 可解析、含 sessions/progress/books，`settings.ai` 不含 apiKey；`settings-ai.png` | PASS 8/8 | 4.2s | 文件名 `read-ing-data-20261229.json`；`app: "Read I.N.G"`、version 1、sessions 19、progress 2、books 3、annotations 2、含 stats；`settings.ai` 键 `[provider, baseUrl, model, targetLanguage, customPrompt, temperature, stream, enabled]`，**无 `apiKey` 键**、无 `apiKey` 字符串；books 仅元数据（无 chapters）；两个入口各导出一次 |
| D20 | /settings：AI 已配置；改每日目标 15 分钟 + 空闲 45 秒并持久化；报告目标同步；快捷键小抄（含音量键、无暂停/P 行）；重置统计仅清 sessions；最终真实阅读与 `reader.png` / `reader-dark.png` | PASS 17/17 | 24.4s | 小抄 6 项（音量下/音量上 → 下一页/上一页（Android App 阅读器内）、←→/[]、Space/Shift+Space、B、T、Esc），无暂停/继续计时与 P 行；关于区 `关于 Read I.N.G` / `v1.0.2` / 页脚 `Read I.N.G v1.0.2`；导出 JSON 全文无旧品牌；改 15 分/45 秒显示「有未保存的更改」→ 保存刷新保持；报告目标环 12%→**25%**（期望 25%）；重置取消 sessions 仍 19，确认后 sessions=0，保留 books 3/3、progress 2/2、annotations 2/2、translations 17/17；空态 `--`/`0 分钟`/`0字词`/`0天`/`完成度 0%`、3 图表空态、重置按钮禁用、无 Recharts 警告；随后第 4 章「重读的勇气」真实阅读 11.6s：新会话 activeMs=**12,967ms**、wordsRead=**1024**、wpm=4738 字/分钟；切夜间 `rgb(21,23,26)` 后恢复纸感 |
| E22 | 键盘可用性：焦点样式、Space/j/k、p 不再触发暂停、t AI 面板、b 书签、←/→ 与 [ ] 换章、目录打开时不切章、Esc、输入框聚焦不误触发、Esc 取消笔记 | PASS 12/12 | 9.5s | Tab 焦点 `outline: solid 2px rgb(185,85,47)`；Space 0→850；j/k 850→902→482；按 p 后 scrollTop/章节不变、无计时/暂停控件或 toast；t 面板可开/可 Esc 关；b 0→1→0；章节 3→4→3→4→3；目录打开时 ←/→ 章节不变；textarea 输入 `p b [ ] Space 不会被当成快捷键` 完整保留、未换章/加书签/滚动；Esc 取消编辑不保存 |
| E22b | 手机音量键翻页（`readest:volume-key` 事件）：next/prev 滚动、章末/章顶切章且不误计字数、TOC/AI 弹层不翻页、自动暂停后事件翻页并恢复计时（IndexedDB 验证） | PASS 14/14 | 74.5s | next 0→850（0.85 视口）；prev 850→0；章末 next 3 次 → 第 4→5 章顶部（totalWordsRead 3118→3118）；章顶 prev → 第 5→4 章底部（scrollTop 902/902，字数 3118→3118→3118）；目录/AI 弹层打开时 next/prev 不翻页、不切章、不误计；静置 45s 自动暂停：activeMs 42,634→**84,733ms（Δ42.1s）**，墙钟 49s 中 6.9s 未计入；冻结 2.5s 仍 84,733；自动暂停时派发 next 翻页 160→902 并恢复计时 84,733→**89,067ms（+4.3s）**；非法/缺失 direction 安全忽略、0 报错 |
| E23 | 全流程未预期 console error / pageerror / 失败请求 / Recharts 警告汇总 | PASS 2/2 | 0.0s | 未预期=**0**；放行预期 6 条；Recharts 警告=**0**；其它 warning 仅 `serviceWorkers: 'block'` 的 SW 注册拦截提示 |
| E21 | 移动端 390×844（isMobile+hasTouch）：书库 / 阅读器（缓存译文、无底部计时控件、单词透镜浮层、AI 面板）/ 报告 / 设置无横向溢出、顶部不裁切；截取 3 张移动截图 | PASS 15/15 | 20.3s | 书库/阅读器/报告/设置 `scrollWidth=390`；底部 Tab 显示、侧栏隐藏；书库进度「已读 51% | 已读 27% | 未开始」；阅读器译文 8 段、单词透镜 **61 个 ruby**（第 2 章 B1 及以上）、lang=en/justify/hyphens=auto、无 HUD（pauseBtns=[]）；点按 ruby「stairwell」→ 浮层位于 390×844 内（12,293–348,456）、徽章「B2 词汇」、音标 `/ˈsterwel/`、释义 `n.楼梯井，楼梯间` 与例句完整，点关闭后消失；触摸滑动 8 次后新会话 activeMs=**12,501ms**、wordsRead=**181**、wpm=869 词/分钟；`mobile-reader.png` 取景：第 2 章完整译文卡 354–830px + **7 个**可见 ruby 同屏；AI 面板底部弹层 0–390×471–844；移动报告 12%、690 字/分、1,205 字词、2 次阅读、3 个图表；移动设置 badge 已配置、目标 15/空闲 45、小抄 6 项含音量键且无 P/暂停行、版本 **v1.0.2** |

**断言合计：283 项 = 上表 28 行断言数之和（12+9+23+4+8+1+26+10+6+4+10+7+5+6+10+12+11+5+4+6+16+20+8+17+12+14+2+15）。**

### 2.2 控制台与网络异常

- **未预期** console error / pageerror / requestfailed / HTTP≥400：**0**。
- **故意触发并在对应阶段放行**（共 6 条）：
  - C11：`POST http://127.0.0.1:59999/v1/chat/completions` → `net::ERR_CONNECTION_REFUSED` + 浏览器资源加载 error（无效 Base URL 可读错误）。
  - C14：取消整章任务 `AbortController.abort()` → 2 条 `net::ERR_ABORTED`。
  - C15：模型 `mock-401` → `HTTP 401` + 浏览器资源加载 error。
- **Recharts 宽高/尺寸警告**：0；其它 warning 仅 Playwright `serviceWorkers: 'block'` 导致的 SW 注册拦截提示。
- **AI 请求计数**：完整 E2E 对本地 mock 共 30 次；AI 定向回归（独立 profile）另有 Command Code 拦截请求，不计入 E2E 的 30 次。

### 2.3 v1.0.2 AI 定向回归（`scripts/qa-v101-ai-config.mjs`）

最终构建上 **8/8 步 / 53/53 断言 PASS**（26.8s；隔离 profile，preview 4173 + mock 8788；Command Code 请求由 Playwright 网络拦截应答，不访问外网）。v1.0.2 仅更新版本断言为 `v1.0.2`（界面三处版本）；并对步 4「译文 = 【Command Code 模拟译文】+ 原文」的原文片段提取排除单词透镜 `rt` 释义后通过。

| 步 | 覆盖 | 断言 | 关键结果 |
| --- | --- | --- | --- |
| 1 | 设置页 AI 面板：Command Code 预设、Base URL、6 个推荐模型 chips、GOAT 与 Claude 提示、先填 Key 再切预设不清空 | 7 | 服务商 10 个（含 `commandcode` 与自定义）；Base URL `https://api.commandcode.ai/provider/v1`；默认模型 `deepseek/deepseek-v4-flash`；预填 Key 切换后保留；6 个 chips 不含 Claude；GOAT/Pro/Max/Team 与 Claude 仅支持 Anthropic（`/v1/messages`）提示 |
| 2 | dirty 回退回归：自定义 + Command Code URL/Key/模型/额外要求 → 修改每日目标并保存偏好 → AI 字段保持 → 保存设置 → 刷新仍在 | 10 | 保存阅读偏好后 Base URL/Key/模型/额外要求/繁體中文 均未回退；store 每日目标更新为 20 且未保存 AI 配置未提前写入；保存设置后全部写入、刷新保持、徽章「已配置」；二次 dirty 保护有效 |
| 3 | 测试连接（网络拦截）：URL 精确 / POST / Bearer Key / `CommandCode-Session-Id` 合法可打印 ASCII ≤256 / body.model / 成功显示 | 6 | 1 个 POST 无 OPTIONS；`https://api.commandcode.ai/provider/v1/chat/completions`；`Authorization: Bearer …`；`CommandCode-Session-Id: read-ing-…`（45 字符）；body `{model, messages:[ping], max_tokens:8, temperature:0, stream:false}`；UI「连接成功 12 ms · 模型 deepseek/deepseek-v4-flash」 |
| 4 | 阅读器翻译（拦截）：译文显示并写缓存、请求带 Session-Id 且与测试连接不同、刷新命中缓存 | 8 | 译文 `【Command Code 模拟译文】+ 原文`（原文片段提取排除 ruby/rt）；眉题「AI 译文 · 繁體中文 · deepseek/deepseek-v4-flash」；stream=true、带 Bearer 与新的 45 字符 Session-Id；缓存 key `sample-lantern-library:0:繁體中文:0`；刷新后请求 +0 |
| 5 | 错误映射（拦截）：403 `upgrade_required` 中文套餐提示；400 `session_id_required` 中文提示 | 6 | 403：「Command Code 当前套餐不支持 Provider API（403 upgrade_required）：需要 GOAT / Pro / Max / Team 或按量付费，Go 套餐仅限 Command Code 内使用。」；不落库、不崩溃；400：「缺少会话 ID（400 session_id_required）：Command Code 需要 CommandCode-Session-Id 请求头，请更新到最新版本后重试。」 |
| 6 | 其他域名对照：配置本地 mock（127.0.0.1:8788）翻译，请求不带 `CommandCode-Session-Id` | 5 | 本地 mock 翻译成功；发往 127.0.0.1:8788 的请求头仅 content-type、无 `commandcode-session-id`；对照期间 Command Code 域名 0 请求；无 Key 不伪造 Authorization |
| 7 | 未配置 AI：阅读器内配置弹层输入 Command Code URL/Key/模型，测试连接后字段不丢失，保存后自动继续翻译 | 9 | 弹层选 Command Code 自动带出 URL/默认模型；填 Key 与 `deepseek/deepseek-v4.1-flash`；测试连接成功后字段不丢失；保存后自动继续翻译并显示译文、写 store；弹层测试 / 弹层翻译 / 403 / 翻译等每次请求各自生成独立 45 字符 Session-Id |
| 8 | 版本号 v1.0.2 与全局异常汇总 | 2 | 关于区 `v1.0.2`、页脚 `Read I.N.G v1.0.2`、侧栏 `Read I.N.G v1.0.2 · 读懂每一页`、标题 `Read I.N.G · 读懂每一页`；pageErrors=0、其它失败请求/console error=0，403/400 预期错误 3/3 放行 |

### 2.4 构建与 APK

- **Web 构建**：最终 `dist/` 于 2026-12-29 08:07:35 +08:00 生成，337 个文件；`dist/index.html` SHA-256 `f2cbf609…d9350a`；PWA 39/39、E2E 28/28、AI 定向 53/53 全部基于该最终构建。
- **v1.0.2 APK（Android Agent 重建校验）**：`release/Read-ING-Android-v1.0.2.apk`，**39,102,636 字节（37.29 MB）**，SHA-256 `d8e36f0062ce307dc2d70cfb1069cd8b1939de1537899b66b0e6acf769d352a2`（与 `.apk.sha256` 一致）；versionCode 3 / versionName 1.0.2 / label `Read I.N.G` / package `com.readest.reader`；Release 签名 v1+v2 通过；APK 内前端与最终 `dist/`（337 文件，index 哈希 `f2cbf609…d9350a`）**337/337 逐文件一致**；启动图/图标 50/50 像素一致；PWA 39/39；Gradle `BUILD SUCCESSFUL in 41s`；完整记录见 `release/verify-apk.txt`。较 v1.0.1 增大 0.67 MB（主要来自 8,276 词离线 CEFR 词表）。历史 v1.0.0 / v1.0.1 APK 仍保留在 `release/`。本机无 Android 设备/模拟器，未做真机安装验证。

## 3. v1.0.2 变更与根因

| 变更 | 根因 / 说明 | 验收覆盖 |
| --- | --- | --- |
| **标准 CEFR 词表升级** | 旧内置词典仅 216 词，A1/A2 覆盖不足、很多生僻词未标注。v1.0.2 引入 `src/lib/wordLensData.json` 标准 CEFR 词表（WordMaster / CEFR-J / Octanove，**8219 词**）+ `src/lib/wordLensCurated.ts` 手工补充合并为 **8276 词**（A1 861 / A2 1143 / B1 2072 / B2 2392 / C1 924 / C2 884；含别名映射共 **8632 键**）；`lensGloss` 控制简短释义 **≤24 字符**；每条含音标、中文释义与例句（缺失时回退手写补充） | `npm test`（`core-word-lens.test.ts` 等 232 项）；E2E C13/C18/E21（ruby 数量、释义为中文、浮层字段完整） |
| **阈值语义 `meetsWordLensLevel(entryLevel, selected)`** | 旧语义为「精确当前等级、各级互斥」，选 B1 只标 B1 词导致进阶/生僻词缺失；新语义为「**当前等级及以上**」：`entryRank >= selectedRank`，`findLensWords` / `annotateEnglishHtml`（wordLensDom）全部改为阈值过滤。因此 **A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2**，等级越低标注越密（A1 标注全部，C2 只标 C2）；词典条目仍各属唯一级别，浮层徽章显示词自身级别（如 B1 词「B1 词汇」、C2 词「C2 词汇」） | E2E C18（第 1 章六档处数 220/80/43/11/2/1，严格嵌套、独有词徽章、irreplaceable→「C2 词汇」、A1 显著大于 B1、C2 仅 1 处）；C12b 选项与持久化；E21 移动端 61 个 ruby 与浮层「B2 词汇」 |
| **TXT 编码自动识别 `decodeTextBuffer`** | 用户反馈 TXT 打不开：部分中文 TXT 为 GBK/GB18030（或 Big5/UTF-16）而非 UTF-8，严格 UTF-8 解码失败。新解码顺序：**UTF-16 LE/BE BOM → 严格 UTF-8 → 严格 GB18030（含 GBK/GB2312）→ 严格 Big5 → 宽松 UTF-8**；新增 GBK 字节 TXT 单测（`tests/core-parsers.test.ts`） | `npm test`（GBK/GB18030 TXT 解析单测）；E2E **A3b**（真实 GBK 字节文件导入→解析→封面点击→阅读→切章，4/4）；A3 UTF-8 TXT 回归通过 |
| **设置页「英语阅读」文案更新** | 说明改为「内置离线 CEFR 词表（CEFR-J / Octanove，约 8,800 词，含音标、中文释义与例句）…」；新增规则提示条「单词透镜按**当前等级及以上**标注：选 B1 会标注 B1–C2 词汇（包括较生僻的进阶词），等级越低标注越密，C2 只标 C2。」；脚注署名「词表数据来源：CEFR-J / Octanove / WordMaster（详见 THIRD_PARTY_NOTICES.md）；离线运行，不调用 AI 或网络。」；6 个等级卡片与开关布局保持 | E2E C12b（新说明/提示条/脚注逐项断言 + 10/10）；`settings-english.png` 重拍；`THIRD_PARTY_NOTICES.md` 已新增 |
| **版本号升至 v1.0.2** | `package.json` / `package-lock.json` = 1.0.2；界面三处版本：侧栏 `Read I.N.G v1.0.2 · 读懂每一页`、设置页关于区 `v1.0.2` 与页脚 `Read I.N.G v1.0.2` | E2E A1 / D20 / E21 断言 v1.0.2；AI 定向步 8 断言三处 v1.0.2 |
| **v1.0.1 既有能力保持**（本轮回归全部通过） | Command Code 预设 + `CommandCode-Session-Id` + 错误映射、AI 表单 `dirtyRef` 回退修复、书架封面中心点击、移除底部计时 HUD/暂停按钮/`p` 快捷键/小抄 P 行、8 字体与字重/字间距/段间距/首行缩进/对齐扩展、英文两端对齐+自动断词、设置页英语阅读卡片、品牌与 v1.0.1 文案 | AI 定向 8/8 53/53；E2E B5/B6–B10/C12b/C13–C18/D18–D20/E22/E22b/E21 全绿 |

## 4. CEFR 词表与阈值覆盖

### 4.1 词表分级统计（8276 词 + 8632 键含别名）

| CEFR 级别 | 标准词表 `wordLensData.json` | 手工补充净新增（`wordLensCurated.ts`） | 合并后词数 | The Lantern Library 五章阈值覆盖（选定该级别时全书命中词数） |
| --- | --- | --- | --- | --- |
| A1 | 861 | 0 | **861** | **453** |
| A2 | 1142 | 1 | **1143** | **226** |
| B1 | 2066 | 6 | **2072** | **138** |
| B2 | 2378 | 14 | **2392** | **56** |
| C1 | 905 | 19 | **924** | **17** |
| C2 | 867 | 17 | **884** | **8** |
| **合计** | **8219** | **57** | **8276** | — |

- 说明：标准词表 8219 行与手工词条按单词合并（同词保留标准级别，手写补充音标/例句/别名）；净新增 57 词使总数为 8276；合并后别名映射共 8632 键（`WORD_LENS_MAP`）。`lensGloss` 输出 ≤24 字符的简短中文释义（取前 1–2 个义项）。
- *The Lantern Library* 阈值覆盖（全书 5 章、3,090 词）：选 A1 命中 453 词（含全部级别），逐级递减至 C2 仅 8 词；与「当前等级及以上」语义一致。

### 4.2 第 1 章阈值实测（C18，*The Lamp on the Quay*，桌面 1440×1000）

| 选定级别 | ruby 处数 / 唯一词 | 本级独有词（更高一级未包含） | 独有词抽样浮层徽章 | 备注 |
| --- | --- | --- | --- | --- |
| A1 | 220 / 151 | 90 | ago、ask →「A1 词汇」 | 显著多于 B1（约 5.1 倍） |
| A2 | 80 / 61 | 28 | after、all →「A2 词汇」 | A2 集为 A1 集真子集 |
| **B1（默认）** | **43 / 33** | 23 | aboard、brass →「B1 词汇」 | 包含 B2/C1/C2 词：B2 coastline/draft →「B2 词汇」、C1 slanting →「C1 词汇」、C2 irreplaceable →「C2 词汇」；默认 B1 词集示例：aboard, brass, burning, candle, coastline, draft, entirely, fade, floorboard, found, harbor, hook, hop, invitation, irreplaceable, landing, lean, ledger, lift, more, narrow, quay, rare, satchel, seawater, settle, slanting, staircase, tide, tiredness, upper, valuable, warning |
| B2 | 11 / 10 | 8 | coastline、draft →「B2 词汇」 | — |
| C1 | 2 / 2（slanting + irreplaceable） | 1 | slanting →「C1 词汇」 | — |
| C2 | 1 / 1（irreplaceable） | 1 | irreplaceable →「C2 词汇」 | C2 只标 C2，整章仅 1 处 |

- 嵌套验证：`sets[a1] ⊃ sets[a2] ⊃ sets[b1] ⊃ sets[b2] ⊃ sets[c1] ⊃ sets[c2]`（严格真子集），处数 220 > 80 > 43 > 11 > 2 > 1 严格递减；默认 B1 档收集结果与最初默认 B1 完全一致（33 词 / 43 处）。
- 浮层字段：默认首词 `upper` → 音标 `/ˈʌpər/`、徽章「B1 词汇」、释义 `adj.上面的；较高的`、英文例句 + 中文例句，`role=dialog`、`aria-label="单词透镜"`、`data-word="upper"`，视口内 440,337–776,500；打开时点击另一 ruby 切换为 `invitation`（「B1 词汇」、`n.邀请；请柬`）；外部点击/Esc/滚动/开抽屉关闭均通过；键盘 Enter/Space 打开、Esc 关闭；开启透镜时英文段落划线正常（43/43 ruby 不变）。
- 截图取景：`reader-word-lens.png` 在默认 B1 下定位并点击 `irreplaceable`，浮层徽章「C2 词汇」（rect 844,419–1180,625，1440×1000 视口内），正文可见 B1 阈值下的密集 ruby 标注（含 tidal tables、rare books、harbor、pilot、coast、aboard、valuable、irreplaceable 等），无底部 HUD/toast。
- 关闭透镜：英文书 0 个 ruby，正文 8 段完整（proseLen=3062、lang=en、justify）；刷新后仍 0；重新开启恢复 43/43、`englishLevel=b1`、`wordLensEnabled=true`。
- 移动端（E21，第 2 章 *A Catalogue of Rain*）：默认 B1 阈值渲染 **61 个** ruby；点按 `stairwell` → 浮层「B2 词汇」、`/ˈsterwel/`、`n.楼梯井，楼梯间`、例句 `The stairwell smelled of salt and old paper.`，位于 390×844 内（12,293–348,456），点关闭按钮后移除。

## 5. 真实数据摘要（本轮 E2E 实测，来自 IndexedDB 与界面读取）

> 数据全部由本轮真实浏览器交互产生：阅读时长来自阅读器真实计时（滚轮/触摸滑动 + 等待，空闲 30s/45s 自动暂停实测），字数来自真实滚动前沿；译文由本地 mock（`mock-translator`）提供（第 1 章前 5 段为内置自然中文译文，其余为 `【模拟译文】` + 原文/英文原文），未注入任何会话或速度。自动化滚轮/触摸推进很快，因此部分会话速度偏高（如 4738 字/分钟），但均严格等于 `wordsRead ÷ (activeMs / 60000)`，与界面口径一致。

### 5.1 场景时间线

| 阶段 | 书 / 章节 | 实测 |
| --- | --- | --- |
| B6 首次真实阅读 | 《慢读的艺术》第 1 章《把注意力放回句子》 | 17 次滚轮 / 32.2s；activeMs=33,513ms、wordsRead=1075/1075、wpm=**1925 字/分钟**；totalWordsRead=1075、percent=17.44% |
| B7 空闲自动暂停（30s） | 同上 | 自动暂停结算 activeMs 38,013→64,157ms（Δ26.1s，墙钟 34.0s）；冻结 3s 不变；滚动恢复 →68,856ms（+4.7s） |
| B10 第 3 章续读 | 《慢读的艺术》第 3 章 | chapterWords[2]=1019/1019；total 1075→**2094**（33.97%）；同一 session wordsRead 0→1019、activeMs 3299→12,444；回看不重复计（2094→2094） |
| C13 英文书首读 | The Lantern Library 第 1 章 *The Lamp on the Quay* | 3 次滚轮 / 8.5s；activeMs=8512ms、wordsRead=326/585、wpm=2298 词/分钟；scrollTop 780/1348 |
| C17 截图前阅读 | 同第 1 章 | 新会话 activeMs=12,512ms、wordsRead=103、wpm=494 词/分钟（`reader-translation.png` 数据） |
| C17 第 2 章阅读 | 第 2 章 *A Catalogue of Rain* | 整章译文 8/8；同会话 activeMs 15,501→28,855ms、wordsRead 103→266（Δ163）、wpm 553 词/分钟；scrollTop 1530/3821 |
| D18 统计时点（`stats.png` / `library.png`） | 两本书 | **19 条 sessions**（《慢读的艺术》6 条 / 119,167ms / 2,094 字；The Lantern Library 13 条 / 104,932ms / 831 字）；今日/累计 **224,099ms（3 分钟）**、**2,925 字词**（约 10 页）、平均 **783 字/分**、阅读 1 天 / 连续 1 天；今日目标 30 分 → **12%**；改目标 15 分后 → **25%** |
| D20 重置统计 | 清空 sessions | 19→0；保留 books 3、progress 2、annotations 2、translations 17；空态 0 / `--` / 0 字 / 0 天 / 完成度 0%，无 Recharts 警告 |
| D20 重置后最终阅读（`reader.png` / `reader-dark.png`） | 《慢读的艺术》第 4 章《重读的勇气》 | 真实阅读 11.6s：新会话 activeMs=**12,967ms**、wordsRead=**1024**、wpm=**4738 字/分钟** |
| E22b 音量键测试（不计字） | 《慢读的艺术》第 4/5 章 | 自动暂停 45s：activeMs 42,634→84,733ms（Δ42.1s），冻结 2.5s 不变；事件翻页后 →89,067ms（+4.3s）；翻页/切章不误计字数（3118→3118） |
| E21 移动端续读（`mobile-reader.png`） | The Lantern Library 第 2 章 | 触摸滑动 8 次后新会话 activeMs=**12,501ms**、wordsRead=**181**、wpm=**869 词/分钟**；第 2 章渲染 61 个 B1 及以上 ruby |
| E21 移动端报告（`mobile-stats.png`） | 重置后再读 | 目标环 **12%**（今日已读 1 分钟 / 目标 15 分钟）、平均 **690 字/分**、累计 **1,205 字词**、共 2 次阅读、3 个图表 |

> 状态说明：`stats.png` / `library.png` / `settings-ai.png` 拍摄于 D18/D19 时点（重置统计前的 19 条 sessions 状态，数据最丰富）；`reader.png` / `reader-dark.png` 拍摄于 D20 重置后；`mobile-*.png` 拍摄于 E21（重置后最终真实数据）。所有截图均为真实状态，不含注入数据。

### 5.2 TXT 编码验收（A3b，v1.0.2 新增）

| 项目 | 实测 |
| --- | --- |
| 夹具 | `gbk旧信.txt`：真实 GBK 字节（与 `tests/core-parsers.test.ts` 相同样本，非 UTF-8 合法字节；严格 UTF-8 解码会抛错） |
| 导入 | 经页面 filechooser 导入：toast「导入成功 / 《gbk旧信》已加入书架」，无错误 alert；书架 3→6 本（含《gbk旧信》），TXT 角标 |
| 解析（DB） | format=txt、language=zh、2 章「第一章 旧信」「第二章 归航」、13 字；正文「雨落在码头上。」「她找到了那封信。」；无替换符 � / 问号乱码 |
| 阅读器 | 点击封面中心进入阅读器：首章标题「第一章 旧信」、正文「雨落在码头上。」，`lang=zh` / 章 `zh-CN`；无乱码/无问号 |
| 目录切章 | `01 第一章 旧信 6 字 正在阅读`、`02 第二章 归航 7 字`；切到第二章标题「第二章 归航」、正文「她找到了那封信。」 |
| UTF-8 回归 | A3 中 UTF-8 TXT（2 章 190 字）导入/打开/HTML 转义/切章继续通过 |
| 收尾 | 验证后删除《gbk旧信》，书架恢复 5 本供 A4 使用 |

### 5.3 导入格式（A3）

| 夹具 | 解析结果 | 验证点 |
| --- | --- | --- |
| `导入测试-中文随笔.txt`（UTF-8） | 2 章 / 190 字 / 角标 TXT | 打开阅读、目录 2 章切章；`<b>这不是加粗</b>` 与 `<img src=x onerror=alert(1)>` 按纯文本显示，DOM 无对应元素 |
| `笔记样例.md` | 1 章「山间笔记」/ 124 字 / 角标 MD | 标题、加粗（strong×2）、引用、列表项×2、小节 heading×2 正常渲染 |
| `灯下小书.epub`（JSZip 构造的最小 EPUB3） | 2 章 / 163 字 / 角标 EPUB | mimetype + container.xml + OPF + nav 目录 + spine 两章；目录「第一章 灯下」「第二章 归途」、作者「测试作者」、正文可读、切章正常；`library-import.png` 中 Hero 展示该书 |
| `损坏的书.epub` | 未入架 | toast「未导入「损坏的书.epub」/ 未能解析该 EPUB：文件不是有效的 EPUB 压缩包」 |
| 拖放 | 合成 `DragEvent`（含 Files） | `.lib-drop` 蒙层出现（「松开以导入 EPUB / TXT / Markdown」），离开后消失；真实文件导入由 filechooser 覆盖 |

### 5.4 AI 翻译与缓存（本地 mock，E2E 内）

| 项目 | 实测值 |
| --- | --- |
| 配置 | provider=custom、baseUrl=`http://127.0.0.1:8788/v1`、apiKey=`""`、model=`mock-translator`、targetLanguage=`简体中文`、stream=true、enabled=true；测试连接「连接成功 15 ms · 模型 mock-translator」 |
| 单段流式（第 1 章 block 0） | 1 次请求；10 次采样 / 8 个递增片段（18→158 字）；最终 158 字自然中文（含「马罗比」「提灯」）；缓存 key `sample-lantern-library:0:简体中文:0`；刷新后 0 新请求 |
| 整章翻译（第 1 章） | 可翻译 8 段，跳过已有 1 段，请求 7 段；进度 `0/7→1/7→2/7→3/7→4/7→5/7→6/7`；toast「整章翻译完成，共 7 段」；DB 8、DOM 8；隐藏/显示缓存不变（DOM 0↔8）；清除后 DB 0、请求 +0；取消完成 0/8、DB/DOM 不变 |
| 错误与重试 | mock-401 → 中文错误卡片（401 说明）；恢复 mock-translator 重试成功（158 字，缓存 model=mock-translator） |
| 多语言缓存 | 日本語 1 段（`【模拟译文】`+原文，眉题 日本語）+ 简体中文 1 段共存；切回中文命中缓存 0 请求 |
| 最终缓存（重置统计时点，重置后保留） | **17 段**：第 1 章简体中文 8 + 第 2 章简体中文 8 + 第 1 章日本語 1；重置统计后仍 17 段 |
| 截图对应译文 | `reader-translation.png` 首章前 5 段为 mock 内置自然中文；`reader-word-lens.png`、`mobile-reader.png` 中带 `【模拟译文】` 的段落为 mock 模拟译文（`mobile-reader.png` 回显英文原文），仅用于验证译文卡片渲染 |
| Command Code 定向回归 | 见 §2.3（8/8 步、53/53 断言；Command Code 请求由 Playwright 网络拦截模拟，不访问外网） |

### 5.5 导出数据（D19）

| 入口 | 文件名 | 校验 |
| --- | --- | --- |
| `/stats` 导出数据 | `read-ing-data-20261229.json`（21,695 B） | `app: "Read I.N.G"`、version 1、sessions 19（=DB 19）、progress 2、books 3（仅元数据，无 chapters/正文）、annotations 2、含 stats；`settings.ai` 键 `[provider, baseUrl, model, targetLanguage, customPrompt, temperature, stream, enabled]`，**无 `apiKey` 键**、无 `apiKey` 字符串；model=mock-translator、baseUrl=`http://127.0.0.1:8788/v1`；导出时间 `2026-12-29T00:22:02Z` |
| `/settings` 导出数据 | `read-ing-data-20261229.json`（21,695 B） | 同上（导出时间 `2026-12-29T00:22:04Z`）；导出 JSON 全文无旧品牌字符串；两次导出均为同一真实 DB 快照（19 sessions） |

### 5.6 口径核对（界面数字 vs IndexedDB 原始 sessions）

在 D18 时点对 `readest-db` 的 `sessions` 表独立重算并与 `/stats` 界面逐项比对：

| 核对项 | IndexedDB 原始 sessions 计算 | 界面显示 | 一致性 |
| --- | --- | --- | --- |
| 今日/累计阅读时长 | Σ activeMs = 224,099 ms = 3.73 分钟（19 条会话全部为今天） | 累计阅读时长 `3 分钟`；目标环「已读 3 分钟」 | 一致 |
| 累计读完字词 | Σ wordsRead = 2,925 | `2,925 字词`；约当页数 `round(2925/300)=10` → `约 10 页` | 一致 |
| 平均阅读速度 | 2925 ÷ (224,099 / 60,000) = **783.1** → 783 | `783 字/分`（副文案：最佳单日 783 字/分） | 一致 |
| 今日目标环 | round(224,099 / (30×60,000) × 100) = 12.45% → **12%**；改目标 15 分钟后 round(224,099 / 900,000 × 100) = 24.90% → **25%** | `完成度 12%`（目标 30 分钟）→ 改设置后 `完成度 25%`（目标 15 分钟） | 一致 |
| 阅读天数 / 连续天数 | 本地日期集合 {2026-12-29} → 1 天；连续 1 天、最长 1 天 | `阅读天数 1 天`、`连续阅读 1 天 · 最长 1 天` | 一致 |
| 书籍明细《慢读的艺术》 | 6 条：Σ 119,167ms、Σ 2,094 字；速度 2094 ÷ (119,167/60,000) = 1054.3 → 1,054 | 累计时长 `1 分钟`、读完字词 `2,094`、平均速度 `1,054 字/分`、`6 次`、进度 34% | 一致 |
| 书籍明细 The Lantern Library | 13 条：Σ 104,932ms、Σ 831 字；速度 831 ÷ (104,932/60,000) = 475.2 → 475 | `1 分钟`、`831`、`475 字/分`、`13 次`、进度 27% | 一致 |
| 热力图今日 | 今日分钟 = 224,099/60,000 = 3.73 → `data-minutes=3.7`；84 格中今日之后 5 格留空 → 79 个真实格 | 今日高亮格 3.7 分钟；真实格 79/79；摘要「近 12 周阅读 1 天 · 累计 3 分钟」 | 一致 |
| 最近阅读记录 | DB 最新 10 条会话（含 0 字词/`--` 行与 2 行正速度）逐行核对 | 10 行、倒序、书名/字词/时长/速度一致，不一致=[] | 一致 |
| 会话速度（B6） | 1075 ÷ (33,513/60,000) = 1924.6 → **1925 字/分钟** | B6 断言直接读 IndexedDB session 重算得 1,925 字/分钟（与 `sessionWpm` 一致） | 一致 |
| 移动端报告（E21） | 重置后真实会话：1024 + 181 = **1,205 字词**；目标 15 分钟；今日已读 1 分钟 → 12% | `12%`、`690 字/分`、`1,205 字词`、共 2 次阅读、3 个图表 | 一致（由同一 IndexedDB 重算） |

## 6. 截图清单（13 张，全部来自 v1.0.2 最终构建 + 本轮真实数据）

目录：`docs/screenshots/`。桌面 1440×1000（`stats.png` 与 `settings-ai.png` 为全页长图，`settings-english.png` 为卡片元素截图 980×558），移动 390×844。截图前均等待字体加载、关闭 toast、无骨架/加载态。

| 文件 | 尺寸 | 内容说明 |
| --- | --- | --- |
| `library.png` | 1440×1000 | 带真实阅读进度的书库首屏（D18 时点，19 sessions 状态）：`Read I.N.G` 侧栏、继续阅读 Hero（The Lantern Library 第 2 章 · 27% · 已读 831 词 / 约 3,090 词）、今日脉搏（3 分钟 / 783 字/分 / 1 天 / 0 本）、书架计数（全部 3 · 在读 2 · 未读 1），侧栏底部 `Read I.N.G v1.0.2 · 读懂每一页` |
| `library-import.png` | 1440×1000 | 导入 3 个夹具后的书架（6 本）：Hero 为《灯下小书》（2 章 · 约 163 字 · EPUB 描述），书架区含 TXT/MD/EPUB 角标；拍摄于 A3 时点 |
| `reader.png` | 1440×1000 | 《慢读的艺术》第 4 章「重读的勇气」纸感主题正文（重置统计后真实阅读 11.6s、1024 字的最终会话），无底部计时 HUD/暂停按钮，两端对齐排版 |
| `reader-dark.png` | 1440×1000 | 夜间主题（`#15171A`）同章节正文，无底部 HUD |
| `reader-translation.png` | 1440×1000 | *The Lantern Library* 第 1 章 *The Lamp on the Quay*：英文原文 + B1 阈值单词透镜 ruby（upper/tide/warning/invitation/quay/hop/harbor/candle/draft/satchel/seawater/floorboards 等）+ 内联中文译文卡（眉题「AI 译文 · 简体中文 · mock-translator」，译文由本地 mock 提供，首章前 5 段为内置自然中文）+ 两端对齐；无 HUD |
| `reader-word-lens.png` | 1440×1000 | 同章节默认 B1 阈值下：正文密集 ruby（43 处，含 B2/C1/C2 进阶与生僻词）+ 点击 `irreplaceable` 打开的词典浮层：单词 irreplaceable、音标、**徽章「C2 词汇」**、释义「adj. 不可替代的，独一无二的」、英文例句与中文翻译（「人们寻找的书，只是无可替代。」）；浮层完整位于视口内（844,419–1180,625），无 HUD/toast |
| `reader-notes.png` | 1440×1000 | 《慢读的艺术》笔记与书签抽屉（书签 / 笔记「慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。」/ 划线）+ 背景划线高亮与笔记卡 |
| `stats.png` | 1440×2610（fullPage） | 有数据的完整阅读报告（D18 时点）：今日目标环 12%（30 分钟目标）、平均 783 字/分、累计 3 分钟、2,925 字词 / 约 10 页、1 天；速度趋势面积图、每日时长柱状图、时段分布（清晨 3.7 分钟）、12 周热力图（今日高亮）、书籍明细 2 本（慢读 6 次 / 2,094 / 1,054 / 34%；Lantern 13 次 / 831 / 475 / 27%）、最近 10 条真实会话；侧栏 `Read I.N.G v1.0.2` |
| `settings-english.png` | 980×558（元素截图） | 设置页「英语阅读」卡片（v1.0.2 新文案）：标题 + 徽章「B1 · 单词透镜已开启」、说明「内置离线 CEFR 词表（CEFR-J / Octanove，约 8,800 词，含音标、中文释义与例句）…」、6 个等级卡片（**B1 已选**）、规则提示条「单词透镜按当前等级及以上标注：选 B1 会标注 B1–C2 词汇（包括较生僻的进阶词），等级越低标注越密，C2 只标 C2。」、显示单词透镜开关（已开启）、脚注「词表数据来源：CEFR-J / Octanove / WordMaster（详见 THIRD_PARTY_NOTICES.md）；离线运行，不调用 AI 或网络。」 |
| `settings-ai.png` | 1440×3414（fullPage） | 设置页全页（D19 时点）：AI 面板「已配置」（10 个服务商含 Command Code、custom、`http://127.0.0.1:8788/v1`、mock-translator、简体中文、流式/启用开、Key 空）、v1.0.2 英语阅读卡片（B1 已选、透镜开、新文案与署名）、阅读与统计（目标 30 / 空闲 30 秒——拍摄于 D20 改为 15/45 之前）、数据管理、关于 `Read I.N.G v1.0.2` 与快捷键小抄（6 项，含音量键、无暂停/P 行） |
| `mobile-library.png` | 390×844 | 移动书库：`Read I.N.G` 顶栏、真实进度 Hero（慢读 51%、Lantern 27%）、底部 Tab 栏（书库/阅读报告/设置） |
| `mobile-reader.png` | 390×844 | 移动阅读器：*The Lantern Library* 第 2 章 *A Catalogue of Rain* 原文 + 61 个 B1 及以上单词透镜 ruby（如蜡烛/栏杆/登陆/港口，庇护/模糊/墨水等）+ 完整内联译文卡（眉题「AI 译文 · 简体中文 · mock-translator」，mock `【模拟译文】`）+ 两端对齐，无底部 HUD；取景同屏含完整译文卡与 7 个可见 ruby |
| `mobile-stats.png` | 390×844 | 移动阅读报告（重置后再读的真实数据）：12%、今日已读 1 分钟 / 目标 15 分钟、连续 1 天、今日 2 次阅读、690 字/分、1,205 字词、底部 Tab 栏 |

> 说明：`reader-translation.png` 首章前 5 段为 mock 内置自然中文译文，其余段落与 `reader-word-lens.png` / `mobile-reader.png` 中带 `【模拟译文】` 前缀的内容为本地 mock 的模拟译文（`mobile-reader.png` 的模拟译文回显英文原文），不是真实模型输出；其余时长、字词、速度、图表、会话、CEFR 词集、GBK TXT 导入均为本轮真实浏览器交互与真实构建产生。

## 7. 缺陷列表

### 7.1 未解决的产品缺陷

**无。** 在最终 Read I.N.G v1.0.2 构建上，E2E 28/28 步、283/283 断言通过；AI 定向 8/8 步、53/53 断言通过；`npm test` 12 文件 232 项通过；`pwa:verify` 39/39 通过；未预期 console error / pageerror / 失败请求 / Recharts 警告均为 0。

### 7.2 已修复（本轮 QA 期间）

- 无产品代码修复（QA 未修改 `src/**`、`public/**`、`android/**`、`release/**` 等产品代码）。本轮发现的测试脚本问题均为脚本适配（已修脚本）：AI 定向步 4 的原文片段被 ruby `<rt>` 释义污染、E2E 无 HUD 检查把正文 ruby 的 aria-label 误判为暂停按钮（详见 §8）。

### 7.3 观察项 / 已知设计口径（非缺陷）

1. **自动化阅读速度偏高**：B6 1925 字/分钟、D20 4738 字/分钟、移动端 869 词/分钟等来自脚本快速滚轮/触摸推进；口径严格为「新读完字词 ÷ 活跃分钟」，空闲与会话节流由真实等待验证，不影响统计公式正确性。
2. **`stats.png` 与 `mobile-stats.png` 的数据状态不同**：前者为重置统计前（19 sessions，目标 30 分钟），后者为重置后（目标 15 分钟，2 次阅读），两份均为真实状态。
3. **整章翻译完成瞬间不渲染 `N / N`**：完成时进度条立即卸载，最后可见进度为 `(N-1) / N`（或并发跳号），最终结果由 DB 段数、面板「本章已有 N 段译文」与完成 toast 确认。
4. **单日数据时 Recharts 柱状图只有 1 根非空柱**：Recharts 3 对 0 值不绘制柱体；7/14/30 天切换体现在两张趋势图 X 轴起止刻度与 `aria-pressed/is-active`，累计指标不变。
5. **ruby.word-lens 的 aria-label 为「单词：中文释义」**：如 `pause：暂停；停顿`；它属于正文内容（role=button 可点击打开词典），不是阅读计时暂停控件。E2E 的 `inspectReaderChrome` 已按 `.reader-prose` 排除后检测暂停控件。
6. **移动端报告最近记录表格**：表格最小宽度 709px 在横向滚动容器内滚动，页面整体 `scrollWidth=390`，无页面级横向溢出；属数据表在小屏的预期滚动行为。
7. **mock 译文回显**：本地 mock 对第 2 章及部分段落返回 `【模拟译文】` + 原文（如 `mobile-reader.png` 内为英文原文回显），仅用于验证流式/缓存/错误重试链路，不代表真实翻译质量。
8. **技术标识**：`com.readest.reader`、`readest-db`、`readest:volume-key`、`data-readest-overlay` 及签名证书 DN 中的 `Readest` 为兼容技术标识；界面/导出/manifest 均已是 `Read I.N.G v1.0.2`。

## 8. E2E 脚本与 AI 定向脚本调试记录（均为测试脚本问题，已修复，不涉及产品代码）

| 阶段 / 现象 | 根因 | 脚本修复 |
| --- | --- | --- |
| v1.0.2 首次 AI 定向：步 4「译文 = 【Command Code 模拟译文】+ 原文」失败（52/53），但译文预览正确 | 标准词表阈值语义使英文正文出现大量 `ruby.word-lens`，`.reader-prose.textContent` 包含 `<rt>` 中文释义，取到的原文片段与发给拦截接口的纯英文原文不一致 | 取原文片段时克隆节点并移除 `rt` 后再取 `textContent`；重跑 8/8、53/53 |
| v1.0.2 首次全量 E2E：E21 失败 2 项（无 HUD 检查 + `mobile-reader.png` 取景），C18/A3b 等 27 步通过（281/283） | 第 2 章出现单词 `pause` 的 ruby，其 `aria-label="pause：暂停；停顿"` 被 `inspectReaderChrome` 的「暂停」正则误判为暂停按钮（`pauseBtns=["pause：暂停；停顿"]`） | `pauseBtns` 过滤排除 `.reader-prose` 内的正文 ruby（正文 role=button 不是计时控件）；重跑 28/28、283/283 全绿 |
| v1.0.2 版本断言 | 版本从 v1.0.1 升至 v1.0.2 | E2E A1/D20/E21 与 AI 定向步 8 的版本断言及文案改为 v1.0.2；AI 定向日志/标题同步 |
| v1.0.2 C12b 文案 | 设置页英语阅读卡片新增说明、规则提示条、署名脚注 | `cardState` 增加 `.set-level-note`，新增对新说明/提示条/脚注的逐项断言（C12b 9→10 项）；`settings-english.png` 重拍 |
| v1.0.2 C18 阈值语义 | 旧脚本断言「词集互斥 + 徽章等于当前等级」，与「当前等级及以上」语义相反 | 重写为：默认 B1 > 25 处且含 irreplaceable；6 档收集第 1 章词集/处数验证严格嵌套与严格递减；按「本级独有词」抽样徽章（显示词自身级别）；默认 B1 下点 irreplaceable →「C2 词汇」；`reader-word-lens.png` 优先展示 irreplaceable 浮层（C18 15→16 项） |
| v1.0.2 TXT 编码验收 | 用户反馈 GBK TXT 打不开，需页面级验收 | 新增 A3b 步骤（`gbk旧信.txt` 真实 GBK 字节导入→书架→封面点击→章节标题/正文→目录切章→删除恢复；4 项断言），steps 27→28 |
| v1.0.1 阶段记录（保留作历史） | 去 HUD 改造后原脚本读取 HUD 文本失效；B5 数组长度/主题过渡读取；D18 指标卡类名/Recharts 刻度/热力格数；E22 点击被顶栏拦截；E22b 鼠标位置；CEFR 六级切换旧 3 档断言；C17 点击正文中心命中 ruby 浮层吞滚轮、E21 等译文 8s 超时 | B5–B10/D18–D20/E22/E22b/E21 改读 IndexedDB `sessions/progress`、按中文标签定位、E22b 移动鼠标；C12b/C13/C18 改为 CEFR 六级与阈值语义；C17 改点击左侧空白边距 + 兜底 Esc + 超时 16s；E21 译文等待 15s、滑动上限 22、会话轮询 20s（v1.0.2 最终构建沿用并全绿） |

## 9. 未覆盖项与已知限制

- **Android APK 与真机**：v1.0.2 最终 APK `release/Read-ING-Android-v1.0.2.apk`（39,102,636 字节，SHA-256 `d8e36f00…d352a2`）已重建并校验通过（签名 v1+v2、337/337 dist 一致、资源 50/50、PWA 39/39，详见 §2.4）。本机无 Android 设备/模拟器，未验证真机安装、音量键物理按键 → `readest:volume-key`、返回键、系统分享导出、edge-to-edge 启动图实机表现；浏览器端已按事件合同完整验证（E22b 14/14 断言），纯逻辑由 `tests/tracker-paging.test.ts` 覆盖。
- **真实外部 AI 服务**：E2E 使用本地 mock（OpenAI 兼容、SSE 流式）；Command Code 使用 Playwright 网络拦截模拟 200/403/400 与错误体。真实 Command Code / DeepSeek / OpenAI 等服务的网络可达性、套餐权限、限流、长文本与 CORS 未验证；真实模型译文质量未评估。
- **TXT 编码覆盖**：A3b 页面级实测了 GBK/GB18030 字节中文 TXT 与 UTF-8 TXT（A3）；UTF-16 LE/BE BOM 在 `tests/core-parsers.test.ts` 单测中覆盖（含 UTF-16LE BOM + ASCII 样本），Big5 分支由单测/实现覆盖但未在 E2E 中构造 Big5 页面样本；真实复杂 GB18030 四字节字符（如生僻字/emoji 扩展区）未单独构造页面样本。
- **CEFR 词表**：内置词表为 WordMaster / CEFR-J / Octanove 合并的 8276 词（非全量英语词表），未收录的词不会标注；一词多级时按词表条目的单一级别归属，浮层徽章显示该条目的级别。E2E C18 对第 1 章 6 档均收集了词集与处数并验证嵌套/递减与各档独有词徽章；全书五章阈值覆盖（453/226/138/56/17/8）来自词表对示例书的统计，未在 E2E 逐章断言。
- **Service Worker / 离线**：E2E 使用 `serviceWorkers: 'block'` 避免缓存干扰；SW 注册、缓存、离线回退与原生壳不注册 SW 由 `pwa:verify` 单独验证（最终 dist 39/39 通过，缓存名 `read-ing-shell-v1.0.0`）。
- **30s / 45s 空闲自动暂停**：均真实等待验证（B7 等待 34s、E22b 等待 49s），总耗时较长（完整 E2E 439.5s，约 7 分 20 秒），属预期。
- **真实拖放导入**：拖放蒙层用合成 `DragEvent`（含 Files）验证出现/消失；真实文件导入由 `filechooser` 覆盖（TXT/MD/EPUB/GBK TXT/损坏文件）。
- **数据口径边界**：v1 仅支持无 DRM 重排 EPUB、UTF-8/UTF-16/GBK(GB18030)/Big5 的 TXT、Markdown；不支持 PDF/固定版式/加密书；数据保存在当前浏览器 IndexedDB；导出 JSON 不含 API Key、正文与译文；阅读速度为「新读完字词 ÷ 活跃分钟」的近似量化口径。
- **环境相关**：E2E 依赖系统 Edge 路径（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）与本机 `.tools\node`；预览/mock 端口被占用时脚本会自动回退到 4183/8798 并在 `results.json` 中记录实际地址；每轮运行后已确认 4173/4183/8788/8798/4993 无残留监听进程。
- **GitHub 发布**：v1.0.2 的提交、tag、Release 与 APK 资产上传由 Lead 在 QA/APK 通过后执行（见 GitHub Releases v1.0.2）。

## 10. 交付物路径

- E2E 脚本：`scripts/e2e.mjs`（`npm.cmd run e2e`；v1.0.2 适配后 28 步 / 283 断言；夹具在运行时生成到 `%TEMP%\opencode\qa-e2e\fixtures`，不提交仓库）
- AI 定向回归脚本：`scripts/qa-v101-ai-config.mjs`（v1.0.2 版本断言 + 原文提取排除 ruby/rt；输出到 `%TEMP%\opencode\qa-v101\`）
- 最终截图：`docs/screenshots/`（**13 张**，见 §6）
- 报告：`docs/qa-report.md`（本文件，v1.0.2 最终交付版）
- 运行产物（临时目录，不提交）：`%TEMP%\opencode\qa-e2e\results.json`、`stdout.log`、`export-stats.json`、`export-settings.json`、`profile-main/*`；`%TEMP%\opencode\qa-v101\results.json`、`evidence-*.png`、`run-v102.log`
- 最终构建：`dist/`（337 文件，2026-12-29 08:07:35 +08:00 重建；`dist/index.html` SHA-256 `f2cbf609e97bdb5e1fed751910bd260c9b8cbe0f738dd3b8afd3842418d9350a`）
- 新增文档：`THIRD_PARTY_NOTICES.md`、`docs/readest-parity-plan.md`（源码冻结时已存在；README 由 Lead 更新）
- APK：`release/Read-ING-Android-v1.0.2.apk`（39,102,636 字节，SHA-256 `d8e36f0062ce307dc2d70cfb1069cd8b1939de1537899b66b0e6acf769d352a2`，校验记录 `release/verify-apk.txt`）
- 未改动任何产品代码（`src/**`、`public/**`、`android/**`、`release/**` 等）；`package.json` 保持 `"e2e": "node scripts/e2e.mjs"`。
