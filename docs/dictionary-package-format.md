# Read I.N.G 本地词典包格式（read-ing-dictionary-v1）

> v1.9.0 起，生词本「词典包」支持导入用户自行提供的本地 JSON 文件；仅保存在本机，不联网、不执行脚本，也不随应用内置任何新的第三方词典数据。导入前会校验许可、来源与字段；占位许可（如 `unknown` / `N/A` / `待定`）会被拒绝。

## 示例

```json
{
  "schema": "read-ing-dictionary-v1",
  "id": "my-dictionary",
  "name": "我的英语词典",
  "language": "en",
  "license": "CC0-1.0",
  "sourceUrl": "https://example.org/dictionaries/my-dictionary",
  "attribution": "作者或整理者署名",
  "version": "1.0.0",
  "entries": [
    {
      "word": "serendipity",
      "definitions": ["n. 意外发现珍奇事物的运气"],
      "ipa": "/ˌserənˈdɪpəti/",
      "examples": ["Finding the letter was pure serendipity."]
    }
  ]
}
```

## 字段与限制

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `schema` | 是 | 固定 `read-ing-dictionary-v1` |
| `id` | 是 | `[A-Za-z0-9][A-Za-z0-9._-]{0,79}`；同 id 再次导入会替换旧包 |
| `name` | 是 | 词典名称（≤120 字符） |
| `language` | 是 | 语言代码（如 `en` / `zh` / `ja`，≤20 字符） |
| `license` | 是 | 可核验许可证（≤160 字符），不得为未知/待定等占位 |
| `sourceUrl` | 是 | 有效的 `http://` 或 `https://` 来源地址 |
| `attribution` | 是 | 归属/署名（≤500 字符） |
| `version` | 是 | 版本号（≤60 字符） |
| `entries` | 是 | 1–50,000 条；词条 `word` ≤160 字符且包内去重（按归一化词）；`definitions` 1–8 条、每条 ≤500 字符；可选 `ipa`（≤120）与 `examples`（≤5 条、每条 ≤300） |

- 文件大小上限 **2 MiB**（UTF-8 字节数），必须为有效 JSON。
- 词典包保存在 IndexedDB `settings` store 的独立 key（`dictionaries`）；DB 仍为 v5，不新增 store。
- 完整 ZIP 备份在存在导入词典包时写入可选 `data/dictionaries.json`（manifest schema 仍为 1）；旧备份无此文件时按空列表处理。
- 离线查词优先级：**本机生词本 > 内置可核源词表（Word Lens CEFR + 项目原创多语言基础词表）> 用户导入词典包**；候选展示包名与许可证来源。
- 应用只校验元数据完整性与格式，不联网核验许可证真实性；请只导入你有权使用的词典内容，并自行保留其 LICENSE/NOTICE。
- 本版不支持 Yomitan/RDICT/MDX ZIP 词典包、图片/音频资源或远程资源；这些仍为后续 backlog。
