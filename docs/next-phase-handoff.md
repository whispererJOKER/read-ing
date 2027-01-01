# 下一阶段 Handoff（v1.11.0 已实现并通过本地 QA 后）

> 供新一轮会话最短上下文使用。基线 **1.11.0 / versionCode 15**（2027-01-01）：在已发布 v1.10.0 之上交付 **内置 FreeDict+WikDict eng-zho 离线英汉词典（CC BY-SA 4.0）**、按需分片查词、PWA 断网与 Android 包内离线、生词本一键本地批量补空释义；保留 CEFR、用户词典包、AI 单次逐词释义与旧库/备份兼容。本地提交与 `v1.11.0` tag 已创建，**未推送远端**；发布由组长复核后完成。

## 1. 基线与不可变约定

- 仓库：`D:\AI\app\reading`（Read I.N.G；React 19 + TypeScript + Vite 7 + Capacitor 7）。
- 版本单一来源：`package.json` `version`（1.11.0）→ Vite `__APP_VERSION__`、`public/sw.js` `SW_VERSION='v1.11.0'`、Android `versionName`；Android `versionCode 15`；`scripts/e2e.mjs` 与 `tests/core-version.test.ts` 同步断言 `v1.11.0`。
- 不可违反：不复制 Readest（AGPL-3.0）源码/界面文本/素材/迁移脚本；不改项目许可证；不新增未核源数据/组件；不静默联网、不内置云密钥、不自动计费；AI 仅调用用户配置的 OpenAI 兼容端点；自动化 AI 只到本地 mock。
- 不覆盖历史 APK（`release/Read-ING-Android-v1.0.0` … `v1.10.0`）；**保留本机未跟踪的 v1.1.1 三文件**（`release/Read-ING-Android-v1.1.1.apk`、`.apk.sha256`、`release/build-info-v1.1.1.json`），不要 `git add -A`。
- 本机工具：Node `D:\AI\app\reading\.tools\node`；git `C:\Users\guan0\AppData\Local\Temp\opencode\git\cmd\git.exe`；Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`；JDK `C:\Users\guan0\AppData\Local\Temp\opencode\jdk21\jdk-21.0.13.1+2`；Android SDK `C:\Users\guan0\AppData\Local\Temp\opencode\android-sdk`。凭据保存在本机 credential manager，**不要打印密钥或触发交互提示**。
- 本机无 Android 真机/模拟器：所有 Android WebView/系统 IME/触摸原生行为只能静态校验并如实标注「未真机验证」。

## 2. 当前数据模型（IndexedDB `readest-db` v5，未变）

- Stores：`books`、`progress`、`sessions`、`translations`、`annotations`、`settings`、`pdfFiles`、`bookFiles`、`selectionAnnotations`、`vocabulary`。
- v1.11.0 **未升级 DB 版本、未新增 store**；旧库 v2–v5 直接可用；完整备份 manifest schema 仍为 1；`BookFormat` 仍为 11 种。
- 本地词典包仍存 `settings` store 独立 key `dictionaries`（旧库/旧备份兼容）；内置词典**不写入 IndexedDB**，作为同源静态资源按需读取。
- 词典数据在 `public/dict/`（不存 DB）：`freedict-en-zh/{manifest,a..z,other}.json`、`NOTICE.md`、`LICENSE-CC-BY-SA-4.0.txt`；`public/dict/precache.json` 列出 28 个 JSON 供 SW 预缓存。

## 3. v1.11.0 关键实现位置

- **数据与生成** `public/dict/` + `scripts/build-freedict-en-zh.mjs`：
  - 源 FreeDict+WikDict eng-zho edition `2026.12.07`，9,261,275 B，SHA-256 `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797`，源 TEI 仅在本机 `.tools/freedict/eng-zho.tei`（不入库）；脚本校验源哈希/字节数/edition/词头数/许可头后确定性生成，临时目录复现 28/28 JSON 与 `precache.json` 逐文件哈希一致。
  - 产物：18,102 词头 / 19,271 义项 / 25,823 中文译文；27 分片 JSON 1,087,858 B + manifest 3,726 B + precache 884 B + NOTICE 2,631 B + LICENSE 20,138 B = `public/dict/` 31 文件 1,115,237 B。
  - 覆盖：与 Word Lens 归一化词集合 8,219 唯一词形交集 4,665，新增 13,437 词头；数据为阅读辅助词表，非完整词典，含繁体/异体与偏门义项，未机器翻译/改写。
  - 许可：CC BY-SA 4.0；`THIRD_PARTY_NOTICES.md`、`docs/bundled-dictionary.md`、`docs/dictionary-package-format.md`、`public/dict/freedict-en-zh/NOTICE.md` 已更新。
- **运行时词典** `src/lib/bundledDictionary.ts` + `src/lib/lexiconNormalize.ts`：
  - `BUNDLED_DICTIONARY_INFO`（与 manifest 同步测试）；`lookupBundledDictionary` / `lookupBundledDictionaryTerms` 按首字母取同源 `dict/freedict-en-zh/<shard>.json`，内存缓存、单飞；校验 schema/shard/512 KiB/6,000 词条/24 义项/12 译文/长度；失败返回 null 且不缓存失败；中文等非拉丁脚本跳过；`resetBundledDictionaryCache()` 测试用；支持 `fetchImpl/baseUrl` 测试注入。
  - `src/lib/lexicon.ts`：`normalizeLexiconToken` 继续从 lexicon 导出；`LexiconLookupOptions`；`fromBundledDictionary`；`lookupLexiconCandidatesAsync` 在同步基础层后合并内置候选，优先级：生词本 > Word Lens CEFR/原创基础词表 > 用户词典包 > FreeDict；非英语 `fallbackLanguage` 不追加英语内置候选；合并时保留 CEFR；`definitionFromCandidates` 仅占位释义时返回 `undefined`（不写占位）。
  - `src/components/VocabularyPanel.tsx`：编辑弹窗离线查词两阶段（同步基础层先出结果，再按需加载分片合并）；结果栏「一键补空释义（N）」；词典包面板内置词典说明卡（`data-testid="vocab-dict-builtin"`）。
  - `src/pages/ReaderPage.tsx`：选区收藏生词改为 `await lookupLexiconCandidatesAsync` 后写 `definition`。
- **批量补空** `src/lib/vocabularyFill.ts`：`hasVocabularyDefinition`、`resolveOfflineVocabularyDefinition`、`fillMissingVocabularyDefinitions`；只处理空/空白 `definition`，只写 `definition` + `updatedAt`，保留全部其他字段，已有释义条目不解析不写库，resolver 异常按未找到，不写占位，不调用 AI；不覆盖已有释义。
- **PWA** `public/sw.js`：`SW_VERSION='v1.11.0'`；安装时读取 `./dict/precache.json` 预缓存 28 个 JSON（带路径安全过滤 `..`/协议）；`isCacheableAsset` 含 `url.pathname.startsWith('/dict/')`（不再泛化缓存所有 `.json`）；原生壳仍不注册 SW。
- **样式** `src/styles/vocabulary.css`：`.vocab-fill-tools`、`.vocab-fill-note`、`.vocab-dict-card--builtin` 与 640px 适配。
- **测试/QA**：
  - `tests/core-bundled-dict.test.ts` 12 项（数据完整性与许可、按需/缓存/损坏重试、async 优先级/CEFR/非英语/占位、批量补空不覆盖/字段保持/异常/用户包）；`tests/core-version.test.ts` 同步 1.11.0 / versionCode 15；其余 442 项回归。
  - `scripts/qa-v1110.mjs`（preview 4311）4 步 26 断言：版本/DB v5、内置词典面板、启动/面板 0 分片请求、futile/fable/taxonomy/lantern/zzzqx 按需只取 f/t/l/z 各 1 次、CEFR 与用户包优先、批量补空 7 补全/1 未找到/2 保留、二次点击 0 补全数据不变、无 AI/外站请求、PWA 预缓存 28 JSON、断网导航并批量补空、390px 无溢出；截图 `docs/screenshots/v1110-*.png`。
  - `scripts/verify-pwa.mjs` 增 4 项（dist 词典完整/manifest 18,102/CC BY-SA 4.0、SW 词典预缓存逻辑、安装缓存 28 JSON、离线读取解析 u.json）→ 43/43。
- **文档/记录**：`docs/release-notes-v1.11.0.md`、`docs/qa-v1110-report.md`、`docs/bundled-dictionary.md`、`docs/android.md`（v1.11.0 节）、`release/verify-apk-v1.11.0.txt`、`release/build-info-v1.11.0.json`、`release/build-android-v1.11.0.log`、`.tools/apk-audit-v1110.txt`。

## 4. v1.11.0 验证结果（2027-01-01 本地实测）

```powershell
$env:Path="D:\AI\app\reading\.tools\node;$env:Path"
npm.cmd run typecheck
npm.cmd test               # 32 files / 454 tests
npm.cmd run build          # dist 559 files（含 dict 31）
node scripts/qa-v1110.mjs  # preview 4311 -> 4/4 steps / 26/26 checks
node scripts/qa-v1100.mjs  # preview 4310 -> 7/7 steps / 29/29 checks
node scripts/qa-v190.mjs   # preview 4299 + mock 8799 -> 7/7 steps / 28/28 checks
node scripts/qa-v180.mjs   # preview 4298 -> 6/6 steps / 21/21 checks
node scripts/qa-v170.mjs   # preview 4297 -> 8/8 steps / 39/39 checks
node scripts/qa-v160.mjs   # preview 4296 -> 7/7 steps / 30/30 checks
node scripts/qa-v140.mjs   # preview 4294 + mock 8794 -> 14/14 steps / 97/97 checks
node scripts/qa-v130.mjs   # preview 4293 -> 78/78 checks
node scripts/qa-v120.mjs   # preview 4283 -> 71/71 checks
node scripts/qa-v120-offline.mjs # preview 4284 -> 5/5 checks
# verify-pwa: preview 4183 -> node scripts/verify-pwa.mjs http://127.0.0.1:4183 -> 43/43
node scripts/e2e.mjs       # 28/28 steps / 283/283 checks; 435.2s; unexpected 0; intentional 6; recharts 0; mock AI 30
```

- 实测：typecheck 通过；Vitest **32 文件 / 454 项**；`qa-v1110` **4/4 步 / 26/26 断言**（分片 Resource Timing 3.2–3.9 ms：f 3.2ms/t 3.9ms/l 3.4ms/z 3.3ms；click→显示 255–285 ms 含渲染与轮询；页面错误 0、未预期 console error 0、外部请求 0、无 AI 请求）；回归 `qa-v1100` 7/7 步 29/29、`qa-v190` 7/7 步 28/28、`qa-v180` 6/6 步 21/21、`qa-v170` 8/8 步 39/39、`qa-v160` 7/7 步 30/30、`qa-v140` 14/14 步 97/97、`qa-v130` 78/78、`qa-v120` 71/71、`qa-v120-offline` 5/5、`verify-pwa` **43/43**、完整 E2E **28/28 步 / 283/283 断言**（435.2s；未预期异常 0；故意放行 6；Recharts 警告 0；mock AI 30；截图刷新）。
- 包体：入口 JS `assets/index-DYlt8Bcl.js` 3,787,893 B（v1.10.0 3,780,438 B，+7,455 B）；CSS `assets/index-BaUURJM0.css` 652,543 B；dist 528 → 559 文件（+31 dict）；`public/dict/` 1,115,237 B；APK 41,775,187 → **42,112,005 B（+336,818 B / +0.32 MB）**。

## 5. 发布物（v1.11.0，本地已提交并打 tag，待组长复核后推送/发布）

- **尚未执行**：git push / GitHub Release；组长复核后完成，不覆盖历史 tag/资产；v1.1.1 三文件保持未跟踪不提交。**不要索取凭据或推送**。
- APK：`release/Read-ING-Android-v1.11.0.apk`，**42,112,005 字节（40.16 MB）**，SHA-256 **`941f48ef819bcdc8cf903b6cc73aa69e8d1a40a767d6cf4c6025343e76b80d61`**（`.apk.sha256` 一致）；`versionCode 15` / `versionName 1.11.0`；v1/v2 签名有效，证书 `6f13d7f15437e2934d7628cc7c497ef5d1f0974021c54b182ee115488968266a`（与历史一致）；zipalign 通过；ZIP 1,026 文件 / 解压 53,450,489 字节（50.97 MB）；`assets/public` 与定版 `dist/` **559/559** 逐文件一致（561 文件；额外 2 个 0B cordova 文件）；`dict/` 31 文件 1,115,237 B（precache 28 项 0 缺失、manifest 18,102/2026.12.07/CC BY-SA 4.0、LICENSE/NOTICE 在包内）；`pdfjs/` 189 (3.22 MB)；`index.html` SHA-256 `256065ba53ad009801161ae4d6d1170ff6f7206a0db15774eb128f83ff0f170b`；入口 JS `index-DYlt8Bcl.js` 3,787,893 B；CSS `index-BaUURJM0.css` 652,543 B；`OVERALL: PASS`。
- 记录文件：`release/verify-apk-v1.11.0.txt`、`release/build-info-v1.11.0.json`、`release/build-android-v1.11.0.log`、`.tools/apk-audit-v1110.txt`、`docs/release-notes-v1.11.0.md`、`docs/qa-v1110-report.md`、`docs/screenshots/v1110-*.png`、`.tools/qa-v1110.log`、`.tools/e2e-v1110.log`。
- 历史 APK（v1.0.0–v1.10.0）哈希复核未变；v1.10.0 `a81110ff…e5fb6a` / 41,775,187 B；v1.1.1 三文件保留未跟踪。

## 6. 下一阶段 backlog（简要）

1. **KF8 / AZW3**：仍明确不支持；若复用 `foliate-js` 1.0.1 MIT 须固定版本、保留 LICENSE 原文并审计全部复制/改写与传递依赖，或扩展自写解析器；需 skeleton/fragment/FDST/CSS、DRM 与资源安全边界、原创/公版夹具与 Edge/APK QA。未实现前不得在 UI/README/Release 声称支持。
2. **HUFF/CDIC（17480）**：实现受限 Huffman/CDIC 解码（字典/回指/解压预算与越界夹具）后再宣称支持；当前明确拒绝。
3. **内置词典可选增强**：屈折词形回退（books/went 等，需跨分片按需且不污染优先顺序）、词性标签中文化、覆盖/释义质量评估、数据版本更新脚本与差异审计；任何上游更新必须重新固定哈希/版本并更新 NOTICE/THIRD_PARTY_NOTICES（CC BY-SA 4.0 相同方式共享）。不引入未经核源词典或外部在线词典 API。
4. **生词本/批量补全增强**：大生词本（数千条）分批/取消/进度与耗时评估、仅在用户点击后运行；仍禁止自动联网/付费 AI 批量补全。
5. v1.9.0 遗留 backlog 保持：AI 问书对话持久化/流式/语义检索/章节摘要；Yomitan ZIP/RDICT 词典包；L1 正则/模糊/搜索历史；PDF 文本层；音频/笔记增强等（详见 `docs/readest-parity-plan.md`）。

## 7. 本轮未验证/限制（必须如实转述）

- **Android 真机/模拟器未安装实测**：390px 移动布局与断网 PWA 仅在 Edge 验证；真实系统输入法/软键盘、触摸手感、WebView 文件选择、断网/飞行模式读取包内 `dict/`、旧库 v5 覆盖升级均未真机验证；APK 仅完成签名/v2、zipalign、Manifest/badging 与包内 Web 资源逐文件哈希静态审计。
- **内置词典数据限制**：FreeDict+WikDict eng-zho 为 Wiktionary 自动生成阅读辅助词表，非完整/权威词典；含繁体/异体与少量偏门/不精确义项，缺部分屈折形式与常见词（books/went/serendipity 等）；仅英→中；未做屈折回退；未机器翻译/改写；再分发须保留 NOTICE/LICENSE 与 CC BY-SA 4.0 相同方式共享。
- **加载时间**：3.2–3.9 ms 为本地 preview Resource Timing；click→显示 255–285 ms 含 React 渲染与自动化轮询，非慢网/真机 RTT；未测低端 Android。
- **AI/费用**：AI 单次逐词释义仅本地 mock 自动化，未调用真实计费模型；批量补空完全本地不调用 AI；TTS 未真实发声；既有 KF8/AZW3/HUFF/CDIC/DRM 限制不变。
- **既有全部限制保持**：搜索为字面子串、无文本层 PDF 不参与全文搜索、完整备份明文、旧备份/旧 JSON 兼容但不恢复书籍正文、Yomitan/RDICT/MDX 未支持。
