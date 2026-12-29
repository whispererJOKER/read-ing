# Read I.N.G v1.1.0 · Web QA 验收报告

**结论：v1.1.0 生产构建通过 Web 验收，可交接打包。**

验收对象：`D:\AI\app\reading\dist`。本轮从 `main` 上的 v1.1.0 工作树接手；基准提交 `a3b0af3` 是 v1.0.2，接手时磁盘上的 `dist/` 仍对应旧版。此前开发环境有书库 UI **23/23**、阅读器 **39/39** 的自测证据，后者的高亮样例直接写入 IndexedDB；生产验收改用应用的文件导入入口，两组历史断言不计入本轮通过数。

## 1. 构建与结果

Windows x64，Node v22.14.0，Playwright 驱动系统 Microsoft Edge **159.0.4402.78**（无头）。桌面视口 1440×1000；移动视口 390×844，启用触摸与移动布局模拟，另有 360px、320px 漫画顶栏探测。浏览器 E2E 使用隔离配置并禁用 Service Worker，PWA 单独验证。

- 构建时间：**2026-12-29 13:47:37 +08:00**（`dist/index.html` mtime），递归 **337** 个文件。
- `dist/index.html` SHA-256：`57725f84f63e889709970a937cf3a544f37ed70145ee7114c85b22db20ade51c`。
- 入口：`dist/assets/index-CqTRCP1-.js`（3,512,674 B）与 `dist/assets/index-D4bj9mQX.css`（599,379 B）。Vite 报入口 chunk 超过 1,600 kB 的非阻断警告。

| 命令 | 复测结果 | 主要证据 |
| --- | --- | --- |
| `npm.cmd run typecheck` | 通过，退出码 0 | `typecheck.log` |
| `npm.cmd test` | **13 文件 / 257 项通过**（6.08 秒） | `unit.log`；解析器含 CBZ 自然排序、201 页及 80 MiB + 1 字节拒绝 |
| `npm.cmd run build` | 通过，Vite **8.21 秒** | `build.log`；以上文件指纹 |
| `npm.cmd run e2e` | **28/28 步 / 283/283 断言**（439.7 秒） | `regression/results.json`；未预期 console/page/network 错误 0，Recharts 警告 0，放行 6 条故意触发的异常，30 次本地 mock AI 请求 |
| `node scripts/qa-v110-web.mjs` | **7/7 步 / 57/57 断言**（39.4 秒） | `features/results.json`；预览响应匹配最终 `dist/index.html` 哈希，未预期异常 0 |
| `node scripts/qa-v101-ai-config.mjs` | **8/8 步 / 53/53 断言**（27.2 秒） | `ai/results.json`；备用 mock 端口 8798，实际探测请求不带 Command Code 专用头 |
| `npm.cmd run pwa:verify -- http://127.0.0.1:4283` | **39/39** | `pwa.log`；manifest、图标、SW 激活、入口 JS/CSS 及 23 个运行时静态资源缓存、离线导航与模拟原生壳不注册 SW |

复现（在工作树根目录运行；PWA 验证使用启动后独立的 PowerShell 窗口）：

```powershell
$env:Path="$PWD\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run e2e
node scripts/qa-v110-web.mjs
node scripts/qa-v101-ai-config.mjs

# 窗口 1
npm.cmd run preview -- --host 127.0.0.1 --port 4283 --strictPort
# 窗口 2（同样设置便携 Node 路径）
npm.cmd run pwa:verify -- http://127.0.0.1:4283
```

本机日志与机器可读明细位于 `%LOCALAPPDATA%\Temp\opencode\qa-v110\`；三个浏览器脚本负责启动、关闭各自的服务。专项脚本固定使用 4273，通用 E2E 和 AI 定向会选择本机可用的预览与 mock 端口。

## 2. 新功能浏览器验收

| 场景 | 断言 | 关键实测 |
| --- | ---: | --- |
| 文件导入与切章 | 18 | 文件选择器导入 `.html`、`.htm`、`.fb2`、`.cbz`，4 条成功通知，书架从 3 本示例到 7 本；角标正确，HTML/HTM 与 FB2 从封面打开读到首章正文、作者正确、经目录切换第二章。HTML 的脚本与远程图不进入正文；201 页 CBZ 显示上限提示且未入架。 |
| 真实文档代码块 | 7 | HTML 的 JavaScript、Python、无语言声明 CSS 样例均生成 token；独立导入 Markdown 的 JS/Python 围栏也按声明高亮。纸感、护眼、夜间的代码背景实测 `rgb(245,239,228)`、`rgb(239,223,194)`、`rgb(36,40,45)`。 |
| CBZ 阅读 | 7 | ZIP 内按 `p10,p2,p1` 写入，读出 `p1,p2,p10`（解码后的原始宽度依次为 600、640、680px，用来识别页面）。封面等于 `p1`；漫画无段落操作、透镜或首字下沉。合成 `readest:volume-key` 先滚动长页，再翻到第 2 页，上一页事件返回 `p1`；目录可直接切到末页。 |
| 书内搜索 | 7 | `LANTERN` 命中 2 条，片段用 `<mark>`；点击跨章结果关闭抽屉，进入第 5 章第 6 号段落（段落顶约 525px），短时闪亮后清除。抽屉打开时合成音量事件不会翻页；空态、清空与 Esc 验证通过。中文「阅读」命中 17 条、跨 6 章。 |
| 维基查词 | 10 | 词典打开时不请求，点击后出现加载状态；`warning` mock 成功摘要裁到 280 字符并带正确外链；切词后不复用摘要；`invitation` 模拟 404，`quay` 模拟 500，`harbor` 模拟网络失败；三种回退均保留本地释义并提供对应的维基搜索链接。 |
| 移动端 | 6 | 390×844 触摸搜索面板全宽，点结果可跳转并闪亮；长摘要面板完整位于视口；通过文件选择器实际导入并从封面打开 CBZ，页面无横向溢出。360px / 320px 漫画顶栏保留章节标题、进度条和所有按钮。 |
| 异常汇总 | 2 | 未预期 console error、pageerror、失败请求和 HTTP 错误 **0**；预期异常共 **6 条事件**，来自模拟 HTTP 404、500 和一次网络失败（各有一条网络记录及一条控制台记录）。 |

## 3. 回归与修复

`scripts/e2e.mjs` 用真实文件和真实浏览器交互覆盖旧格式 TXT（含真实 GBK 字节）/ Markdown / EPUB、书架、阅读设置、计时／空闲暂停／刷新恢复、划线／笔记／书签、词表与排版、单段与整章 AI 翻译（流式、缓存、取消、401 重试、多语言）、阅读报告与 IndexedDB 数字核对、导出脱敏、重置统计、键盘与浏览器模拟音量键、移动端继续阅读。全局异常检查放在移动步骤之后。命令中的本地 mock 使用测试数据，Command Code 流量用 Playwright 拦截。

生产 QA 实证后修复了两处产品问题：

1. `src/lib/parsers/html.ts`：正常导入把有 `language-*` 声明的代码块和未声明的代码块都重建成无类 `<code>`，导致始终走自动识别。共享抽取器现在只保留合法的语言类；已有 Markdown 单测补充类名断言，另以真实 HTML 与 Markdown 文件在生产预览中验证。
2. `src/styles/reader.css`：首次全量 E2E **27/28 步、282/283 断言**，唯一失败是 390px 阅读器存在缓存译文时，新增搜索按钮与 AI 计数挤窄章节标题。移动端将计数放到 AI 按钮角上，复测标题区宽 40px、按钮均在视口内；≤360px 保留顶部进度条，省去旁边占位的数字胶囊。

QA 脚本同步 v1.1.0 界面版本和六格式文案，输出与 v1.0.2 证据分开。AI 定向首次失败 2 项，原因是请求监听硬编码 8788、实际使用备用 8798；改用实际 mock origin 后通过 53/53，产品 AI 逻辑无改动。

## 4. 截图

`docs/screenshots/` 保留 README 引用的原文件名并由最终回归重拍；专项证据添加 `v110-` 前缀。默认 1440×1000 或移动 390×844；`stats.png`、`settings-ai.png` 是全页，`settings-english.png` 是卡片。

- **回归 13 张**：`library.png`、`library-import.png`、`reader.png`、`reader-dark.png`、`reader-notes.png`、`reader-translation.png`、`reader-word-lens.png`、`stats.png`、`settings-ai.png`、`settings-english.png`、`mobile-library.png`、`mobile-reader.png`、`mobile-stats.png`。
- **专项 15 张**：导入与阅读 `v110-library-import.png`、`v110-fb2-reader.png`；三主题 `v110-code-paper.png`、`v110-code-sepia.png`、`v110-code-dark.png`；漫画 `v110-cbz-page-1.png`、`v110-cbz-page-2.png`、`v110-mobile-cbz.png`；搜索 `v110-search-results.png`、`v110-search-jump.png`、`v110-mobile-search.png`；维基 `v110-wiki-success.png`、`v110-wiki-404.png`、`v110-wiki-network.png`、`v110-mobile-wiki.png`。

## 5. 边界与交接

- CBZ 上限 200 页、未压缩图片字节总和 80 MiB（界面文案「80 MB」）。网页实际选择 201 页文件验证页数拒绝；字节上限由单测验证，没有在浏览器上传满 80 MiB 的压缩包。搜索最多显示前 100 条所匹配的段落；大书性能未专项压测。
- 未访问真实维基或 AI 上游，故不验证外网可达性、CORS、套餐／限流和译文质量。PWA 确认浏览器离线回退与模拟 Capacitor 壳，未执行安装或跨版本升级。未测试其他浏览器引擎、真机、Android WebView、物理音量键桥接与 iOS Safari。
- Android 打包、签名、APK 与发布由对应负责人处理。交接给打包端的是本报告指纹所指的 `dist/`；Web QA 不包含 APK 或发布操作。
- 历史：v1.0.2 的 232 项单测、283 项 E2E 及 APK 记录属于旧产物，详见基准提交 `a3b0af3` 中的本报告旧版。
