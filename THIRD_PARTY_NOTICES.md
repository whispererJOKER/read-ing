# Third-Party Notices

Read I.N.G（Readest）的单词透镜（Word Lens）内置词表 `src/lib/wordLensData.json` 是对下列公开数据源的筛选、去重、字段裁剪与重排整理（衍生作品）。再分发本仓库或本文件时，请保留本声明并遵守相应许可。

## FreeDict+WikDict eng-zho 内置英汉词典（v1.11.0）

- **作品**：English-中文 (Zhōngwén) FreeDict+WikDict dictionary（`eng-zho`），由 WikDict 基于 Wiktionary.org 数据（经 DBnary）自动生成；FreeDict 项目维护。
- **来源**：<https://download.freedict.org/generated/eng-zho/eng-zho.tei>（项目主页：<https://freedict.org/downloads/>）。
- **固定版本与校验**：edition `2026.12.07`（日期 2026-12-07，归档发布 2026-12-08）；源文件 **9,261,275 字节**，SHA-256 `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797`；源文件范围 19,345 个词头。
- **许可**：**Creative Commons Attribution-ShareAlike 4.0 International（CC BY-SA 4.0）**，<https://creativecommons.org/licenses/by-sa/4.0/>。许可原文随数据保存在 `public/dict/freedict-en-zh/LICENSE-CC-BY-SA-4.0.txt`；完整归属、修改说明与来源校验记录见 `public/dict/freedict-en-zh/NOTICE.md`。
- **归属/版权**：Copyright (C) 2002-2026 Wiktionary contributors；Copyright (C) 2014-2026 Karl Bartel (WikDict)；FreeDict project。Wiktionary 作者列于各词条页面历史（`https://LANGUAGE.wiktionary.org/wiki/WORD`）。数据来自 Wiktionary.org（DBnary，Gilles Sérasset 2015）。
- **本项目修改（衍生作品，同样按 CC BY-SA 4.0 提供）**：由 `scripts/build-freedict-en-zh.mjs` 从上述固定 TEI 确定性生成（脚本提取前校验字节数、SHA-256、edition、词头数与许可头，不下载数据、不修改源文件）。仅提取 `<orth>`、`<pos>` 与中文 `<quote>` 译文；清理 XML/TEI 标记与实体；词头 NFKC/小写归一化并按首字母分片；合并重复词头/词性、去重译文、过滤无中文译文的词条，每个词性最多保留 6 条译文；输出 `public/dict/freedict-en-zh/{a..z,other}.json`、`manifest.json` 与 `public/dict/precache.json`。**未由本项目机器翻译、改写或编造释义**，不包含源数据中的英文释义。
- **实际产物**：**18,102 个归一化词头 / 19,271 个词性义项 / 25,823 条中文译文**；27 个分片 JSON 共 **1,087,858 字节**，另 `manifest.json` 3,726 字节、`public/dict/precache.json` 884 字节；随分发包保留 `NOTICE.md` 与 CC BY-SA 4.0 原文。与 Word Lens 归一化词集合（8,219 个唯一词形）交集 4,665，新增覆盖 13,437 个词头。
- **运行时**：`src/lib/bundledDictionary.ts` 仅按查询词首字母从同源静态路径 `dict/freedict-en-zh/<shard>.json` 按需加载分片（PWA 由 Service Worker 安装时预缓存全部 28 个 JSON；Android APK 随 `assets/public/dict/` 打包），不访问外站、不调用 AI、不收费；查询优先级低于本机生词本、Word Lens CEFR / 原创基础词表与用户导入词典包，候选标注 `FreeDict+WikDict 英汉词典 · CC BY-SA 4.0`。
- **测试/审计**：`tests/core-bundled-dict.test.ts` 校验 manifest/分片/字节数/义项、许可与归属文件、按需分片请求与数据源固定哈希；`scripts/qa-v1110.mjs` 与 `scripts/verify-pwa.mjs` 在 Edge 中断言按需加载、来源标注、断网可用与 APK 静态审计。再分发本数据或其衍生 JSON 时必须保留本声明、`NOTICE.md`、许可原文与相同方式共享要求。

## WordMaster Word Lists

- 来源：<https://github.com/lratusa/wordmaster-wordlists>（English CEFR 列表：`english/cefr_a1.json` … `english/cefr_c2.json`）
- 许可：README 声明为 MIT License。
- 用途：提供词条、中文释义（`translation_cn`）、词性、音标（`phonetic`）与例句（`examples`）；并由其汇集 CEFR 分级信息。

## CEFR-J Vocabulary Profile（A1–B2）

- 版权：© Tono Laboratory, Tokyo University of Foreign Studies (TUFS)。
- 说明：CEFR-J Vocabulary Profile 可供研究与商业用途使用，但须署名 Tono Laboratory, TUFS / CEFR-J。
- 用途：`src/lib/wordLensData.json` 中 A1–B2 词条的 CEFR 等级归属。

## Octanove Vocabulary Profile（C1–C2）

- 许可：Creative Commons Attribution-ShareAlike 4.0 International（CC BY-SA 4.0），<https://creativecommons.org/licenses/by-sa/4.0/>。
- 用途：`src/lib/wordLensData.json` 中 C1–C2 词条的 CEFR 等级归属。

## 衍生数据说明

- `src/lib/wordLensData.json` 由 `scripts/build-wordlens-data.mjs` 从上述数据自动生成：仅保留单词词条，剔除了短语、功能词与常见虚词，同一单词取最低 CEFR 等级，并压缩为 `word / phonetic / level / pos / zh / exEn / exZh` 字段。
- 其中源自 Octanove Vocabulary Profile（C1/C2）的部分按 CC BY-SA 4.0 相同方式共享；源自 CEFR-J Vocabulary Profile（A1–B2）的部分保留对 Tono Laboratory, TUFS 的署名；中文释义、音标与例句来自 WordMaster Word Lists。
- `src/lib/wordLensCurated.ts` 为本项目原创的补充词表（用于覆盖 WordMaster 未收录的词条与不规则屈折别名），与上述数据在运行时合并。

## 多语言基础词表与离线候选聚合（v1.5.0）

- `src/lib/lexiconData.ts` 为本项目原创的多语言基础词表（中文 / 日语 / 韩语 / 法语 / 德语 / 西班牙语 / 俄语 / 少量英语常用词，约 64 条），随仓库以项目自身许可证提供，**不是第三方词典，也不声称完整或“最全”**。
- 离线词汇候选聚合（`src/lib/lexicon.ts`）按需合并：用户本机生词本、上述原创基础词表、`src/lib/wordLensData.json`（WordMaster / CEFR-J / Octanove，许可与署名见上）以及用户在 v1.9.0 主动导入的本地词典包（`read-ing-dictionary-v1` JSON，候选标注包名与许可证）；英语候选保留 CEFR 等级并标注来源。
- 本轮（v1.9.0）**未新增**第三方词典数据或词典组件；未内置受版权保护词典；导入的词典包由用户自行提供，必须声明许可证、来源 URL 与归属，仅保存在本机，不随仓库分发。`tests/fixtures/dictionary-fixture.json` 为本项目原创测试夹具（CC0-1.0）。Yomitan/RDICT/MDX 等自定义词典格式导入仍为后续 backlog，引入前须逐项核验 LICENSE/NOTICE 并更新本文件。

## JSZip（完整本地备份与 CBZ/EPUB 夹具）

- 来源：<https://github.com/Stuk/jszip>（npm 包 `jszip`，当前使用 3.10.2）。
- 许可：MIT License（Copyright © 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso）。
- 用途：生成/解析本地完整 ZIP 备份、CBZ 漫画压缩包与 DOCX（OOXML）导入的 ZIP 解包；服务端 QA 脚本仅用于测试夹具。ZIP 备份与 DOCX 的路径/重复条目/大小/压缩比/哈希校验为项目独立实现。

## DOCX / RTF 导入（v1.6.0）

- `src/lib/parsers/docx.ts`、`src/lib/parsers/rtf.ts`、`src/lib/parsers/rich.ts` 为本项目**原创独立实现**，未复制 Readest（AGPL-3.0）或任何第三方解析器源码，未新增第三方依赖。
- DOCX 解析复用已有 MIT 许可的 JSZip 读取 OOXML 包内的 XML 部件（`word/document.xml`、`word/styles.xml`、`docProps/core.xml`），并复用项目自身的 ZIP 安全校验（路径穿越/重复条目/大小/压缩比）；不支持加密 DOCX、旧版 `.doc` 与图片/页眉页脚导入。
- RTF 解析为自写单遍扫描器（分组、`\uN` Unicode、`\'hh` 代码页转义、`\ansicpg`、标题/列表/粗斜体下划线、跳过字体表/图片/域指令等），不依赖第三方 RTF 库；不导入图片与表格。
- 「粘贴文本」导入仅使用浏览器内建 `File` / `TextEncoder`，在本地以 TXT 格式入库，不联网。

## 书库离线全文搜索（v1.7.0）

- `src/lib/search.ts`（`searchLibrary` / `getLibrarySearchScope` 以及既有 `searchBook` 的摘要截取复用）、`src/components/LibrarySearchPanel.tsx`、`src/components/SnippetMark.tsx` 与 `src/pages/LibraryPage.tsx` 的搜索入口均为本项目**原创独立实现**，未复制 Readest（AGPL-3.0）或任何第三方应用的源码、界面文本、素材或索引实现。
- 搜索直接扫描本机 IndexedDB `books` 中已保存的章节正文，使用与书内搜索一致的字面子串匹配（`String.prototype.toLowerCase` + `indexOf`）、内存 `WeakMap` 小写文本缓存、`AbortSignal` 分片让出主线程（`MessageChannel` / `setTimeout`），**未新增任何第三方依赖、索引服务、分词库或词典数据**，全程不联网。
- 新功能不改变数据库 schema（仍为 DB v5），不需要新增数据源许可核验；本文件其余第三方数据/组件声明保持不变。

## v1.8.0：移动导航、IME 搜索修复与可见文案整理

- **未新增任何第三方依赖、词典数据、MOBI/KF8 解析器或 AI 能力**；未改变项目许可证，也未改动原有数据源许可声明。
- `src/components/Layout.tsx` / `src/styles/layout.css`（底部 4 项同一行）、`src/components/LibrarySearchPanel.tsx` / `src/pages/LibraryPage.tsx`（IME 组合输入即时更新与旧查询取消）、各页面可见文案精简均为本项目**原创独立实现**，未复制 Readest（AGPL-3.0）或任何第三方应用的源码、界面文本或素材；`tests/core-library-search-ui.test.tsx` 与 `scripts/qa-v180.mjs` 为原创测试。
- **MOBI/KF8 仅做方案评估，未引入/捆绑代码**：评估过 `foliate-js` 1.0.1（npm 包元数据声明 MIT，含 `mobi.js`），但本轮未安装、未复制其代码，也未解析任何 MOBI/AZW3 文件；如后续采用，须先固化 LICENSE 原文、审计 PalmDB/MOBI/KF8 解压与 DRM 检测边界、补齐有效样例与恶意输入测试，并更新本文件。加密/DRM 电子书明确不支持。
- v1.8.0 的**AI 就本书对话、逐词 AI 释义、授权词典包导入**当时均为后续工作，未加入运行时能力，也未新增付费请求或云服务（已在 v1.9.0 实现，见下节）。

## v1.9.0：AI 问书、逐词 AI 释义与本地词典包导入

- **未新增任何第三方运行时依赖、第三方词典数据、MOBI/KF8 解析器或云服务**；未改变项目许可证，也未改动原有数据源许可声明。
- `src/lib/aiChat.ts`、`src/lib/bookChat.ts`、`src/components/reader/BookChatPanel.tsx`、`src/lib/vocabAi.ts`、`src/lib/dictionaryPackages.ts`、`src/components/VocabularyPanel.tsx` 的新增功能均为本项目**原创独立实现**，未复制 Readest（AGPL-3.0）或任何第三方应用的源码、界面文本或素材。
- AI 问书与逐词释义仅通过用户既有 OpenAI 兼容配置发起显式、单次、可取消的请求；自动化测试与 QA 仅访问 `scripts/mock-ai-server.mjs` 本地 mock，不调用真实计费模型。发送内容只含问题/单词与本地检索摘录，书中内容以数据边界包裹，不作为指令执行；API Key 仅置于 Authorization 请求头，不写入请求体、日志或错误文本。
- `read-ing-dictionary-v1` 为项目原创 JSON 词典包格式，只读取用户主动选择的本地 JSON 文件（≤2 MiB），不执行脚本、不联网；许可/来源/归属为必填并展示。仓库不内置任何新词典数据；`tests/fixtures/dictionary-fixture.json` 为原创 CC0-1.0 测试夹具。
- **MOBI/KF8 仍未实现**：本轮未安装、未复制、未执行 `foliate-js` 或任何 MOBI/KF8 解析器，也未解析 MOBI/AZW3 文件；加密/DRM 电子书明确不支持。MOBI 无 DRM 导入、保留原始文件与备份往返恢复为紧接的下一独立切片，须先完成许可原文固化、解析器边界/DRM 拒绝/恶意夹具与全链路 QA 后再宣称支持。

## v1.10.0：无 DRM MOBI 6 导入（原创解析器；foliate-js 仅审计、未捆绑）

- **未新增任何第三方运行时依赖、第三方书籍数据、字体或云服务；未改变项目许可证。** `src/lib/parsers/mobi.ts`（PalmDB/MOBI 6/EXTH/NCX/PalmDOC 解析、安全边界与 HTML 预处理）、`tests/core-mobi.test.ts`、`scripts/generate-mobi-fixtures.mjs`、`scripts/qa-v1100.mjs` 均为本项目**原创独立实现**，未复制 Readest（AGPL-3.0）或任何第三方解析器源码。实现依据公开的 PalmDB、PalmDOC、MOBI 6/EXTH、INDX/TAGX/CNCX 格式说明与自行构造的夹具验证。
- **候选组件 foliate-js 许可与依赖审计（仅审计，未安装、未捆绑、未执行其代码）**：
  - 包：`foliate-js@1.0.1`（npm registry tarball `https://registry.npmjs.org/foliate-js/-/foliate-js-1.0.1.tgz`，`dist.integrity` 为 `sha512-Cj4h2ub5aVA+yUgbhvVhCyxwi0GPF4pyNBa6Lw9+6WKY1ReBxipItn2kEBO6u7Vu/xYXjK711R74+t+yW/0u5w==`，tarball SHA-256 `e8f55b3d6d9467e875274d6147be5db42034e91ba0e5bd6a446a6704ea6b43b9`）；仓库 <https://github.com/johnfactotum/foliate-js>。
  - 许可：npm `license` 字段与包内 `LICENSE` 原文一致为 **MIT License**（Copyright (c) 2022 John Factotum）。若未来复用，必须固定版本、随分发保留 LICENSE 原文并在本文件记录改动。
  - 对应源码：包内 `mobi.js`（46,799 字节，SHA-256 `ad291b8d798014724c27fae554470d654796b994f3245ec0a4d4059c78d1ec84`）。审计确认该文件为自包含实现（文件内无 `import`，不依赖包内其他模块），其使用的浏览器 API 为 `DOMParser`/`XMLSerializer`/`TextDecoder`/`Blob`/`URL`；包级运行时依赖仅 `construct-style-sheets-polyfill ^3.1.0`（`mobi.js` 未引用，本项目**未安装/未打包**该依赖），其余 `@zip.js/zip.js`、`fflate`、`rollup` 等均为构建/开发依赖，不进入本项目。
  - 未采用原因：审计发现 `mobi.js` 的 PalmDOC/INDX/CDIC 读取未对所有长度、记录偏移、回指与解压输出设置严格预算，且会直接处理 KF8 与字体/媒体资源；与本切片要求的恶意输入拒绝边界不一致。因此本轮仅复用公开格式知识并自写受限解析器，**未复制、改写或分发 foliate-js 的任何源码**。
- **测试夹具**：`tests/fixtures/sample-original-zh.mobi`（PalmDOC/UTF-8/NCX 目录/封面与正文 PNG 插图）、`sample-original-cp1252.mobi`（PalmDOC/Windows-1252/标题切章）、`sample-original-raw.mobi`（压缩类型 1）、`sample-kf8-reject.azw3`（版本 8 拒绝夹具）及 `mobi-fixtures.json` 均为本项目原创，使用 `scripts/generate-mobi-fixtures.mjs` 生成，以 **CC0-1.0** 随仓库提供；文本、插图与二进制结构不含任何第三方作品。
- **真实样本交叉验证（未入库）**：本地临时目录下载 Project Gutenberg #1342 *Pride and Prejudice* 的 `.mobi`（MOBI 6/PalmDOC/UTF-8/NCX，1,827,576 字节）与 `-kf8.mobi`（KF8/version 8，1,940,532 字节）做只读验证：前者解析为 64 章/130,940 词/封面，后者被明确拒绝为 KF8/AZW3；两者均未纳入仓库或 APK。
- **明确边界**：仅支持无 DRM 的 MOBI 6（PalmDOC 压缩类型 1/2，文本编码 UTF-8 / Windows-1252 / GBK / Big5）；不支持 DRM/加密、KF8/AZW3（version >= 8）、HUFF/CDIC（17480）、字体/音频/视频/远程资源；不提供任何 DRM 绕过。导入的 MOBI 文件仅保存在本机 IndexedDB，不联网。

## highlight.js

- 来源：<https://github.com/highlightjs/highlight.js>
- 许可：BSD-3-Clause License（Copyright © 2006, Ivan Sagalaev and contributors）。
- 用途：阅读器代码块语法高亮（运行时依赖 `highlight.js`）。

## PDF.js（pdfjs-dist）

- 来源：<https://github.com/mozilla/pdf.js>（npm 包 `pdfjs-dist`，当前使用 4.10.38 legacy 构建）。
- 许可：Apache License 2.0。
- 用途：本地 PDF 导入校验、元数据读取与阅读器逐页 canvas 渲染；随应用打包的 worker、CMaps 与标准字体位于 `public/pdfjs/`（由 `scripts/copy-pdfjs-assets.mjs` 从 `pdfjs-dist` 复制，许可证见 `public/pdfjs/LICENSE`）。

## Android 系统 TTS

- 使用 Android 平台自带的 `android.speech.tts.TextToSpeech`（通过本地 Capacitor 插件 `NativeTts` 调用），不依赖第三方 SDK；Web 端降级使用浏览器 Web Speech API。
