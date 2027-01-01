# 内置离线英汉词典（FreeDict+WikDict eng-zho，v1.11.0）

> 自 v1.11.0 起，Read I.N.G 随应用分发一份裁剪自 **FreeDict+WikDict eng-zho** 的离线英汉词典。数据许可为 **CC BY-SA 4.0**，归属、修改说明与许可原文随数据保存在 `public/dict/freedict-en-zh/NOTICE.md`、`public/dict/freedict-en-zh/LICENSE-CC-BY-SA-4.0.txt`，并在根目录 `THIRD_PARTY_NOTICES.md` 声明。

## 1. 数据来源、许可与完整性（已实测）

| 项目 | 值 |
| --- | --- |
| 源作品 | English-中文 (Zhōngwén) FreeDict+WikDict dictionary (`eng-zho`) |
| 来源 URL | <https://download.freedict.org/generated/eng-zho/eng-zho.tei>（<https://freedict.org/downloads/>） |
| edition / 日期 | `2026.12.07` / 2026-12-07（发布 2026-12-08） |
| 源文件 | 9,261,275 字节；SHA-256 `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797` |
| 源词头 / 解析 entry | 19,345 / 19,345（脚本校验） |
| 许可 | CC BY-SA 4.0（Copyright (C) 2002-2026 Wiktionary contributors；Copyright (C) 2014-2026 Karl Bartel (WikDict)；FreeDict project） |
| 生成脚本 | `scripts/build-freedict-en-zh.mjs`（确定性、离线；先校验源哈希/字节数/版本/词头数/许可头，不下载数据） |
| 产物 | `public/dict/freedict-en-zh/`：`manifest.json` + 27 个分片（`a.json`…`z.json`、`other.json`）+ `NOTICE.md` + `LICENSE-CC-BY-SA-4.0.txt`；`public/dict/precache.json` |

**复现验证**：以 `.tools/freedict/eng-zho.tei` 为输入运行 `node scripts/build-freedict-en-zh.mjs --input .tools/freedict/eng-zho.tei --out <临时目录>`，生成 28 个 JSON 与 `precache.json`，与仓库 `public/dict/freedict-en-zh/*.json` 及 `public/dict/precache.json` 逐文件 SHA-256 一致（28/28 相同、0 差异、precache 完全相同）。未重新生成仓库文件。

**实际词条/覆盖**：
- **18,102** 个归一化词头（输出前 19,345 个源 entry 中过滤 38 个空/超长词头、56 条非中文 quote；合并 1,205 个重复词头、移除 1,203 条重复 quote；无中文译文的词条被丢弃）。
- **19,271** 个词性义项、**25,823** 条中文译文（每个词性最多 6 条译文）。
- 27 个分片 JSON 合计 **1,087,858 字节**（1.04 MiB）；`manifest.json` 3,726 字节；`public/dict/precache.json` 884 字节；含 NOTICE/LICENSE 的 `public/dict/` 合计 **1,115,237 字节**（1.06 MiB）。
- 与现有 Word Lens 归一化词集合（8,219 个唯一词形，对应 8,276 个词条）交集 **4,665**，为内置词表新增 **13,437** 个英语词头覆盖（例如 `futile`、`ubiquitous`、`taxonomy`、`quill`、`velvet`、`gargoyle` 等 CEFR 词表外词）。
- 所有分片逐条校验：每条词头非空、至少 1 个义项、每个义项至少 1 条含 CJK 字符的中文译文（单测 `tests/core-bundled-dict.test.ts`）；共 0 条异常。

**已知数据局限**：源数据为 Wiktionary 自动生成的阅读辅助词表，非完整词典；包含繁体/异体/变体拼写（如 `苹果`/`蘋果`）、少量不精确或偏门义项（如 `machine` → `機`、`futile` 含 `徒勞的`）、缺少部分高频屈折形式与常见词（如 `books`、`went`、`serendipity` 等未收录）。因此内置词典只作为补充候选，不替代 CEFR 词表、用户词典包或 AI 单次释义，也不声称完整/权威。

## 2. 生成方法（`scripts/build-freedict-en-zh.mjs`）

1. 校验 `.tools/freedict/eng-zho.tei` 的字节数（9,261,275）与 SHA-256，及 XML 中 edition/词头数/许可 URL/版权归属等固定标记；不匹配立即退出。
2. 解析每个 `<entry>`：读取 `<orth>`（词头）、`<gramGrp><pos>`（词性）与全部 `<quote>`（中文译文）；解码 XML 实体/去除标记；词头按与 `src/lib/lexiconNormalize.ts` 相同的 `normalizeLexiconToken`（NFKC、小写、弯引号归一、去除首尾标点、空白合并、≤80 字符）生成 key。
3. 仅保留含 CJK 字符、≤80 字符、非空的译文；去重、每个词性最多 6 条；无译文则跳过。
4. 相同 key 合并义项（保留较短显示拼写）；按 key 首字符分片（`a`–`z`，其余 `other`），每片内按 key 排序；输出确定性 JSON（不含构建时间）。
5. 写入 `manifest.json`（schema `read-ing-bundled-dictionary-v1`、许可/来源/归属/修改说明/词条义项统计/分片大小）与 `public/dict/precache.json`（schema `read-ing-dict-precache-v1`，28 个文件路径）。
6. 脚本只保留目录内 LICENSE/NOTICE 文件（只重写 JSON），不会删除许可与归属文件。

重新生成（需要本地 `.tools/freedict/eng-zho.tei`，不入库）：

```powershell
node scripts/build-freedict-en-zh.mjs --input .tools/freedict/eng-zho.tei
```

## 3. 运行时按需加载

- `src/lib/bundledDictionary.ts`：
  - 词头归一化后取首字符映射分片（`a`–`z` 或 `other`）；仅 `fetch` 同源静态路径 `<base>dict/freedict-en-zh/<shard>.json` → 首次查 `futile` 只请求 `f.json`；同分片第二次查询直接命中内存缓存；中文等非拉丁脚本查询不发起请求。
  - 每个分片解析前校验 schema、shard 名、文件大小上限（512 KiB）、词条数上限（6,000）、词条/义项/译文长度与数量；损坏/404/离线失败返回 `null`（不抛错、不阻断其余同步词表），失败分片不缓存以便恢复后重试。
  - 不访问外站、不调用 AI、不收费；不内置任何网络凭据。
- `src/lib/lexicon.ts`：
  - `lookupLexiconCandidates`（同步基础层）行为保持不变：本机生词本 > Word Lens CEFR + 原创基础词表 > 用户词典包。
  - `lookupLexiconCandidatesAsync` 在基础层之后按需加载内置 FreeDict 分片，将候选合并到同语言候选并保留来源标注 `FreeDict+WikDict 英汉词典 · CC BY-SA 4.0`；CEFR 等级、生词本、用户包优先级不变。非英语查询/词条（如 `fallbackLanguage: 'fr'`）不追加英语内置候选，避免同形词污染。仅占位释义（生词本已收藏、暂无释义）时不返回占位文本。
- 入口：
  - 生词本编辑弹窗「离线查词」：先同步展示 CEFR/生词本/用户包结果，再按需加载分片合并；仍不联网、不调用 AI。
  - 阅读器选区「收藏生词」：异步查词合并内置词典后再写入 `definition`。
  - 生词本「一键补空释义」：`src/lib/vocabularyFill.ts` 仅遍历 `definition` 为空/空白的条目，依次用本地词表/已导入词典包/内置 FreeDict（英语词条）解析，写入仅更新 `definition` 与 `updatedAt`，保留 `context/bookId/aiDefinition*` 等全部字段；已有释义条目完全不进入解析且不写库；未命中词保持为空，不写占位。全程仅本地同源分片+IndexedDB，不自动联网调用 AI、不付费。

## 4. PWA / Android 离线

- **PWA**：`public/sw.js` 安装时读取 `./dict/precache.json` 并预缓存 28 个 JSON（manifest + 27 分片）；同源 `/dict/` 静态资源纳入缓存优先策略，失败时回退缓存。安装完成后断网也能进行按需分片查词与批量补空；`scripts/verify-pwa.mjs` 与 `scripts/qa-v1110.mjs` 验证。
- **Android**：`public/dict/**` 随 Vite 构建进入 `dist/dict/**`，`cap sync` 后进入 `android/app/src/main/assets/public/dict/**` 并打包进 APK；原生 WebView 通过本地 `https://localhost/dict/...` 读取包内静态资源（不注册 Service Worker），因此包内离线可用。APK 静态审计逐文件核对 `assets/public` 与 `dist/` 哈希一致并确认 31 个 `dict/` 文件存在。
- **未在 Android 真机/模拟器验证**：断网/飞行模式下 WebView 读取包内 `dict/` 的实际行为仅通过 APK 内容审计与 PWA 断网实测验证，未做真机运行验证。

## 5. 验证与测试

- 单测 `tests/core-bundled-dict.test.ts`：manifest/precache/分片完整性（18,102 / 19,271 / 25,823 / 27 分片 / 1,087,858 B）、NOTICE/LICENSE 与脚本固定哈希、按需分片与缓存、损坏/错误重试、异步聚合优先级与 CEFR 保留、非英语隔离、占位释义不返回、批量补空不覆盖已有释义及字段保持、用户词典包补空。
- 定向 Edge QA `scripts/qa-v1110.mjs`：版本/DB v5/store 不变、词典面板元数据、启动不预载分片、按需只请求命中分片（f/t/l/z 各 1 次）、CEFR/用户包优先、批量补空（7 补全/1 未找到/2 保留；二次点击 0 补全）、PWA 断网批量补空 + 390px 无溢出、无外部请求/无 AI 请求/无 page 或 console error。
- **实测指标（最终构建）**：分片 Resource Timing 3.2–3.9 ms（本地 preview，transferSize 1.8–18.1 KB）；自动化点击→释义显示 0.255–0.285 s（含 React 渲染与 Playwright 轮询，非网络 RTT）；入口 JS 3,787,893 B（较 v1.10.0 +7,455 B，词典未内联进 JS）；`dist/` 528 → 559 文件（+31 个 dict 文件 1,115,237 B）；签名 APK 41,775,187 → 42,112,005 B（+336,818 B / +0.32 MB）。
- 完整报告见 `docs/release-notes-v1.11.0.md`、`docs/qa-v1110-report.md`。
