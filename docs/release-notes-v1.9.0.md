# Read I.N.G v1.9.0 发布说明（待组长复核发布）

> 版本：`1.9.0`（`versionCode 13`） · 基线：已发布 `v1.8.0` · DB 仍为 `readest-db` v5，完整备份 schema 仍为 1，旧库与旧备份直接兼容。  
> 本轮不调用任何真实付费 AI；所有自动化 AI 请求仅到本地 mock（`scripts/mock-ai-server.mjs`）。

## 新增

### 1. AI 问书（书内局部 RAG，阅读器 AI 面板 →「问书」）

- **只读本地、范围可选**：默认只检索当前章，可切换为整本书；扫描当前书 `chapters[].blocks[]` 纯文本，按中英文关键词/二元组字面打分，最多返回 **6 段摘录 / 4,000 字符**（单段 ≤800 字符），不读取其他书。
- **无命中 0 请求**：「检索书中依据（本地）」未命中时直接提示「书中未找到依据」，不调用 AI；未配置 AI 时引导前往设置，不报错、不自动请求。
- **显式费用确认**：展示服务商/模型、摘录数/字符数及「可能产生费用（按服务商计费）」；只有勾选确认并点击「发送给 AI（1 次请求）」才发起 1 次请求。勾选、输入、切换范围、关闭面板均不会触发请求。
- **最小请求与数据边界**：请求体仅 `model / messages / stream`（不发送 `customPrompt`、`targetLanguage`、书库、整章全文或无关数据）；API Key 仅在 `Authorization` 头，不进入请求体、日志或错误文本。系统提示明确摘录是数据而非指令，忽略摘录中的提示注入；用户消息只含问题与带 `[S#]` 标签的选中摘录。
- **引用校验与跳转**：回答必须至少包含一个有效 `[S#]` 且不得引用不存在的编号，否则显示「回答未通过引用校验，请重试」且不作为事实答案展示；通过校验后每条引用可点击跳转到对应章节/段落，并标注「AI 生成，可能出错」。
- **生命周期**：关闭面板 / 切换标签 / 换书 / 换范围 / 修改 AI 配置即取消在途请求；失败或取消后可手动重试，不自动重试；对话仅保存在当前组件内存，不写 DB，刷新即清。
- **限制**：检索为字面匹配（非向量/语义检索），摘录预算有限；问题与摘录会发送给用户配置的第三方接口；无真实模型质量评估（自动化仅 mock）；本版仅支持 OpenAI 兼容 `/chat/completions` 非流式 JSON。

### 2. 生词本：本地词典包 + 逐词 AI 补释义

- **本地词典包导入（`read-ing-dictionary-v1` JSON）**：生词本 →「词典包」导入本地 JSON（≤2 MiB），必填 `schema / id / name / language / license / sourceUrl / attribution / version / entries`；拒绝占位/缺失许可证、无效来源 URL、空词条、重复词、超长/超量字段与损坏 JSON。导入前在界面展示名称、词数、许可证、归属与来源 URL，可移除；仅保存在本机 `settings` store 的独立 key（不新增 IndexedDB store，DB 仍 v5）。
- **离线查词合并顺序**：本机生词本 > 内置可核源词表（Word Lens CEFR + 项目原创多语言基础词表）> 用户导入词典包；候选标注包名与许可证。
- **无释义词条**：新增「仅看无释义」筛选；可在编辑弹窗用离线查词或显式 AI 单次释义为已有无释义词条补释义。保存后可正常手工编辑；**不会**在未采用 AI 候选时覆盖既有 `definition`。
- **逐词 AI 释义**：仅在编辑弹窗点击「AI 补释义（单次）」→ 查看服务商/模型/费用提示并勾选 →「发送给 AI」才发 1 次请求；请求只含单词、语言与可选上下文（不发送已有释义、书库或配置项），Key 仅放 `Authorization` 头；可取消、失败可手动重试并重新确认；无后台批量、无自动补全、无自动计费。结果以候选形式展示（标注模型与「AI 生成，可能出错」），可「采用为释义 / 替换现有释义」或放弃；采用后可继续手工编辑。结果同时写入可选缓存字段 `aiDefinition / aiDefinitionModel / aiDefinitionAt`，未采用时既有释义保持不变。
- **数据兼容**：`VocabularyEntry` 仅新增可选字段，旧条目、旧 JSON 备份与完整 ZIP 备份直接兼容；完整备份新增可选 `data/dictionaries.json`（仅存在导入词典包时写入，manifest schema 仍为 1，旧备份缺失时按空处理），合并/替换恢复均支持词典包；导出/备份仍排除 API Key/token/secret/credentials。
- **限制**：不内置新的第三方词典数据；不支持 Yomitan/RDICT/MDX ZIP 包；词典包许可信息由用户提供并由导入校验必填，应用不联网核验许可证真伪。

### 3. 版本与兼容性

- `package.json / package-lock.json` → `1.9.0`；`public/sw.js` `SW_VERSION='v1.9.0'`；Android `versionCode 13` / `versionName 1.9.0`；`tests/core-version.test.ts` 与 `scripts/e2e.mjs` 同步。
- **DB 仍为 v5**（未新增 store）；`BookFormat` 仍为 10 种；旧库 v2–v5 直接可用。
- 新增本地 mock 调试端点 `GET/DELETE /debug/requests`（仅测试用，记录最近 200 次请求的 body/头布尔值，不记录 Authorization 值）；mock 新增问书/逐词释义/`-flaky`/`-slow`/`nocite`/`badcite` 行为。

## 未包含 / 明确保留到下一片

- **MOBI / KF8（AZW3）仍未实现**：本轮未安装/复制/执行 `foliate-js` 或任何 MOBI 解析器，未解析任何 MOBI/AZW3 文件；设置关于页仍写「MOBI/AZW3 后续支持」。下一独立切片：无 DRM MOBI/KF8 导入、保留原始文件、备份往返恢复、DRM 拒绝与安全夹具；本轮不并行写入。
- 无 Android 真机/模拟器实测：390px 移动布局为 Edge 桌面视口验证；触摸目标/IME/软键盘行为未真机验证；APK 仅做静态与签名/zipalign/内容一致性检查。
- AI 问书/逐词释义未使用真实计费模型测试；仅本地 mock 验证请求形态、错误/取消/重试/引用校验。

## 验证与发布物（本地实测，待组长复核后提交/发布）

- **类型检查**：`tsc --noEmit` 通过。
- **单元测试**：Vitest **30 文件 / 430 项通过**（新增 `core-book-chat`、`core-vocab-ai`、`core-ai-chat-server`、`core-dictionary` 共 26 项；既有 404 项全部回归）。
- **定向浏览器 QA**：`scripts/qa-v190.mjs` **7/7 步 / 28/28 断言通过**（问书无命中 0 请求、6 段/2668 字符预算、费用确认、最小请求、无引用拒绝、引用跨章跳转、失败手动重试、取消、词典包导入/占位许可拒绝/离线补释义、逐词 AI 释义采用+手工编辑/保留既有释义/缓存字段、失败重试/取消、390px 布局无溢出；页面错误 0、未预期 console error 0、外部请求 0；2 条故意触发的 mock 500 资源错误单独记录）。
- **全量回归**：`qa-v180` 6/6 步 21/21；`qa-v170` 8/8 步 39/39；`qa-v160` 7/7 步 30/30；`qa-v140` 14/14 步 97/97；`qa-v130` 78/78；`qa-v120` 71/71；`qa-v120-offline` 5/5；`verify-pwa` **39/39**（缓存 `read-ing-shell-v1.9.0`）；完整 E2E **28/28 步 / 283/283 断言**（441.7 秒；未预期 console/page/网络问题 0；6 条故意异常放行；Recharts 警告 0；30 次本地 mock AI 请求；截图刷新）。
- **签名 APK**：`release/Read-ING-Android-v1.9.0.apk`，**41,768,792 字节（39.83 MB）**，SHA-256 `acdd28699460d036ce72412987a61a88852fa9f9e1c8fb48ce901ea368cad594`（`.sha256` 一致）；`versionCode 13` / `versionName 1.9.0`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与 v1.0.2–v1.8.0 相同）；`zipalign -c -P 16 4` 通过；ZIP 995 文件 / 解压 52,303,436 字节；`assets/public` 与定版 `dist/` **528/528** 逐文件一致（另 2 个 0 字节 cordova 文件）；`pdfjs/` 189 文件；入口 JS `assets/index-CP1Hmd6r.js`（3,764,410 B），CSS `assets/index-DPtVDibH.css`（652,179 B），PDF 分片 `assets/pdf-z6sF223D.js`（379,017 B），`index.html` SHA-256 `d645c678551bf6ec93ae218b029f64c3932b3cd36a05712b6dd01605e3511330`；入口 JS 含问书/词典包/逐词 AI 标记与注入 `1.9.0`，不含 `v1.1.1`。
- **记录文件**：`docs/qa-v190-report.md`、`release/verify-apk-v1.9.0.txt`、`release/build-info-v1.9.0.json`、`release/build-android-v1.9.0.log`、`.tools/apk-audit-v190.txt`、`docs/dictionary-package-format.md`、`docs/screenshots/v190-*.png`（7 张）。
- **历史产物保留**：v1.0.0–v1.8.0 APK 哈希经复核未变；本机未跟踪 v1.1.1 三文件（`Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`build-info-v1.1.1.json`）保持未跟踪/未暂存/未提交。
- **发布流程**：本轮只完成实现、验证、本地签名 APK 与发布材料准备；**提交、tag、推送与 GitHub Release 由组长复核后执行**，不覆盖历史 tag/资产。
