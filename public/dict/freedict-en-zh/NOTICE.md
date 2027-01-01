# FreeDict+WikDict eng-zho（bundled data notice）

This directory contains a modified extract of the **English → Chinese FreeDict+WikDict dictionary** (`eng-zho`), redistributed under the **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)** license.

- Work title: English-中文 (Zhōngwén) FreeDict+WikDict dictionary
- Source: <https://download.freedict.org/generated/eng-zho/eng-zho.tei> (FreeDict project: <https://freedict.org/downloads/>)
- Edition / date: `2026.12.07` / `2026-12-07` (published 2026-12-08)
- Source size / SHA-256: `9,261,275` bytes / `bdc5ccd3096a80b4182463e6a310a5a531b1af58839c349d7ad8870b75411797`
- Source scope: 19,345 headwords; automatic creation by WikDict from Wiktionary.org data via DBnary.
- Attribution / copyright: Copyright (C) 2002-2026 Wiktionary contributors; Copyright (C) 2014-2026 Karl Bartel (WikDict); FreeDict project. The Wiktionary authors are listed in the page history of each word at `https://LANGUAGE.wiktionary.org/wiki/WORD`.
- License: CC BY-SA 4.0, <https://creativecommons.org/licenses/by-sa/4.0/>; full legal text is in `LICENSE-CC-BY-SA-4.0.txt`.

## Changes made by Read I.N.G

The extract is generated deterministically by `scripts/build-freedict-en-zh.mjs` from the pinned TEI file above (the script verifies byte length, SHA-256, edition, headword count and license header before extracting):

- Extracted `<orth>`, `<pos>` and Chinese `<quote>` translations; stripped XML/TEI markup and decoded XML entities.
- Normalized headwords (NFKC, lowercase, punctuation/whitespace trim), merged duplicate headwords/POS entries, removed duplicate translations, kept at most 6 translations per POS and dropped entries without a usable Chinese translation.
- Split into by-first-letter shard JSON files (`a.json` … `z.json`, `other.json`) and `manifest.json`; `public/dict/precache.json` lists files for Service Worker precaching.
- **No definitions were machine-translated, rewritten or invented by Read I.N.G.** English glosses from the source are not included; only the Chinese translation glosses and part-of-speech labels are shipped.

Result: 18,102 unique normalized headwords / 19,271 part-of-speech senses, about 1.09 MB of JSON (27 shards). The dataset is a reading aid, not a complete dictionary: it is auto-generated from Wiktionary and may contain archaic/variant spellings, traditional/simplified variants, missing common words, or imprecise glosses.

The modified dataset in this directory (JSON outputs) is licensed under CC BY-SA 4.0, consistent with the source. Preserve this notice and the license text when redistributing.
