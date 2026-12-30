# Third-Party Notices

Read I.N.G（Readest）的单词透镜（Word Lens）内置词表 `src/lib/wordLensData.json` 是对下列公开数据源的筛选、去重、字段裁剪与重排整理（衍生作品）。再分发本仓库或本文件时，请保留本声明并遵守相应许可。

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
