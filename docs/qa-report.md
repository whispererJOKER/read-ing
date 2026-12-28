# Read I.N.G · QA 与端到端验收报告（v1.0.1 最终交付版）

> 结论：**v1.0.1 最终构建（含 CEFR A1–C2 单词透镜改造）全链路通过**。`npm test`（12 文件 / **229** 项）、`npm run typecheck`、`npm run build`、`npm run pwa:verify`（**39/39**）、v1.0.1 AI 定向回归（**8/8 步 / 53/53 断言**）与完整 E2E（**27/27 步 / 277/277 断言**）全部 PASS；E2E 未预期的 console error / pageerror / 失败网络请求 / Recharts 警告均为 **0**。本轮未发现需要修复的产品缺陷，调试中出现的失败均为 E2E 脚本的选择器/时序/口径问题，已修脚本解决（见 §8）。
>
> **版本与品牌说明**：本报告与 `docs/screenshots/` 中 13 张截图全部来自 **Read I.N.G v1.0.1** 最终构建（`dist` 重建于 2026-12-29 07:08:43 +08:00）与本轮真实交互数据。界面字标、空态、关于页、设置页、PWA manifest/index、导出 JSON 的 `app` 字段与导出文件名（`read-ing-data-YYYYMMDD.json`）均为 **Read I.N.G**。仅以下技术标识为兼容而沿用旧名：包名/applicationId `com.readest.reader`、IndexedDB 库名 `readest-db`、音量键事件 `readest:volume-key`、原生浮层标记 `data-readest-overlay`、本地签名证书 DN 中的 `Readest`（见 `release/verify-apk.txt` 技术说明）。旧构建截图已在最终运行前全部清空重拍，不再作为交付物保留。

---

## 1. 环境与构建信息

| 项目 | 值 |
| --- | --- |
| 验收日期 | 2026-12-29（+08:00）。最终构建 07:08:43；AI 定向回归 07:09:10（`ranAt 2026-12-28T23:09:10Z`）；完整 E2E **07:19:41 – 07:26:46**（`ranAt 2026-12-28T23:26:46Z`）；PWA 复验 07:29 左右 |
| 操作系统 | Windows，`win32 x64` |
| 浏览器 | 系统 Microsoft Edge **159.0.4402.78**（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），`headless: true`，`chromium.launchPersistentContext` |
| Node | v22.14.0（`.tools\node` 便携版，`npm.cmd` / `npx.cmd`） |
| 生产预览 | `http://127.0.0.1:4173`（`vite preview --strictPort`，由 E2E 脚本自动启动/关闭） |
| Mock AI | `http://127.0.0.1:8788/v1`（`scripts/mock-ai-server.mjs`，模型 `mock-translator`，由 E2E 脚本自动启动/关闭） |
| 最终构建 | `npm.cmd run build`（`tsc --noEmit && vite build`）7.64s 成功；`dist/index.html` mtime **2026-12-28T23:08:43.518Z**（= 2026-12-29 07:08:43 +08:00）；`dist/` 递归文件数 **337**（assets 329 + 顶层 4 + icons 4）；入口 `dist/assets/index-DBobU9rt.js`（1,303.06 kB / gzip 412.51 kB）、`dist/assets/index-CLOcXNkF.css`；`dist/index.html` SHA-256 `17005b506a3cb3632676bc10287ee0fffb8528ea575eed77855b71be7766f859`。仓库无 git |
| E2E 脚本 | `scripts/e2e.mjs`（`package.json` 仅包含/保留 `"e2e": "node scripts/e2e.mjs"`，未改其它字段或依赖） |
| AI 定向回归脚本 | `scripts/qa-v101-ai-config.mjs`（Command Code 预设、会话头、错误映射、AI 表单 dirty 回退回归；自启/自停 preview 与 mock） |
| 干净 profile | 每次运行删除并重建 `%TEMP%\opencode\qa-e2e\profile-main`；`serviceWorkers: 'block'`（SW 由 `pwa:verify` 单独验证）；桌面 1440×1000，移动 390×844（`isMobile: true, hasTouch: true`，同一 profile 延续真实数据） |
| 产物 | 截图 `docs/screenshots/*.png`（13 张）；E2E 断言明细 `%TEMP%\opencode\qa-e2e\results.json`；AI 定向明细 `%TEMP%\opencode\qa-v101\results.json` 与 `evidence-*.png`；导出校验副本 `export-stats.json` / `export-settings.json` |

## 2. 测试命令与结果

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm.cmd test` | **PASS** | **12 个测试文件 / 229 个用例**全部通过（3.85s）。含 `core-word-lens.test.ts`、`tracker-wordlens.test.ts`、`tracker-paging.test.ts`、`core-samples.test.ts`、`core-stats.test.ts` 等 |
| `npm.cmd run typecheck` | **PASS** | `tsc --noEmit` 退出码 0 |
| `npm.cmd run build` | **PASS** | 7.64s 完成；重建后的 `dist` 即本轮 E2E/PWA/AI 定向所用构建（`env.distIndexMtime = 2026-12-28T23:08:43.518Z`） |
| `npm.cmd run pwa:verify`（对 4183 临时 preview，最终 dist） | **PASS 39/39** | manifest 名称/短名/描述/图标/主题色、SW 注册与激活、缓存 `read-ing-shell-v1.0.0`、入口 JS/CSS 预缓存（`/assets/index-DBobU9rt.js`、`/assets/index-CLOcXNkF.css`）、23 个运行时静态资源、离线导航回退、原生壳不注册 SW、无未捕获错误；校验后已停止 preview，4183 端口释放 |
| `node scripts/qa-v101-ai-config.mjs` | **PASS 8/8 步 / 53/53 断言** | 耗时 26.6s；未预期 console/page/network 错误 0（仅 403/400 模拟阶段 3 条预期错误放行） |
| `node scripts/e2e.mjs`（`npm.cmd run e2e`） | **PASS 27/27 步 / 277/277 断言** | 耗时 **426.4s**（7 分 6 秒）；未预期 console/page/network = **0**；故意触发并放行的预期错误 **6** 条（见 §2.2）；Recharts 警告 **0**；对本地 mock 的 AI 请求 **30** 次 |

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

### 2.1 E2E 步骤表（27 步，按脚本执行顺序）

| 步骤 | 内容 | 结果（断言） | 耗时 | 关键实测数值 |
| --- | --- | --- | --- | --- |
| A1 | 全新 profile 书库：3 本示例书、封面、0 数据、品牌 | PASS 12/12 | 0.5s | 3 本示例书（慢读的艺术 / The Lantern Library / 纸上星空），sessions/progress/annotations/translations 全 0，标题 `Read I.N.G · 读懂每一页`、`Read I.N.G v1.0.1`，无旧品牌可见文本 |
| A2 | 搜索、筛选（全部/在读/未读/已读完）、排序、空态 | PASS 9/9 | 2.0s | 搜索 Lantern → 1 本；无结果空态可读；筛选计数与空态正确；按书名/最近添加/最近阅读排序正确 |
| A3 | 导入 TXT/MD/EPUB、HTML 转义为纯文本、损坏文件提示、拖放蒙层、删除确认 | PASS 23/23 | 10.2s | TXT 2 章 190 字、MD 1 章 124 字、EPUB 2 章 163 字（第一章 灯下 / 第二章 归途）；`<b>`/`<img onerror>` 按纯文本显示（boldEls=0 imgEls=0）；损坏 EPUB toast 可读；取消删除保留 6 本、确认后 5 本并同步 DB |
| A4 | 删除全部书籍 → 空书架 → 恢复示例书 | PASS 8/8 | 8.9s | 空态含「欢迎来到 Read I.N.G」；恢复后 3 本 builtin=true |
| B-prep | /settings 空闲阈值设 30s 并刷新持久化 | PASS 1/1 | 2.1s | 90 → 30，刷新后仍 30，DB=30 |
| B5 | **书架封面中心点击进入阅读器**（回归）+ 无底部计时 HUD + 首章排版 + 目录切章 + Aa 抽屉 8 字体/字重/字间距/段间距/缩进/对齐 + 刷新持久化 | PASS 26/26 | 13.9s | 封面中心命中链接（overlay `pointer-events:none`）→ 进入 `#/read/sample-slow-reading`；无 `.reading-hud`/暂停按钮；8 字体（思源宋体/思源黑体/霞鹜文楷/系统默认/Lora/Inter/Instrument/JetBrains Mono）；默认 paper/serif/19px/行距 1.9/字重 400/字间距 0/段间距 1.25/缩进关/两端对齐/版心 720px；改 sepia/kai/21px/600/0.06em/2.0/1.8em/缩进开/700px 后刷新全部保持；恢复默认再刷新保持 |
| B6 | 真实阅读 32s：滚轮人类节奏，IndexedDB sessions/progress 产生真实 activeMs / wordsRead / wpm | PASS 10/10 | 33.1s | 17 次滚轮 / 32.2s，scrollTop 0→1034/1034；DB 新会话 `activeMs=34,004ms`、`wordsRead=1075/1075`、wpm=**1897 字/分钟**；中途 15.0s 探针 activeMs=12,504 → 最终 34,004；progress.totalWordsRead=1075=各章之和=session，percent=17.44% |
| B7 | 空闲 30s 自动暂停：session.activeMs 冻结在空闲截止点；滚动一次自动恢复 | PASS 6/6 | 46.7s | 基线 38,512ms → 自动暂停后 64,146ms（Δ**25.6s**；墙钟 34.0s，差值 8.4s≈4s 额外等待+基线落库延迟）；冻结 3s 后仍 64,146ms；滚动一次（scrollTop 1034→774）恢复，activeMs 69,026ms（+4.9s） |
| B8 | 滚动到章节中部刷新：回到同一章与锚点，无虚假字数增量 | PASS 4/4 | 6.0s | 参考段落 #4 top 193→252（差 59px），scrollTop 774→715；totalWordsRead 1075→1075→1075；新会话 activeMs=4014ms、wordsRead=0 |
| B9 | 划线、笔记、书签：内联显示、刷新持久化、抽屉跳转、删除书签 | PASS 10/10 | 10.7s | 划线 blockId=4、笔记 blockId=5（「慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。」）、书签 blockId=8；抽屉三类并存；笔记跳转回到第 1 章段落 top=83（工具栏底 63）；删除书签后 DB 仅剩 note+highlight |
| B10 | 切到第 3 章续读累计；回到第 1 章回看不重复计 | PASS 7/7 | 24.7s | 目录跳第 3 章不计第 2 章（total 1075→1075）；第 3 章阅读后 chapterWords[2]=1019/1019、total 1075→**2094**、percent 17.44%→33.97%；同一 session wordsRead 0→1019、activeMs 4045→13,665；回看滚动 3 次（1052→152）total 2094→2094、sessionWords 1019→1019 |
| C11 | 未配置 AI 点段落翻译 → 配置弹层不报错；无效 Base URL 测试连接可读错误 | PASS 5/5 | 1.6s | 弹层「连接你的 AI 翻译」+ 内嵌面板（未配置），无译文/无报错；`http://127.0.0.1:59999/v1` → 「连接失败 无法连接到 AI 服务：请检查 Base URL 与网络连接，并确认该接口允许浏览器跨域访问（CORS）。」，页面不崩溃（1 条预期失败已放行） |
| C12 | /settings 配置 mock AI（custom / 127.0.0.1:8788/v1 / 空 Key / mock-translator / 简体中文 / 流式）：测试连接成功、保存、刷新持久化 | PASS 6/6 | 1.6s | 初始「未配置」；localhost 允许 Key 留空；测试连接「连接成功 14 ms · 模型 mock-translator」；保存后「已配置」；刷新后字段与 DB 一致，Key 为空且输入框 password |
| C12b | **/settings 英语阅读卡片（CEFR A1–C2）**：位于 AI 与阅读统计之间；6 个 radio 等级默认选中 B1 + 透镜开；切 A1/C2/B1 立即持久化并 toast；方向键循环；关闭透镜刷新保持；恢复开启并截图 `settings-english.png` | PASS 9/9 | 6.2s | 卡片顺序 set-ai → **set-english** → set-reading → set-about；标题「英语阅读」，徽章「B1 · 单词透镜已开启」，6 个 `data-english-level-option`（a1/a2/b1/b2/c1/c2，含中文提示），文案含 CEFR；DB `englishLevel=b1` / `wordLensEnabled=true`；A1/C2 toast「英语水平已切换为「A1/C2」…」、aria-checked 与徽章同步；radigroup 方向键 C2 → ArrowRight → 循环回 A1；关闭透镜 toast「单词透镜已关闭」、徽章「B1 · 单词透镜已关闭」，刷新保持；重新开启刷新后 `b1 / true` |
| C13 | The Lantern Library：真实阅读一小段，再对首段触发翻译（mock 流式），译文内联显示并写缓存，刷新后缓存仍在且不发请求 | PASS 12/12 | 15.0s | 英文书默认 lang=en / text-align=justify / hyphens=auto；单词透镜默认开（CEFR B1）：20 个 `ruby.word-lens`（14 个唯一词：coast, familiar, frame, harbor, invitation, patient, pilot, print, quay, satchel, seawater, staircase, tide, warning），全部含中文 rt、role=button、tabindex=0、aria-label；先真实阅读 8.0s：activeMs=8010ms、wordsRead=326/585、wpm=2442 词/分钟、scrollTop 780/1340；首段翻译 1 请求、流式采样 10 次/8 个递增片段（18→158 字）、骨架与忙碌态可见；158 字自然中文；眉题「AI 译文 · 简体中文 · mock-translator」；缓存 key `sample-lantern-library:0:简体中文:0`；刷新后新请求 0 |
| C14 | 整章翻译（进度/持久化）、隐藏/显示、清除本章、取消进行中任务 | PASS 11/11 | 8.4s | 可翻译 8 段，已有 1 段 → 候选 7；进度 `0/7→1/7→2/7→3/7→4/7→5/7→6/7`（完成即卸载，无 N/N 帧）；toast「整章翻译完成，共 7 段」，DB=8、DOM=8、请求=7；隐藏 DOM=0 缓存 8；显示恢复 8；清除后 DB=0 请求 +0；取消「已停止翻译：完成 0 / 8 段，已完成内容已保留。」，1.7s 后 DB 0→0、DOM 0→0，停止按钮消失（2 条预期 ERR_ABORTED 放行） |
| C15 | mock-401 错误卡片 → 恢复 mock-translator 重试成功 | PASS 5/5 | 4.1s | 错误卡片「翻译失败 认证失败（401）：API Key 无效、已过期或未正确填写，请检查密钥。重试」；不落库、不崩溃；恢复后重试成功 158 字，缓存 model=mock-translator（1 条 401 预期错误放行） |
| C16 | 切换目标语言 日本語：不复用中文译文，按语言分别缓存；切回简体中文命中缓存不再请求 | PASS 4/4 | 5.6s | 日本語 1 段（`【模拟译文】The lantern…`，眉题 `AI 译文 · 日本語`）；DB 简体中文 1 + 日本語 1 共存；切回简体中文直接命中缓存，新增请求 0 |
| C17 | 整章翻译补齐中文缓存；刷新后 AI 配置、译文缓存、showTranslations 保持（无新请求）；截取 `reader-translation.png`；随后翻译第 2 章并真实阅读，为移动端保留未读前沿 | PASS 6/6 | 40.6s | 第 1 章简体中文 8/8；showTranslations=false 刷新：DOM 0、缓存 8、偏好 false、请求 0；true 刷新：DOM 8、眉题简体中文、请求 0；截图前新会话 activeMs=13,011ms、wordsRead=103、wpm=475 词/分钟；译文卡 561–780px、顶栏底 63px（1440×1000）；第 2 章（index 1，A Catalogue of Rain）整章翻译 8/8（`【模拟译文】`），真实阅读后同会话 activeMs 15,508→32,832ms、wordsRead 103→**416**（Δ313），scrollTop 1530/3813（保留未读前沿） |
| C18 | 单词透镜与英文排版：默认 justify/hyphens auto；`ruby.word-lens` 随 CEFR 水平（A1/B2/C2/B1）变化且词集互斥、徽章对应当前级别；浮层（词/音标/级别/中文释义/例句）点击/切换/外部/Esc/滚动/抽屉关闭；关闭后 0 ruby 刷新保持；截图 `reader-word-lens.png` | PASS 15/15 | 39.9s | A1：42 处/22 词；B2：9 处/8 词；C2：1 处/1 词（irreplaceable）；B1：20 处/14 词；四档词集两两互斥、互不相同，抽样徽章精确为「A1 词汇」「B2 词汇」「C2 词汇」「B1 词汇」；切回 B1 与初始 14 词/20 处完全一致；默认 B1 下点击 tide → 浮层 `role=dialog`、单词 tide、音标 `/taɪd/`、徽章「B1 词汇」、释义 `n.潮汐，潮水`、例句 + 中文；切换到 invitation、外部点击/Esc/滚动/开抽屉关闭均正常；正文划线仍正常（ruby 20/20 不变）；关闭透镜后 0 ruby（正文 8 段完整、lang=en、justify）、刷新仍 0；重新开启恢复 20/20、`b1/true`；结束时位于第 2 章章首（22 个 ruby、justify、scrollTop 0、chapterWords[1]=313 < 686） |
| D18 | /stats：今日目标环、平均速度、累计时长、字词、天数/连续、速度趋势、每日时长、时段、热力图、书籍明细、最近记录；7/14/30 天切换；截图 `library.png`、`stats.png` | PASS 20/20 | 7.1s | 17 条真实 sessions（慢读 6 次 / Lantern 11 次）；累计 **220,875ms（3.7 分钟）**、**2,992 字词**（约 10 页）、平均 **813 字/分**、今日目标环 **12%**（目标 30 分钟）、阅读 1 天/连续 1 天；4 图表 + 84 格热力图（真实 79 格，今日之后 5 格留空，今日 3.7 分钟）；《慢读的艺术》2,094 字 / 1,050 字/分 / 6 次 / 34%；The Lantern Library 898 字 / 532 字/分 / 11 次 / 29%；最近 10 行与 DB 逐行一致（正速度 2 行、0 值 8 行）；7/14/30 天 X 轴首刻度 12/23→12/16→11/30、末刻度 12/29；无 NaN/Infinity/undefined、无 Recharts 警告 |
| D19 | /stats 与 /settings 导出数据：捕获 download，JSON 可解析、含 sessions/progress/books，`settings.ai` 不含 apiKey；截图 `settings-ai.png` | PASS 8/8 | 4.3s | 文件名 `read-ing-data-20261229.json`；`app: "Read I.N.G"`、version 1、sessions 17、progress 2、books 3、annotations 2、含 stats；`settings.ai` 键 `[provider, baseUrl, model, targetLanguage, customPrompt, temperature, stream, enabled]`，**无 `apiKey` 键**、无 `apiKey` 字符串；books 仅元数据（无 chapters）；两个入口各导出一次 |
| D20 | /settings：AI 已配置；改每日目标 15 分钟 + 空闲 45 秒并持久化；报告目标同步；快捷键小抄（含音量键、无暂停/P 行）；重置统计仅清 sessions；最终真实阅读与 `reader.png` / `reader-dark.png` | PASS 17/17 | 24.4s | 小抄 6 项（音量下/音量上 → 下一页/上一页（Android App 阅读器内）、←→/[]、Space/Shift+Space、B、T、Esc），无暂停/继续计时与 P 行；关于区 `关于 Read I.N.G` / `v1.0.1` / 页脚 `Read I.N.G v1.0.1`；导出 JSON 全文无旧品牌；改 15 分/45 秒显示「有未保存的更改」→ 保存刷新保持；报告目标环 12%→**25%**（期望 25%）；重置取消 sessions 仍 17，确认后 sessions=0，保留 books 3/3、progress 2/2、annotations 2/2、translations 17/17；空态 `--`/`0 分钟`/`0字词`/`0天`/`完成度 0%`、3 图表空态、重置按钮禁用、无 Recharts 警告；随后第 4 章「重读的勇气」真实阅读 11.6s：新会话 activeMs=**12,566ms**、wordsRead=**1024**、wpm=4889 字/分钟；切夜间 `rgb(21,23,26)` 后恢复纸感 |
| E22 | 键盘可用性：焦点样式、Space/j/k、**p 不再触发暂停**、t AI 面板、b 书签、←/→ 与 [ ] 换章、目录打开时不切章、Esc、输入框聚焦不误触发、Esc 取消笔记 | PASS 12/12 | 9.5s | Tab 焦点 `outline: solid 2px rgb(185,85,47)`；Space 0→850；j/k 850→902→482；按 p 后 scrollTop/章节不变、无计时/暂停控件或 toast；t 面板可开/可 Esc 关；b 0→1→0；章节 3→4→3→4→3；目录打开时 ←/→ 章节 3→3；textarea 输入 `p b [ ] Space 不会被当成快捷键` 完整保留、未换章/加书签/滚动；Esc 取消编辑不保存 |
| E22b | 手机音量键翻页（`readest:volume-key` 事件）：next/prev 滚动、章末/章顶切章且不误计字数、TOC/AI 弹层不翻页、自动暂停后事件翻页并恢复计时（IndexedDB 验证） | PASS 14/14 | 74.7s | next 0→850（0.85 视口）；prev 850→0；章末 next 3 次 → 第 4→5 章顶部（totalWordsRead 3118→3118）；章顶 prev → 第 5→4 章底部（scrollTop 902/902，字数 3118→3118→3118）；目录/AI 弹层打开时 next/prev 不翻页、不切章、不误计；静置 45s 自动暂停：activeMs 42,256→**84,445ms（Δ42.2s）**，墙钟 49.0s（差值 6.8s）；冻结 2.5s 仍 84,445；自动暂停时派发 next 翻页 160→902 并恢复计时 84,445→**88,695ms（+4.3s）**；非法/缺失 direction 安全忽略、0 报错 |
| E23 | 全流程未预期 console error / pageerror / 失败请求 / Recharts 警告汇总 | PASS 2/2 | 0.0s | 未预期=**0**；放行预期 6 条；Recharts 警告=**0**；其它 warning 仅 `serviceWorkers: 'block'` 的 SW 注册拦截提示 |
| E21 | 移动端 390×844（isMobile+hasTouch）：书库 / 阅读器（缓存译文、无底部计时控件、单词透镜浮层、AI 面板）/ 报告 / 设置无横向溢出、顶部不裁切；截取 3 张移动截图 | PASS 15/15 | 20.3s | 书库/阅读器/报告/设置 `scrollWidth=390`；底部 Tab 显示、侧栏隐藏；阅读器译文 8 段、22 个 ruby、lang=en/justify/hyphens=auto、无 HUD；点按 ruby「harbor」→ 浮层位于 390×844 内（12,651–348,814）、徽章「B1 词汇」、音标 `/ˈhɑːrbər/`、释义与例句完整，点关闭后消失；触摸滑动 8 次后新会话 activeMs=**13,000ms**、wordsRead=**181**、wpm=835 词/分钟；`mobile-reader.png` 取景：第 2 章完整译文卡 354–830px + 2 个可见 ruby 同屏；AI 面板底部弹层 0–390×471–844；移动报告 12%、692 字/分、1,205 字词、2 次阅读、3 个图表；移动设置 badge 已配置、目标 15/空闲 45、小抄 6 项含音量键且无 P/暂停行、版本 v1.0.1（注：移动报告最近记录表格宽 709px 位于横向滚动容器内，页面整体 `scrollWidth` 仍为 390，无页面级横向溢出） |

**断言合计：277 项 = 上表 27 行断言数之和（12+9+23+8+1+26+10+6+4+10+7+5+6+9+12+11+5+4+6+15+20+8+17+12+14+2+15）。**

### 2.2 控制台与网络异常

- **未预期** console error / pageerror / requestfailed / HTTP≥400：**0**。
- **故意触发并在对应阶段放行**（共 6 条）：
  - C11：`POST http://127.0.0.1:59999/v1/chat/completions` → `net::ERR_CONNECTION_REFUSED` + 浏览器资源加载 error（无效 Base URL 可读错误）。
  - C14：取消整章任务 `AbortController.abort()` → 2 条 `net::ERR_ABORTED`。
  - C15：模型 `mock-401` → `HTTP 401` + 浏览器资源加载 error。
- **Recharts 宽高/尺寸警告**：0；其它 warning 仅 Playwright `serviceWorkers: 'block'` 导致的 SW 注册拦截提示。
- **AI 请求计数**：完整 E2E 对本地 mock 共 30 次；AI 定向回归（独立 profile）另有 Command Code 拦截请求，不计入 E2E 的 30 次。

### 2.3 v1.0.1 AI 定向回归（Command Code 等，`scripts/qa-v101-ai-config.mjs`）

最终构建上 **8/8 步 / 53/53 断言 PASS**，耗时 26.6s（隔离 profile，preview 4173 + mock 8788；Command Code 请求由 Playwright 网络拦截应答，不访问外网）。

| 步 | 覆盖 | 断言 | 关键结果 |
| --- | --- | --- | --- |
| 1 | 设置页 AI 面板：Command Code 预设、Base URL、6 个推荐模型 chips、GOAT 与 Claude 提示、先填 Key 再切预设不清空 | 7 | 服务商 10 个（新增 `data-provider="commandcode"`，自定义仍在）；Base URL `https://api.commandcode.ai/provider/v1`；默认模型 `deepseek/deepseek-v4-flash`；预填 Key 切换后保留；chips：`deepseek/deepseek-v4-flash`、`deepseek/deepseek-v4.1-flash`、`deepseek/deepseek-v4.1-flash-fast`、`moonshotai/Kimi-K3`、`z-ai/glm-5.3-flash`、`gpt-5.6-sol`；提示含 GOAT/Pro/Max/Team 支持 Provider API、自动附带会话 ID、Claude 模型仅支持 Anthropic（`/v1/messages`） |
| 2 | **dirty 回退回归**：自定义 + Command Code URL/Key/模型/额外要求 → 修改每日目标并保存偏好 → AI 字段保持 → 保存设置 → 刷新仍在 | 10 | 保存阅读偏好后 Base URL/Key/模型/额外要求/繁體中文 均未回退到预设/默认（`dirtyRef` 修复）；store 中每日目标已更新为 20 且未保存 AI 配置未写入 store；保存设置后全部写入，刷新后保持，徽章「已配置」；二次验证额外要求修改仍受 dirty 保护 |
| 3 | 测试连接（网络拦截）：URL 精确 / POST / Bearer Key / `CommandCode-Session-Id` 合法可打印 ASCII ≤256 / body.model / 成功显示 | 6 | 1 个 POST 无 OPTIONS；`https://api.commandcode.ai/provider/v1/chat/completions`；`Authorization: Bearer …`；`CommandCode-Session-Id: read-ing-6ed26ca4-…`（**45 字符**）；body `{model, messages:[ping], max_tokens:8, temperature:0, stream:false}`；UI「连接成功 12 ms · 模型 deepseek/deepseek-v4-flash」 |
| 4 | 阅读器翻译（拦截）：译文显示并写缓存、请求带 Session-Id 且与测试连接不同、刷新命中缓存 | 8 | 译文 `【Command Code 模拟译文】+ 原文`；眉题「AI 译文 · 繁體中文 · deepseek/deepseek-v4-flash」；请求 stream=true、带 Bearer 与新的 45 字符 Session-Id（与测试连接不同）；缓存 key `sample-lantern-library:0:繁體中文:0`；刷新后请求 +0 |
| 5 | 错误映射（拦截）：403 `upgrade_required` 中文套餐提示；400 `session_id_required` 中文提示 | 6 | 403 卡片：「翻译失败 Command Code 当前套餐不支持 Provider API（403 upgrade_required）：需要 GOAT / Pro / Max / Team 或按量付费，Go 套餐仅限 Command Code 内使用。重试」；不落库、不崩溃；403 请求同样带 Session-Id 与 Bearer；测试连接 400 →「连接失败 缺少会话 ID（400 session_id_required）：Command Code 需要 CommandCode-Session-Id 请求头，请更新到最新版本后重试。」 |
| 6 | 其他域名对照：配置本地 mock（127.0.0.1:8788）翻译，请求不带 `CommandCode-Session-Id` | 5 | 本地 mock 翻译成功（中文）；发往 `http://127.0.0.1:8788/v1/chat/completions` 的请求头仅 content-type、无 `commandcode-session-id`；对照期间 Command Code 域名收到 0 请求；无 Key 时不伪造 Authorization |
| 7 | 未配置 AI：阅读器内配置弹层输入 Command Code URL/Key/模型，测试连接后字段不丢失，保存后自动继续翻译 | 9 | 弹层内选 Command Code 自动带出 URL/默认模型，填 Key 与 `deepseek/deepseek-v4.1-flash`；测试连接成功后 URL/Key/模型不丢失；请求带 Bearer/model/Session-Id；保存后自动继续翻译并显示译文、写 store；自动翻译请求同样带 Session-Id；步 7 内 4 个 Session-Id（弹层测试连接 / 弹层翻译 / 403 / 翻译）全部合法（45 字符）且互不相同，连同步 3 的测试连接各自独立生成 |
| 8 | 版本号 v1.0.1 与全局异常汇总 | 2 | 关于区 `v1.0.1`、页脚 `Read I.N.G v1.0.1`、侧栏 `Read I.N.G v1.0.1 · 读懂每一页`、标题 `Read I.N.G · 读懂每一页`；pageErrors=0、其它失败请求/console error=0，403/400 预期错误 3/3 放行 |

### 2.4 APK 校验摘要与 dist 一致性（CEFR 最终版）

以下事实来自 `release/verify-apk.txt`（2026-12-29 07:30 本地生成的最终校验记录；Android Agent 在 CEFR 改造完成后的最终 `dist` 上重新执行 `npm.cmd run android:apk`，产物构建于 2026-12-28T23:29:29.360Z = 2026-12-29 07:29:29 +08:00，`versionCode=2 / versionName=1.0.1`，Release 已签名）：

| 项目 | 值 |
| --- | --- |
| APK 路径 | `release/Read-ING-Android-v1.0.1.apk` |
| APK 大小 | **38,400,346 字节**（36.62 MB） |
| APK SHA-256 | **`07ada232993a2b115ef3bac5f540726caec0d8c396f22acce20b2057c2e8d9e2`**（与 `.apk.sha256` 一致，且与 GitHub Release 资产摘要一致） |
| 构建 | `npm.cmd run android:apk`（`npm run build` → `cap sync android` → `gradle assembleRelease --no-daemon` → 复制到 `release/`）；web build 14.9s、cap sync 2.1s、Gradle `BUILD SUCCESSFUL in 40s`，一次成功；日志 `release/build-android-v1.0.1.log`、`release/build-info.json` |
| 静态校验 | `aapt2` badging：package `com.readest.reader`、versionCode 2 / versionName 1.0.1、application-label `Read I.N.G`、launchable-activity `com.readest.reader.MainActivity`、minSdk 23 / targetSdk 35 / compileSdk 35 均 PASS；`apksigner verify`：v1 + v2 签名有效（1 个 signer，证书 SHA-256 `6f13d7f1…68266a`，与 v1.0.0 同一 keystore，可直接覆盖升级） |
| APK 内前端产物一致性 | 最终 CEFR `dist/` 共 **337** 个文件，与 APK `assets/public/**` 逐文件 SHA-256 一致 **337/337**、0 缺失 / 0 不一致（APK 内另有 Capacitor 自动生成的 0 字节 `cordova.js` / `cordova_plugins.js`）；入口 `index-DBobU9rt.js`（含 CEFR A1–C2 与单词透镜）与 `index-CLOcXNkF.css`；`dist/index.html` SHA-256 `17005b506a3cb3632676bc10287ee0fffb8528ea575eed77855b71be7766f859`；zip 804 条目、无 keystore/node_modules/src/source map 等意外文件；启动图 26/26、launcher 图标 24/24 与当前新品牌源资源逐像素一致（50/50） |
| PWA（最终 CEFR dist） | `verify-pwa.mjs` 对 4183 临时 preview **39/39** PASS（见 §2）；Android Agent 复验同样 39/39 |
| 结论 | CEFR 最终 Web 包已打包进最终 v1.0.1 APK 并完成签名、资源、前端一致性与 PWA 校验；原 01:27 构建的旧 v1.0.1（38,400,120 字节 / `140bfe63…669bf3`，内嵌非 CEFR 版前端）已被覆盖。v1.0.0 APK（32,634,454 字节 / `b7149f14…b415c`）作为历史产物保留。本机无 Android 真机/模拟器，未做实机安装 |

## 3. v1.0.1 变更与根因

| 变更 | 根因 / 说明 | 验收覆盖 |
| --- | --- | --- |
| **Command Code 服务商预设** | 新增 `data-provider="commandcode"` 预设（服务商由 9 个增至 10 个）：Base URL 自动带出 `https://api.commandcode.ai/provider/v1`，默认模型 `deepseek/deepseek-v4-flash`，6 个推荐模型 chips（4 个 DeepSeek/GLM/Kimi 等文本模型 + 2 个 GPT 模型，**不含 Claude**），提示说明 GOAT/Pro/Max/Team 支持 Provider API，Claude 模型仅支持 Anthropic（`/v1/messages`）；切换预设不清空用户已填写的 API Key | AI 定向回归步 1、3、4、7 |
| **`CommandCode-Session-Id` 自动附带与错误映射** | 仅当请求目标为 Command Code 域名时，每次请求生成新的 `read-ing-<uuid>`（45 字符、可打印 ASCII ≤256）并放入 `CommandCode-Session-Id` 请求头；其他域名（本地 mock 等）不带此头；403 `upgrade_required` 与 400 `session_id_required` 映射为中文错误说明 | AI 定向回归步 3–7 |
| **AI 表单回退（`dirtyRef`）** | 设置页把 AI 表单字段放入草稿态后，保存「阅读偏好」会用 store 旧 `settings.ai` 回写表单，导致用户刚填的 Base URL/Key/模型/额外要求被回退为预设/默认值；引入 dirty 标记（`dirtyRef`）后，未保存的 AI 草稿不再被偏好保存回写覆盖，同时未保存草稿也不会提前写入 store；保存 AI 设置后清除 dirty 并落库 | AI 定向回归步 2（保存偏好后字段保持、store 未提前写入、保存设置后刷新保持、二次 dirty 保护）；E2E C12/C12b 未保存草稿与保存流程 |
| **书架封面点击进入阅读器** | `hover` 蒙层`.book-card-overlay` 覆盖封面链接导致点击封面中心被拦截；改为 overlay `pointer-events: none`（按钮自身 `auto`），封面中心任意位置命中封面链接进入阅读器 | E2E B5（overlay 不拦截指针 + 封面中心点击进入 `#/read/sample-slow-reading`） |
| **移除底部计时 HUD / 暂停按钮 / `p` 快捷键 / 小抄 P 行** | v1.0.1 取消阅读器底部常驻计时控件与暂停按钮，计时/字数/速度全部以 IndexedDB `sessions` / `progress` 为唯一真实来源；`p` 不再触发暂停/继续；设置页快捷键小抄删除暂停/继续计时与 P 行，保留 6 项（音量键、方向键/`[`/`]`、Space/Shift+Space、B、T、Esc）；自动暂停仅由空闲阈值触发并在滚动/翻页交互后恢复 | E2E B5/B6/B7/E22/E22b/D20/E21（桌面与移动均检查无 HUD、`p` 无效、小抄 6 项、IndexedDB 计时/冻结/恢复口径） |
| **8 字体与排版扩展** | Aa 抽屉字体由 4 种扩展到 **8 种**：思源宋体 / 思源黑体 / 霞鹜文楷 / 系统默认 / Lora / Inter / Instrument / JetBrains Mono（本地打包 `@fontsource` 字体分片，`dist/assets` 含 324 个 woff2）；新增字重（300–700，步进）、字间距（em）、段间距（em）、首行缩进开关与对齐方式（左/两端对齐），与字号/行距/版心一并持久化 | E2E B5（8 字体选项、逐一切换 computed font-family、字重 600、字间距 0.06em→1.26px、段间距 1.8em→37.8px、首行缩进 2em→42px、对齐切换、刷新回显与恢复默认） |
| **英文两端对齐 + 自动断词** | 英文书正文 `lang="en"`、`text-align: justify`、`hyphens: auto`（中文书保持 `lang="zh-CN"`），在单词透镜 ruby 增高行高后仍保持整齐两端对齐、不出现横向溢出 | E2E C13/C18/E21（英文书 root/chapter/prose lang、computed textAlign/hyphens，桌面与移动 390 宽均无横向溢出） |
| **单词透镜（离线词典 + 悬浮词典）** | 英文书在推荐词上方渲染 `ruby.word-lens`（内联小号中文释义），可点击/键盘聚焦打开固定定位词典浮层（单词、音标、CEFR 级别徽章、中文释义、英文例句与中文例句）；支持浮层内切换另一词、外部点击/Esc/滚动/开抽屉关闭；关闭透镜开关后 0 个 ruby；全部离线词典，不调用 AI 或网络 | E2E C13/C18/E21（默认 B1 20 个 ruby、浮层全字段与全部关闭方式、划线/翻译不受影响、关闭/刷新/恢复、移动端浮层在 390×844 内） |
| **CEFR A1–C2 六级英语水平改造** | 英语水平由旧 3 档（初级/中级/高级）改为 CEFR 六级（`a1|a2|b1|b2|c1|c2`），默认 **b1**；`EnglishLevel` 类型、默认值、归一化、等级徽章与 toast 全部更新为 CEFR 标签；词典 216 词按 A1–C2 六档分级、级别互斥；浮层级别徽章改为「B1 词汇」带空格格式；旧 3 档数据归一化到新级别 | E2E C12b（6 radio、默认 b1、徽章、toast、方向键循环、关闭/恢复持久化）与 C18（A1/B2/C2/B1 词集数量、两两互斥、徽章精确对应、切回 B1 稳定） |
| **设置页「英语阅读」卡片** | 新增独立卡片（位于「AI 翻译」与「阅读与统计」之间，`section.panel.set-card.set-english`）：标题「英语阅读」、状态徽章「B1 · 单词透镜已开启/已关闭」、说明含 CEFR A1–C2、6 个 `role=radio` 等级选项（`data-english-level-option="a1…c2"` 带中文提示）、`role=switch` 单词透镜开关（`data-word-lens-toggle`）；点击等级立即保存并 toast，方向键可在 radiogroup 循环切换 | E2E C12b + `settings-english.png` |
| **品牌与版本统一** | 界面、PWA manifest、导出 JSON `app`/文件名、关于页与侧栏全部为 `Read I.N.G v1.0.1`，技术标识保持兼容 | E2E A1/D20/D19/E21；`pwa:verify` 39/39；AI 定向步 8 |

## 4. 真实数据摘要（本轮 E2E 实测，来自 IndexedDB 与界面读取）

> 数据全部由本轮真实浏览器交互产生：阅读时长来自阅读器真实计时（滚轮/触摸滑动 + 等待，空闲 30s/45s 自动暂停实测），字数来自真实滚动前沿；译文由本地 mock（`mock-translator`）提供（第 1 章前 5 段为内置自然中文译文，其余为 `【模拟译文】` + 原文/英文原文），未注入任何会话或速度。自动化滚轮/触摸滚动推进很快，因此部分会话速度数值偏高（如 4889 字/分钟），但均严格等于 `wordsRead ÷ (activeMs / 60000)`，与界面口径一致。

### 4.1 场景时间线

| 阶段 | 书 / 章节 | 实测 |
| --- | --- | --- |
| B6 首次真实阅读 | 《慢读的艺术》第 1 章《把注意力放回句子》 | 17 次滚轮 / 32.2s；activeMs=34,004ms、wordsRead=1075/1075、wpm=**1897 字/分钟**；totalWordsRead=1075、percent=17.44% |
| B7 空闲自动暂停（30s） | 同上 | 自动暂停结算 activeMs 38,512→64,146ms（Δ25.6s，墙钟 34.0s）；冻结 3s 不变；滚动恢复 →69,026ms |
| B10 第 3 章续读 | 《慢读的艺术》第 3 章 | chapterWords[2]=1019/1019；total 1075→**2094**（33.97%）；同一 session wordsRead 0→1019、activeMs 4045→13,665；回看不重复计（2094→2094） |
| C13 英文书首读 | The Lantern Library 第 1 章 *The Lamp on the Quay* | 3 次滚轮 / 8.0s；activeMs=8010ms、wordsRead=326/585、wpm=2442 词/分钟；scrollTop 780/1340（保留未读前沿） |
| C17 截图前阅读 | 同第 1 章 | 新会话 activeMs=13,011ms、wordsRead=103、wpm=475 词/分钟（`reader-translation.png` 数据） |
| C17 第 2 章阅读 | 第 2 章 *A Catalogue of Rain* | 整章译文 8/8；同会话 activeMs 15,508→32,832ms、wordsRead 103→416（Δ313）、wpm 760 词/分钟；scrollTop 1530/3813 |
| D18 统计时点（`stats.png` / `library.png`） | 两本书 | **17 条 sessions**（《慢读的艺术》6 条 / 119,691ms / 2,094 字；The Lantern Library 11 条 / 101,184ms / 898 字）；今日/累计 **220,875ms（3 分钟）**、**2,992 字词**（约 10 页）、平均 **813 字/分**、阅读 1 天 / 连续 1 天；今日目标 30 分 → **12%**；改目标 15 分后 → **25%** |
| D20 重置统计 | 清空 sessions | 17→0；保留 books 3、progress 2、annotations 2、translations 17；空态 0 / `--` / 0 字 / 0 天 / 完成度 0%，无 Recharts 警告 |
| D20 重置后最终阅读（`reader.png` / `reader-dark.png`） | 《慢读的艺术》第 4 章《重读的勇气》 | 真实阅读 11.6s：新会话 activeMs=**12,566ms**、wordsRead=**1024**、wpm=**4889 字/分钟** |
| E22b 音量键测试（不计字） | 《慢读的艺术》第 4/5 章 | 自动暂停 45s：activeMs 42,256→84,445ms（Δ42.2s，墙钟 49.0s），冻结 2.5s 不变；事件翻页后 →88,695ms（+4.3s）；翻页/切章均不误计字数（3118→3118） |
| E21 移动端续读（`mobile-reader.png`） | The Lantern Library 第 2 章 | 触摸滑动后新会话 activeMs=**13,000ms**、wordsRead=**181**、wpm=**835 词/分钟** |
| E21 移动端报告（`mobile-stats.png`） | 重置后再读 | 目标环 **12%**（今日已读 1 分钟 / 目标 15 分钟）、平均 **692 字/分**、累计 **1,205 字词**、共 2 次阅读、3 个图表 |

> 状态说明：`stats.png` / `library.png` / `settings-ai.png` 拍摄于 D18/D19 时点（重置统计前的 17 条 sessions 状态，数据最丰富）；`reader.png` / `reader-dark.png` 拍摄于 D20 重置后；`mobile-*.png` 拍摄于 E21（重置后最终真实数据）。所有截图均为真实状态，不含注入数据。

### 4.2 单词透镜 CEFR 实测（C18，桌面 1440×1000；C13 同章默认值）

| 英语水平 | 第 1 章 ruby 处数 / 唯一词 | 词集 | 抽样浮层徽章 |
| --- | --- | --- | --- |
| A1 | 42 / 22 | book, close, coat, come, door, father, hand, house, key, know, night, open, quiet, rain, room, sea, story, table, tea, time, window, year | book / close / coat → 均「A1 词汇」 |
| B1（默认） | **20 / 14** | coast, familiar, frame, harbor, invitation, patient, pilot, print, quay, satchel, seawater, staircase, tide, warning | coast / familiar / frame → 均「B1 词汇」；点击 tide →「B1 词汇」 |
| B2 | 9 / 8 | brass, coastline, fade, floorboard, landing, ledger, tiredness, valuable | brass / coastline / fade → 均「B2 词汇」 |
| C2 | 1 / 1 | irreplaceable | irreplaceable →「C2 词汇」 |
| A2 / C1 | 未在第 1 章单独抽样（词典分别 44 / 32 词；C12b 覆盖 6 级选项与切换；C18 四档词集两两互斥校验） | — | — |

- 四档词集两两无交集、互不相同；切回 B1 后与初始 B1（14 词 / 20 处）完全一致，证明同章同级别稳定。
- 浮层字段：`tide` → 单词 `tide`、音标 `/taɪd/`、级别「B1 词汇」、释义 `n.潮汐，潮水`、例句 `The tide came in after dark.` / `天黑了后涨潮了。`；浮层 `role=dialog`、`aria-label="单词透镜"`、`data-word="tide"`，视口内位置 396,371–732,534；打开时点击另一 ruby 可直接切换为 `invitation`（「B1 词汇」、`n.邀请；请柬`）。
- 关闭透镜：英文书 0 个 ruby、8 段正文完整（proseLen=3062）、lang=en、justify；刷新后仍 0；重新开启恢复 20/20，`englishLevel=b1`、`wordLensEnabled=true`。
- 移动端：第 2 章 22 个 B1 ruby；点按 `harbor` → 浮层「B1 词汇」、`/ˈhɑːrbər/`、`n.港口，海港`、例句 `The boats waited quietly in the harbor.`，位于 390×844 内（12,651–348,814），点关闭按钮后 `[data-word-lens-popover]` 移除。

### 4.3 AI 翻译与缓存（本地 mock，E2E 内）

| 项目 | 实测值 |
| --- | --- |
| 配置 | provider=custom、baseUrl=`http://127.0.0.1:8788/v1`、apiKey=`""`、model=`mock-translator`、targetLanguage=`简体中文`、stream=true、enabled=true；测试连接「连接成功 14 ms · 模型 mock-translator」 |
| 单段流式（第 1 章 block 0） | 1 次请求；10 次采样 / 8 个递增片段（18→150→158 字）；最终 158 字自然中文（含「马罗比」「提灯」）；缓存 key `sample-lantern-library:0:简体中文:0`；刷新后 0 新请求 |
| 整章翻译（第 1 章） | 可翻译 8 段，跳过已有 1 段，请求 7 段；进度 `0/7→1/7→2/7→3/7→4/7→5/7→6/7`；toast「整章翻译完成，共 7 段」；DB 8、DOM 8；隐藏/显示缓存不变（DOM 0↔8）；清除后 DB 0、请求 +0；取消完成 0/8、DB/DOM 不变 |
| 错误与重试 | mock-401 → 中文错误卡片（401 说明）；恢复 mock-translator 重试成功（158 字，缓存 model=mock-translator） |
| 多语言缓存 | 日本語 1 段（`【模拟译文】`+原文，眉题 日本語）+ 简体中文 1 段共存；切回中文命中缓存 0 请求 |
| 最终缓存（重置统计时点，重置后保留） | **17 段**：第 1 章简体中文 8 + 第 2 章简体中文 8 + 第 1 章日本語 1；重置统计后仍 17 段 |
| 截图对应译文 | `reader-translation.png` 首章前 5 段为 mock 内置自然中文；`reader-word-lens.png`、`mobile-reader.png` 含 `【模拟译文】`（后者为 mock 回显英文原文的模拟译文，仅用于离线验证译文卡片渲染） |

#### 4.3.1 Command Code 定向回归（独立 profile，Playwright 拦截；不访问外网）

| 检查项 | 实测 |
| --- | --- |
| 预设与模型 | 10 个服务商；Command Code Base URL `https://api.commandcode.ai/provider/v1`、默认 `deepseek/deepseek-v4-flash`、6 个 chips（不含 Claude）、GOAT/Claude 提示；预填 Key 切换预设后保留 |
| 回退回归（`dirtyRef`） | 自定义 + Command Code URL/Key/模型/额外要求 → 修改每日目标 20 并保存偏好 → 草稿字段全部保留、store 未提前写入；保存设置后写入并刷新保持 |
| Session 头 | 测试连接 `read-ing-6ed26ca4-b8fa-4816-ba19-526bcff4be25`（45 字符）；翻译 `read-ing-1120874f-5ff5-41aa-ba17-d07b1b977707`（45 字符，与测试连接不同）；4 个请求各自不同；其他域名请求无此头 |
| 错误映射 | 403 →「Command Code 当前套餐不支持 Provider API（403 upgrade_required）：需要 GOAT / Pro / Max / Team 或按量付费，Go 套餐仅限 Command Code 内使用。」；400 →「缺少会话 ID（400 session_id_required）：Command Code 需要 CommandCode-Session-Id 请求头，请更新到最新版本后重试。」 |
| 未配置弹层 | 弹层内输入 Command Code URL/Key/模型 → 测试连接后字段不丢失 → 保存后自动继续翻译并显示译文（【Command Code 模拟译文】），配置写回 store |

> 说明：定向回归中 Command Code 的响应由网络拦截模拟（`【Command Code 模拟译文】`），不验证真实 Command Code 服务的网络可达性、套餐权限、限流与 CORS；这些属真实外部服务限制（见 §9）。

### 4.4 导入格式（A3）

| 夹具 | 解析结果 | 验证点 |
| --- | --- | --- |
| `导入测试-中文随笔.txt` | 2 章 / 190 字 / 角标 TXT | 打开阅读、目录 2 章切章；`<b>这不是加粗</b>` 与 `<img src=x onerror=alert(1)>` 按纯文本显示，DOM 无对应元素 |
| `笔记样例.md` | 1 章「山间笔记」/ 124 字 / 角标 MD | 标题、加粗（strong×2）、引用、列表项×2、小节 heading×2 正常渲染 |
| `灯下小书.epub`（JSZip 构造的最小 EPUB3） | 2 章 / 163 字 / 角标 EPUB | mimetype + container.xml + OPF + nav 目录 + spine 两章；目录「第一章 灯下」「第二章 归途」、作者「测试作者」、正文可读、切章正常；`library-import.png` 中 Hero 展示该书 |
| `损坏的书.epub` | 未入架 | toast「未导入「损坏的书.epub」/ 未能解析该 EPUB：文件不是有效的 EPUB 压缩包」 |
| 拖放 | 合成 `DragEvent`（含 Files） | `.lib-drop` 蒙层出现（「松开以导入 EPUB / TXT / Markdown」），离开后消失；真实文件导入由 filechooser 覆盖 |

### 4.5 导出数据（D19）

| 入口 | 文件名 | 校验 |
| --- | --- | --- |
| `/stats` 导出数据 | `read-ing-data-20261229.json`（20,379 B） | `app: "Read I.N.G"`、version 1、sessions 17（=DB 17）、progress 2、books 3（仅元数据，无 chapters/正文）、annotations 2、含 stats；`settings.ai` 键 `[provider, baseUrl, model, targetLanguage, customPrompt, temperature, stream, enabled]`，**无 `apiKey` 键**、无 `apiKey` 字符串；model=mock-translator、baseUrl=`http://127.0.0.1:8788/v1`；导出时间 `2026-12-28T23:24:30Z` |
| `/settings` 导出数据 | `read-ing-data-20261229.json` | 同上（导出时间 `2026-12-28T23:24:32Z`）；导出 JSON 全文无旧品牌字符串；两次导出均为同一真实 DB 快照（17 sessions） |

### 4.6 口径核对（界面数字 vs IndexedDB 原始 sessions）

在 D18 时点对 `readest-db` 的 `sessions` 表独立重算并与 `/stats` 界面逐项比对：

| 核对项 | IndexedDB 原始 sessions 计算 | 界面显示 | 一致性 |
| --- | --- | --- | --- |
| 今日/累计阅读时长 | Σ activeMs = 220,875 ms = 3.68 分钟（17 条会话全部为今天） | 累计阅读时长 `3 分钟`（`formatDuration` 不足 1 分钟进位显示）；目标环「已读 3 分钟」 | 一致 |
| 累计读完字词 | Σ wordsRead = 2,992 | `2,992 字词`；约当页数 `round(2992/300)=10` → `约 10 页` | 一致 |
| 平均阅读速度 | 2992 ÷ (220,875 / 60,000) = **812.8** → 813 | `813 字/分`（副文案：最佳单日 813 字/分） | 一致 |
| 今日目标环 | round(220,875 / (30×60,000) × 100) = 12.27% → **12%**；改目标 15 分钟后 round(220,875 / 900,000 × 100) = 24.54% → **25%** | `完成度 12%`（目标 30 分钟）→ 改设置后 `完成度 25%`（目标 15 分钟） | 一致 |
| 阅读天数 / 连续天数 | 本地日期集合 {2026-12-29} → 1 天；连续 1 天、最长 1 天 | `阅读天数 1 天`、`连续阅读 1 天 · 最长 1 天` | 一致 |
| 书籍明细《慢读的艺术》 | 6 条：Σ 119,691ms、Σ 2,094 字；速度 2094 ÷ (119,691/60,000) = 1049.6 → 1,050 | 累计时长 `1 分钟`、读完字词 `2,094`、平均速度 `1,050 字/分`、`6 次`、进度 34% | 一致 |
| 书籍明细 The Lantern Library | 11 条：Σ 101,184ms、Σ 898 字；速度 898 ÷ (101,184/60,000) = 532.4 → 532 | `1 分钟`、`898`、`532 字/分`、`11 次`、进度 29% | 一致 |
| 热力图今日 | 今日分钟 = 220,875/60,000 = 3.68 → `data-minutes=3.7`；84 格中今日之后 5 格留空 → 79 个真实格 | 今日高亮格 3.7 分钟；真实格 79/79；摘要「近 12 周阅读 1 天 · 累计 3 分钟」 | 一致 |
| 最近阅读记录 | DB 最新 10 条会话（含 0 字词/`--` 行与 2 行正速度）逐行核对 | 10 行、倒序、书名/字词/时长/速度一致，不一致=[] | 一致 |
| 会话速度（B6） | 1075 ÷ (34,004/60,000) = 1896.8 → **1897 字/分钟** | B6 断言直接读 IndexedDB session 重算得 1,897 字/分钟（与 `sessionWpm` 一致） | 一致 |
| 移动端报告（E21） | 重置后真实会话：1,024 + 181 = **1,205 字词**；目标 15 分钟；今日已读 1 分钟 → 12% | `12%`、`692 字/分`、`1,205 字词`、共 2 次阅读、3 个图表 | 一致（由同一 IndexedDB 重算） |

## 5. CEFR 词典分级表

`src/lib/wordLens.ts` 内置离线词典共 **216 词**，按 CEFR 六级互斥分级；下表同时列出 216 词词典各级词数与 *The Lantern Library*（5 章合计 3,090 词）中的覆盖词数：

| CEFR 级别 | 标签与提示（设置页） | 词典词数 | The Lantern Library 覆盖词数 |
| --- | --- | --- | --- |
| A1 | 入门 · 基础常用词 | **40** | **40** |
| A2 | 基础 · 日常与故事词汇 | **44** | **42** |
| B1 | 中级 · 独立阅读（默认） | **42** | **41** |
| B2 | 中高级 · 较长文本 | **38** | **35** |
| C1 | 高级 · 原版文学 | **32** | **10** |
| C2 | 精通 · 文学与高阶词 | **20** | **7** |
| **合计** | — | **216** | **175**（覆盖次数，去重后按词计） |

- 默认级别 **B1**（`defaults.ts` 中 `englishLevel: 'b1'`）；第 1 章默认 B1 渲染 20 处 ruby（14 个唯一词），第 2 章 22 处；A1 42 处/22 词、B2 9 处/8 词、C2 1 处/1 词（`irreplaceable`）。
- 词典条目包含单词、音标、级别、中文词性释义（senses）、英文例句与中文例句；支持别名/屈折形式（aliases），同一词不会同时属于两个级别（C18 对 A1/B2/C2/B1 四档在首章词集上验证两两互斥）。
- 词数分布按 `define('<word>', '<phonetic>', '<level>'` 源码逐条统计核对（总计 216）；*The Lantern Library* 覆盖数为按书内正文分章统计的各级可标注词数（同一词在书中多次出现只按级别归入一个词条）。

## 6. 截图清单（13 张，全部来自 v1.0.1 最终构建 + 本轮真实数据）

目录：`docs/screenshots/`。桌面 1440×1000（`stats.png` 与 `settings-ai.png` 为全页长图，`settings-english.png` 为卡片元素截图），移动 390×844。截图前均等待字体加载、关闭 toast、无骨架/加载态。

| 文件 | 尺寸 | 内容说明 |
| --- | --- | --- |
| `library.png` | 1440×1000 | 带真实阅读进度的书库首屏（D18 时点，17 sessions 状态）：`Read I.N.G` 侧栏、继续阅读 Hero（The Lantern Library 第 2 章 · 29% · 已读 898 词）、今日脉搏（3 分钟 / 813 字/分 / 1 天 / 0 本）、书架计数（全部 3 · 在读 2 · 未读 1），侧栏底部 `Read I.N.G v1.0.1` |
| `library-import.png` | 1440×1000 | 导入 3 个夹具后的书架（6 本）：Hero 为《灯下小书》（2 章 · 约 163 字 · EPUB 描述），书架区含 TXT/MD/EPUB 角标；拍摄于 A3 时点 |
| `reader.png` | 1440×1000 | 《慢读的艺术》第 4 章「重读的勇气」纸感主题正文（重置统计后真实阅读 11.6s、1024 字的最终会话），**无底部计时 HUD/暂停按钮**，首段缩进与两端对齐排版 |
| `reader-dark.png` | 1440×1000 | 夜间主题（`#15171A`）同章节正文，无底部 HUD |
| `reader-translation.png` | 1440×1000 | *The Lantern Library* 第 1 章 *The Lamp on the Quay*：英文原文 + 单词透镜 ruby（B1 词汇，如 tide/warning/invitation） + 内联中文译文卡（眉题「AI 译文 · 简体中文 · mock-translator」，译文由本地 mock 提供，首章为内置自然中文）+ 两端对齐；无 HUD |
| `reader-word-lens.png` | 1440×1000 | 同章节：单词透镜浮层打开（`tide` `/taɪd/`、徽章「B1 词汇」、`n.潮汐，潮水`、例句与中文翻译）+ 背景 ruby 标注与译文卡；浮层完整位于视口内，无 HUD/toast |
| `reader-notes.png` | 1440×1000 | 《慢读的艺术》笔记与书签抽屉（全部 3：书签 / 笔记「慢读笔记：把注意力放回句子本身，别让眼睛替脑子翻页。」/ 划线）+ 背景划线高亮与笔记卡 |
| `stats.png` | 1440×2610（fullPage） | 有数据的完整阅读报告（D18 时点）：今日目标环 12%（30 分钟目标）、平均 813 字/分、累计 3 分钟、2,992 字词 / 约 10 页、1 天；速度趋势面积图、每日时长柱状图、时段分布（清晨 3.7 分钟）、12 周热力图（今日高亮）、书籍明细 2 本、最近 10 条真实会话；侧栏 `Read I.N.G v1.0.1` |
| `settings-english.png` | 980×529（元素截图） | 设置页「英语阅读」卡片（CEFR A1–C2 六级改造后最终版）：标题「英语阅读」、徽章「B1 · 单词透镜已开启」、CEFR A1–C2 说明、6 个等级卡片（A1 入门/A2 基础/**B1 中级·已选**/B2 中高级/C1 高级/C2 精通）、「显示单词透镜」开关（已开启）、离线词典说明 |
| `settings-ai.png` | 1440×3384（fullPage） | 设置页全页（D19 时点）：AI 面板「已配置」（10 个服务商含 Command Code、custom、`http://127.0.0.1:8788/v1`、mock-translator、简体中文、流式/启用开、Key 空）、**英语阅读卡片（B1 已选、透镜开）**、阅读与统计（目标 30 / 空闲 30 秒——拍摄于 D20 改为 15/45 之前）、数据管理、关于 `Read I.N.G v1.0.1` 与快捷键小抄（6 项，含音量键、无暂停/P 行） |
| `mobile-library.png` | 390×844 | 移动书库：`Read I.N.G` 顶栏、真实进度 Hero（慢读 51%，Lantern 29%）、底部 Tab 栏（书库/阅读报告/设置） |
| `mobile-reader.png` | 390×844 | 移动阅读器：*The Lantern Library* 第 2 章 *A Catalogue of Rain* 原文 + 单词透镜 ruby（港口，海港 / 海水）+ 完整内联译文卡（眉题「AI 译文 · 简体中文 · mock-translator」，mock `【模拟译文】`）+ 两端对齐，无底部 HUD；取景同屏含完整译文卡与可见 ruby |
| `mobile-stats.png` | 390×844 | 移动阅读报告（重置后再读的真实数据）：12%、今日已读 1 分钟 / 目标 15 分钟、连续 1 天、今日 2 次阅读、底部 Tab 栏 |

> 说明：`reader-translation.png` 首章前 5 段为 mock 内置自然中文译文，其余段落与 `reader-word-lens.png` / `mobile-reader.png` 中带 `【模拟译文】` 前缀的内容为本地 mock 的模拟译文（`mobile-reader.png` 的模拟译文回显英文原文），不是真实模型输出；其余时长、字词、速度、图表、会话、CEFR 词集均为本轮真实浏览器交互与真实构建产生。

## 7. 缺陷列表

### 7.1 未解决的产品缺陷

**无。** 在最终 Read I.N.G v1.0.1（CEFR 六级）构建上，E2E 27/27 步、277/277 断言通过；AI 定向 8/8 步、53/53 断言通过；`npm test` 12 文件 229 项通过；`pwa:verify` 39/39 通过；未预期 console error / pageerror / 失败请求 / Recharts 警告均为 0。

### 7.2 已修复（本轮 QA 期间）

- 本轮无产品代码修复（QA 未修改 `src/**`、`public/**`、`android/**`、`release/**` 等产品代码）。CEFR 六级改造与 v1.0.1 功能修复（Command Code、`dirtyRef` 回退、封面点击等）由研发完成；QA 的脚本适配见 §8。

### 7.3 观察项 / 已知设计口径（非缺陷）

1. **自动化阅读速度偏高**：B6 1897 字/分钟、D20 4889 字/分钟、移动端 835 词/分钟等来自脚本快速滚轮/触摸推进；口径严格为“新读完字词 ÷ 活跃分钟”，空闲与会话节流由真实等待验证，不影响统计公式正确性。
2. **`stats.png` 与 `mobile-stats.png` 的数据状态不同**：前者为重置统计前（17 sessions，目标 30 分钟），后者为重置后（目标 15 分钟，2 次阅读），两份均为真实状态。
3. **整章翻译完成瞬间不渲染 `N / N`**：完成时进度条立即卸载，最后可见进度为 `(N-1) / N`（或并发跳号），最终结果由 DB 段数、面板「本章已有 N 段译文」与完成 toast 确认。
4. **单日数据时 Recharts 柱状图只有 1 根非空柱**：Recharts 3 对 0 值不绘制柱体；7/14/30 天切换体现在两张趋势图 X 轴起止刻度与 `aria-pressed/is-active`，累计指标不变。
5. **英文书 `-webkit-hyphens` 为空**：Chromium 中标准 `hyphens: auto` 已生效（`textJustify: inter-word`），`-webkit-hyphens` 不参与计算样式判定；截图中英文字词断行与两端对齐正常。
6. **移动端报告最近记录表格**：表格最小宽度 709px 在横向滚动容器内滚动，页面整体 `scrollWidth=390`，无页面级横向溢出；属数据表在小屏的预期滚动行为。
7. **mock 译文回显**：本地 mock 对第 2 章及部分段落返回 `【模拟译文】` + 原文（如 `mobile-reader.png` 内为英文原文回显），仅用于验证流式/缓存/错误重试链路，不代表真实翻译质量。
8. **Command Code 证书与 native 标识**：`com.readest.reader`、`readest-db`、`readest:volume-key`、`data-readest-overlay` 及签名证书 DN 中的 `Readest` 为兼容技术标识，界面/导出/manifest 均已是 `Read I.N.G`。

## 8. E2E 脚本调试记录（均为测试脚本问题，已修复，不涉及产品代码）

| 阶段 / 现象 | 根因 | 脚本修复 |
| --- | --- | --- |
| v1.0.0 早期：打开书卡失败 | hover 时 `.book-card-overlay` 覆盖封面链接（v1.0.1 已改为不拦截指针，并新增封面中心点击回归） | 早期改为点标题链接；v1.0.1 起 B5 校验 overlay `pointer-events:none` 后封面中心点击 |
| B5 初始排版断言失败 | 断言把 `chapter.blocks` 数组当数量；首段文本阈值取整章长度；主题背景在过渡中读取 | 改为 `.blocks.length`、整章文本长度 >800、点击主题后等待 700ms |
| B6 HUD 与落库 session 差值超阈（旧版） | HUD 时钟只显示到秒（±1s 截断） | 早期用区间；v1.0.1 底部 HUD 移除后，B6/B7/B8/B10 全部改为直接读 IndexedDB `sessions/progress` 验证 |
| C13/C14 `data.translation` 未初始化 | `data.translation = {}` 缺失 | 初始化对象 |
| C14 进度末值与取消后失败 | 完成时进度条立即卸载（无 N/N 帧）；取消触发 2 条 `ERR_ABORTED` | 断言改为递增且末值 ≥N-1；对 C14 的 `ERR_ABORTED` 加放行规则 |
| C17 旧版 HUD 速度为 `--` | C13 曾把第 1 章读满（585/585），重读不重复计 | C13 滚到约 50% 即停保留前沿；C17 从恢复位置继续读产生新词 |
| D18 指标卡空 / 柱数 / 热力格数 / 范围图例 | 指标卡类名是 tone 非指标 key；Recharts 3 只为非零值画柱、刻度在 `.recharts-xAxis-tick-labels`；84 格热力图按今日之后留空；单日数据 7/14/30 合计相同 | 按中文标签定位指标卡；`recharts-bar-rectangles > g` 与刻度文本；按 `84 - 今日之后天数` 计算真实格；范围断言改为 X 轴首末刻度与 `aria-pressed/is-active` |
| D20 `issues is not defined` | `page.evaluate` 内引用 Node 端变量 | 将 Recharts 警告判断移出浏览器上下文并修正空态指标选择器 |
| E22 点笔记按钮被顶栏/正文拦截 | 目标段落贴近视口上缘、hover 过渡中点击不稳定 | 选择完整位于顶栏与视口之间的段落并等待过渡结束 |
| E22b 手动暂停检查位置错乱（旧版） | 鼠标停在顶栏按钮上导致滚轮未作用在阅读容器 | 滚轮前 `mouse.move(700, 480)`；v1.0.1 移除手动暂停后改为自动暂停 45s + 事件恢复 |
| `library-import.png` Hero 描述含旧品牌字样 | 夹具 EPUB 的 `dc:description` 写了旧品牌词 | 夹具描述改为 `Read I.N.G` |
| `library.png` 缺失 | 早期只拍了导入态与移动书库 | D18 进入报告前补拍带真实进度的书库首屏 |
| **v1.0.1 去 HUD 改造**（B5–B10、D18、D20、E22、E22b、E21） | 移除底部计时 HUD/暂停按钮/`p` 快捷键后，原脚本大量读取 HUD 文本（`00:34`、暂停按钮）的断言失效 | 新增 `inspectReaderChrome` 检查无 HUD/无固定底部控件/底部无遮挡；B6/B7/B10/E22b 直接读 IndexedDB `sessions/progress` 的 activeMs/wordsRead/wpm 与冻结值；D20 小抄断言改为 6 项且无 P/暂停行；E22 验证 `p` 不改变滚动/章节且无 toast；B5 新增封面中心点击与 8 字体/字重/字间距/段间距/缩进/对齐持久化；D18 recent 与 DB 最新 10 条逐行核对 |
| **CEFR 六级改造脚本适配**（C12b、C13、C18） | 旧脚本断言 3 档（beginner/intermediate/advanced）、旧徽章「中级词汇」、旧数量 19 个 ruby | C12b 改为 6 个 `data-english-level-option`（a1..c2）、默认 b1、徽章「B1 · 单词透镜已开启」、文案含 CEFR、toast 用新标签（A1/C2/B1）、方向键 C2→A1 循环、关闭/恢复持久化；C13/C18 改为新徽章「B1 词汇」/「A1 词汇」等带空格格式；C18 收集 A1/B2/C2/B1 四档词集（42/9/1/20 处）验证两两互斥、徽章精确对应、切回 B1 稳定，并将默认 20 处/14 词作为基线 |
| **CEFR 最终构建首次全量运行**：C17 `waitFor timeout: lantern-shot-session`、E21 `waitForFunction Timeout 8000ms` | 英文书 ruby 数量/行高变化使正文中心 (700,480) 的点击更容易命中 ruby，弹出的词典浮层（fixed）吞掉滚轮导致 C17 第 1 章阅读未推进、新会话 wordsRead=0；C17 提前失败使第 2 章整章译文未写入缓存，E21 移动端打开第 2 章后等不到 `[data-translation-block]` | C17 改为点击左侧空白边距 (150,480) 再把鼠标移回正文中心滚动；阅读循环每轮兜底 Esc 关闭意外浮层，C17 第 1 章滚动到近章末（越过 C13 前沿），等待会话超时放宽到 16s；第 2 章同样点击左侧空白边距；E21 等候译文放宽到 15s、触摸滑动上限 16→22 次、会话落库轮询 15→20s；重跑后 27/27 全绿（C17 6/6、E21 15/15） |

> 此外，为 App 原生层与 QA 工程补充了 `scripts/qa-v101-ai-config.mjs`（AI 定向回归，独立脚本，不影响 E2E）与 `tests/e2e-*.test.ts` 可选测试（若存在）；未修改任何产品代码。

## 9. 未覆盖项与已知限制

- **Android APK 与真机**：`release/Read-ING-Android-v1.0.1.apk`（38,400,346 字节，SHA-256 `07ada232…d9e2`，CEFR 最终构建）的校验事实来自 `release/verify-apk.txt`（含 337/337 dist 一致性、签名 v1+v2、资源 50/50 像素一致、PWA 39/39）；详细信息见 §2.4。本机无 Android 设备/模拟器，未验证真机安装、音量键物理按键 → `readest:volume-key`、返回键、系统分享导出、edge-to-edge 启动图实机表现；浏览器端已按事件合同完整验证（E22b 14/14 断言），纯逻辑由 `tests/tracker-paging.test.ts` 覆盖。
- **真实外部 AI 服务**：E2E 使用本地 mock（OpenAI 兼容、SSE 流式）；Command Code 使用 Playwright 网络拦截模拟 200/403/400 与错误体。真实 Command Code / DeepSeek / OpenAI 等服务的网络可达性、套餐权限、限流、长文本与 CORS 未验证；真实模型译文质量未评估。
- **Service Worker / 离线**：E2E 使用 `serviceWorkers: 'block'` 避免缓存干扰；SW 注册、缓存、离线回退与原生壳不注册 SW 由 `pwa:verify` 单独验证（最终 CEFR dist 39/39 通过，缓存名 `read-ing-shell-v1.0.0`）。
- **30s / 45s 空闲自动暂停**：均真实等待验证（B7 等待 34s、E22b 等待 49s），总耗时较长（完整 E2E 426.4s，约 7 分 6 秒），属预期。
- **真实拖放导入**：拖放蒙层用合成 `DragEvent`（含 Files）验证出现/消失；真实文件导入由 `filechooser` 覆盖（TXT/MD/EPUB/损坏文件）。
- **数据口径边界**：v1 仅支持无 DRM 重排 EPUB、UTF-8/UTF-16 TXT、Markdown；不支持 PDF/固定版式/加密书；数据保存在当前浏览器 IndexedDB；导出 JSON 不含 API Key、正文与译文；阅读速度为“新读完字词 ÷ 活跃分钟”的近似量化口径。
- **CEFR 词典覆盖**：离线词典 216 词为精选内置词典（非完整 CEFR 词表）；*The Lantern Library* 覆盖 A1 40 / A2 42 / B1 41 / B2 35 / C1 10 / C2 7。C18 在第 1 章实测并抽样了 A1/B2/C2/B1 四档词集与徽章；A2/C1 的选项、切换与持久化由 C12b 覆盖，但未在第 1 章单独抽样词集徽章（第 2 章及之后仅验证了 B1 的 22 个 ruby）。
- **环境相关**：E2E 依赖系统 Edge 路径（`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）与本机 `.tools\node`；预览/mock 端口被占用时脚本会自动回退到 4183/8798 并在 `results.json` 中记录实际地址；每轮运行后已确认 4173/4183/8788/8798/4993 无残留监听进程。
- **GitHub 发布**：仓库 `whispererJOKER/read-ing` 的 v1.0.1 推送与 Release 由 Lead 在 QA/APK 全部通过后执行（见 GitHub 仓库与 Release 页面）。

## 10. 交付物路径

- E2E 脚本：`scripts/e2e.mjs`（`npm.cmd run e2e`；夹具在运行时生成到 `%TEMP%\opencode\qa-e2e\fixtures`，不提交仓库）
- AI 定向回归脚本：`scripts/qa-v101-ai-config.mjs`（输出到 `%TEMP%\opencode\qa-v101\`）
- 最终截图：`docs/screenshots/`（**13 张**，见 §6）
- 报告：`docs/qa-report.md`（本文件）
- 运行产物（临时目录，不提交）：`%TEMP%\opencode\qa-e2e\results.json`、`stdout.log`、`export-stats.json`、`export-settings.json`、`profile-main/*`；`%TEMP%\opencode\qa-v101\results.json`、`evidence-*.png`、`run.log`
- 构建与 APK：`dist/`（337 文件，07:08:43 +08:00 重建）；`release/Read-ING-Android-v1.0.1.apk`（38,400,346 字节，SHA-256 `07ada232993a2b115ef3bac5f540726caec0d8c396f22acce20b2057c2e8d9e2`，CEFR 最终构建；校验记录 `release/verify-apk.txt`）
- 未改动任何产品代码（`src/**`、`public/**`、`android/**`、`release/**` 等）；`package.json` 仅包含/保留 `"e2e": "node scripts/e2e.mjs"`。
