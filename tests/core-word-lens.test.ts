import { describe, expect, it } from 'vitest';
import {
  ENGLISH_LEVEL_OPTIONS,
  WORD_LENS_ENTRIES,
  WORD_LENS_MAP,
  findLensWords,
  getEnglishLevelLabel,
  lensGloss,
  lookupWordLens,
  meetsWordLensLevel,
  normalizeEnglishLevel,
} from '../src/lib/wordLens';
import { getSampleBooks } from '../src/lib/samples';
import type { EnglishLevel } from '../src/types';

const LEVELS: EnglishLevel[] = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const RANK: Record<EnglishLevel, number> = { a1: 0, a2: 1, b1: 2, b2: 3, c1: 4, c2: 5 };
const LANTERN = getSampleBooks().find((b) => b.id === 'sample-lantern-library')!;
const LANTERN_TEXT = LANTERN.chapters.map((c) => c.blocks.map((b) => b.text).join('\n')).join('\n');

function entriesByLevel(level: EnglishLevel) {
  return WORD_LENS_ENTRIES.filter((e) => e.level === level);
}

function wordsOf(level: EnglishLevel, text = LANTERN_TEXT) {
  return findLensWords(text, level).map((e) => e.word);
}

describe('wordLens · 选项与词典规模', () => {
  it('ENGLISH_LEVEL_OPTIONS 为 6 个 CEFR 级别，label 仅 CEFR 代码', () => {
    expect(ENGLISH_LEVEL_OPTIONS).toEqual([
      { id: 'a1', label: 'A1', hint: '入门 · 基础常用词' },
      { id: 'a2', label: 'A2', hint: '基础 · 日常与故事词汇' },
      { id: 'b1', label: 'B1', hint: '中级 · 独立阅读' },
      { id: 'b2', label: 'B2', hint: '中高级 · 较长文本' },
      { id: 'c1', label: 'C1', hint: '高级 · 原版文学' },
      { id: 'c2', label: 'C2', hint: '精通 · 文学与高阶词' },
    ]);
    expect(ENGLISH_LEVEL_OPTIONS.map((o) => o.label)).toEqual(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
  });

  it('基于 WordMaster 标准词表 + 补充词表：总词数 ≥ 8000，6 级均存在且数量合理', () => {
    expect(WORD_LENS_ENTRIES.length).toBeGreaterThanOrEqual(8000);
    expect(WORD_LENS_ENTRIES.length).toBe(8276);
    const counts = Object.fromEntries(LEVELS.map((l) => [l, entriesByLevel(l).length])) as Record<EnglishLevel, number>;
    expect(counts.a1).toBeGreaterThan(500);
    expect(counts.a2).toBeGreaterThan(800);
    expect(counts.b1).toBeGreaterThan(1500);
    expect(counts.b2).toBeGreaterThan(1500);
    expect(counts.c1).toBeGreaterThan(600);
    expect(counts.c2).toBeGreaterThan(600);
    expect(LEVELS.reduce((sum, l) => sum + counts[l], 0)).toBe(WORD_LENS_ENTRIES.length);
    // 每个级别的词条 level 字段正确
    for (const level of LEVELS) {
      for (const entry of entriesByLevel(level)) expect(entry.level).toBe(level);
    }
    // 索引包含词条与别名
    expect(WORD_LENS_MAP.size).toBeGreaterThanOrEqual(WORD_LENS_ENTRIES.length);
  });

  it('标准词条等级与字段来自 WordMaster（最低等级去重）', () => {
    const cases: Array<[string, EnglishLevel, string]> = [
      ['abandon', 'b1', '放弃'],
      ['ephemeral', 'c2', '短暂'],
      ['monotonous', 'c1', '单调'],
      ['book', 'a1', '书'],
      ['water', 'a1', '水'],
      ['shoal', 'c2', '浅滩'],
      ['coastline', 'b2', '海岸线'],
    ];
    for (const [word, level, zhPart] of cases) {
      const entry = lookupWordLens(word);
      expect(entry, word).toBeDefined();
      expect(entry!.level, word).toBe(level);
      expect(entry!.word).toBe(word);
      expect(entry!.phonetic, `${word} 音标`).toMatch(/^\/.+\/$/);
      expect(entry!.senses.length).toBeGreaterThanOrEqual(1);
      expect(entry!.senses[0].pos.length).toBeGreaterThan(0);
      expect(entry!.senses.map((s) => s.zh).join('；'), word).toContain(zhPart);
      expect(entry!.example, `${word} 例句`).toBeTruthy();
      expect(entry!.exampleZh, `${word} 例句翻译`).toBeTruthy();
    }
  });

  it('重复词以 WordMaster 的标准等级为准（覆盖手工补充词的旧等级）', () => {
    // 手工词表中 wife= a2 / shelf= a2 / candle= a2 / letter= a1，WordMaster 中分别归为 a1/a1/b1/a1
    expect(lookupWordLens('wife')?.level).toBe('a1');
    expect(lookupWordLens('shelf')?.level).toBe('a1');
    expect(lookupWordLens('candle')?.level).toBe('b1');
    expect(lookupWordLens('letter')?.level).toBe('a1');
    expect(lookupWordLens('tide')?.level).toBe('b1');
    expect(lookupWordLens('harbor')?.level).toBe('b1');
    expect(lookupWordLens('wife')?.senses.map((s) => s.zh).join('')).toContain('妻子');
  });

  it('保留 WordMaster 缺失的手工补充词（curated）', () => {
    const curatedCases: Array<[string, EnglishLevel, string]> = [
      ['lantern', 'a2', '提灯'],
      ['satchel', 'b1', '书包'],
      ['quay', 'b1', '码头'],
      ['mantle', 'c1', '披风'],
      ['ledger', 'b2', '账簿'],
      ['alcove', 'b2', '壁龛'],
      ['bookbinding', 'b2', '装订'],
      ['fathomless', 'c2', '深不可测'],
      ['irreplaceable', 'c2', '不可替代'],
      ['unanswered', 'c2', '未答复'],
      ['soundings', 'c2', '测深'],
      ['crossbar', 'c2', '横档'],
      ['oilcloth', 'c2', '油布'],
      ['christening', 'c2', '洗礼'],
      ['mislaid', 'c2', '遗失'],
    ];
    for (const [word, level, zhPart] of curatedCases) {
      const entry = lookupWordLens(word);
      expect(entry, `${word} 应保留在词典中`).toBeDefined();
      expect(entry!.word).toBe(word);
      expect(entry!.level, word).toBe(level);
      expect(entry!.phonetic, `${word} 音标`).toMatch(/^\/.+\/$/);
      expect(entry!.senses.map((s) => s.zh).join('；'), word).toContain(zhPart);
      expect(entry!.example, `${word} 例句`).toBeTruthy();
      expect(entry!.exampleZh, `${word} 例句翻译`).toBeTruthy();
      expect(/[\u4e00-\u9fff]/.test(entry!.exampleZh!), `${word} 例句翻译应为中文`).toBe(true);
    }
  });

  it('所有词条字段完整、单词无重复、别名合法', () => {
    const seenWords = new Set<string>();
    for (const entry of WORD_LENS_ENTRIES) {
      expect(entry.word, `非法单词 ${entry.word}`).toMatch(/^[a-z][a-z'’-]*$/);
      expect(seenWords.has(entry.word), `重复词条 ${entry.word}`).toBe(false);
      seenWords.add(entry.word);
      expect(LEVELS).toContain(entry.level);
      expect(entry.phonetic, `${entry.word} 缺音标`).toBeTruthy();
      expect(entry.phonetic).toMatch(/^\/.+\/$/);
      expect(entry.senses.length, `${entry.word} 缺释义`).toBeGreaterThanOrEqual(1);
      for (const sense of entry.senses) {
        expect(sense.pos.trim().length, `${entry.word} 缺词性`).toBeGreaterThan(0);
        expect(sense.zh.trim().length, `${entry.word} 缺中文释义`).toBeGreaterThan(0);
        expect(sense.pos, `${entry.word} 词性应为缩写`).toMatch(/^(n|v|adj|adv)\.(\/(n|v|adj|adv)\.)*$/);
      }
      expect(entry.example, `${entry.word} 缺例句`).toBeTruthy();
      expect(entry.exampleZh, `${entry.word} 缺例句翻译`).toBeTruthy();
      expect(/[\u4e00-\u9fff]/.test(entry.exampleZh!), `${entry.word} 例句翻译应为中文`).toBe(true);
      expect(/[\u4e00-\u9fff]/.test(entry.example!), `${entry.word} 英文例句不应含中文`).toBe(false);
      if (entry.aliases) {
        expect(entry.aliases.length).toBeGreaterThan(0);
        for (const alias of entry.aliases) {
          expect(alias.trim().length).toBeGreaterThan(0);
          expect(alias.toLowerCase()).not.toBe(entry.word.toLowerCase());
        }
      }
    }
    expect(seenWords.size).toBe(WORD_LENS_ENTRIES.length);
  });

  it('lensGloss 取前 1–2 段中文释义、以「；」连接且 ≤24 字符', () => {
    expect(lensGloss(lookupWordLens('lantern')!)).toBe('提灯；灯笼');
    expect(lensGloss(lookupWordLens('abandon')!)).toBe('放弃；遗弃');
    expect(lensGloss(lookupWordLens('book')!)).toBe('书');
    expect(lensGloss(lookupWordLens('monotonous')!)).toBe('单调的；乏味的');
    expect(lensGloss(lookupWordLens('run')!)).toBe('跑；跑步');
    for (const entry of WORD_LENS_ENTRIES) {
      const gloss = lensGloss(entry);
      expect(gloss.length, `${entry.word} gloss 为空`).toBeGreaterThan(0);
      expect(gloss.length, `${entry.word} gloss 过长：${gloss}`).toBeLessThanOrEqual(24);
      expect(gloss.split('；').length, `${entry.word} gloss 超过 2 段：${gloss}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('wordLens · lookupWordLens', () => {
  it('大小写不敏感、忽略标点包裹与空白', () => {
    expect(lookupWordLens('lantern')?.word).toBe('lantern');
    expect(lookupWordLens('Lantern')?.word).toBe('lantern');
    expect(lookupWordLens('LANTERN')?.word).toBe('lantern');
    expect(lookupWordLens('"lantern,"')?.word).toBe('lantern');
    expect(lookupWordLens('“Tide.”')?.word).toBe('tide');
    expect(lookupWordLens('(harbor)!')?.word).toBe('harbor');
    expect(lookupWordLens('  quay  ')?.word).toBe('quay');
    expect(lookupWordLens('Half-Slumber')?.word).toBe('half-slumber');
    // 连字符复合词：整体未收录时回退匹配后一成分
    expect(lookupWordLens('green-shaded')?.word).toBe('shade');
    expect(lookupWordLens('half-slumber')?.word).toBe('half-slumber');
  });

  it('所有格与所有格复数', () => {
    expect(lookupWordLens("librarian's")?.word).toBe('librarian');
    expect(lookupWordLens('father’s')?.word).toBe('father');
    expect(lookupWordLens("shelf's")?.word).toBe('shelf');
    expect(lookupWordLens("pilots'")?.word).toBe('pilot');
    expect(lookupWordLens("shelves'")?.word).toBe('shelf');
    expect(lookupWordLens("the keeper's lamp")).toBeUndefined();
  });

  it('规则屈折：复数 s/es/ies/ves、过去式 ed、进行时 ing、比较级 / 最高级', () => {
    expect(lookupWordLens('tides')?.word).toBe('tide');
    expect(lookupWordLens('stories')?.word).toBe('story');
    expect(lookupWordLens('glasses')?.word).toBe('glasses');
    expect(lookupWordLens('brasses')?.word).toBe('brass');
    expect(lookupWordLens('coastlines')?.word).toBe('coastline');
    expect(lookupWordLens('shelves')?.word).toBe('shelf');
    expect(lookupWordLens('wives')?.word).toBe('wife');
    expect(lookupWordLens('particulars')?.word).toBe('particular');
    expect(lookupWordLens('bookbindings')?.word).toBe('bookbinding');
    expect(lookupWordLens('pewters')?.word).toBe('pewter');
    expect(lookupWordLens('damped')?.word).toBe('damp');
    expect(lookupWordLens('damping')?.word).toBe('damp');
    expect(lookupWordLens('weathering')?.word).toBe('weather');
    expect(lookupWordLens('weathers')?.word).toBe('weather');
    expect(lookupWordLens('unfolding')?.word).toBe('unfold');
    expect(lookupWordLens('invented')?.word).toBe('invent');
    expect(lookupWordLens('soothing')?.word).toBe('soothe');
    // 比较级 / 最高级
    expect(lookupWordLens('faster')?.word).toBe('fast');
    expect(lookupWordLens('greatest')?.word).toBe('great');
    expect(lookupWordLens('longer')?.word).toBe('long');
    expect(lookupWordLens('warmer')?.word).toBe('warm');
    expect(lookupWordLens('firmer')?.word).toBe('firm');
    expect(lookupWordLens('highest')?.word).toBe('high');
    expect(lookupWordLens('quietest')?.word).toBe('quiet');
    expect(lookupWordLens('easier')?.word).toBe('easy');
  });

  it('不规则屈折与补充词条别名', () => {
    const pairs: Array<[string, string]> = [
      ['kept', 'keep'],
      ['wrote', 'write'],
      ['felt', 'feel'],
      ['heard', 'hear'],
      ['held', 'hold'],
      ['stood', 'stand'],
      ['took', 'take'],
      ['came', 'come'],
      ['made', 'make'],
      ['knew', 'know'],
      ['gave', 'give'],
      ['lit', 'light'],
      ['shelves', 'shelf'],
      ['shelved', 'shelf'],
      ['smudged', 'smudge'],
      ['smudges', 'smudge'],
      ['wedge', 'wedge'],
      ['wedged', 'wedge'],
      ['rustled', 'rustle'],
      ['seeped', 'seep'],
      ['streaked', 'streak'],
      ['surfacing', 'surface'],
      ['blurred', 'blur'],
      ['swollen', 'swollen'],
      ['unfolded', 'unfold'],
      ['flickered', 'flicker'],
      ['mislay', 'mislaid'],
      ['faded', 'fade'],
      ['framed', 'frame'],
      ['griefs', 'grief'],
      ['coasts', 'coast'],
      ['depths', 'depth'],
      ['margins', 'margin'],
      ['columns', 'column'],
      ['pipes', 'pipe'],
      ['drawers', 'drawer'],
      ['handles', 'handle'],
      ['printed', 'print'],
      ['repaired', 'repair'],
      ['replaced', 'replace'],
      ['recovered', 'recover'],
      ['returned', 'return'],
      ['borrowed', 'borrow'],
      ['borrowers', 'borrower'],
      ['mending', 'mend'],
      ['wrapped', 'wrap'],
      ['argued', 'argue'],
      ['passengers', 'passenger'],
      ['survivors', 'survivor'],
    ];
    for (const [form, base] of pairs) {
      expect(lookupWordLens(form)?.word, `${form} → ${base}`).toBe(base);
    }
    // WordMaster 词条优先于手工别名
    expect(lookupWordLens('left')?.word).toBe('left');
    expect(lookupWordLens('saw')?.word).toBe('saw');
    expect(lookupWordLens('found')?.word).toBe('found');
    expect(lookupWordLens('written')?.word).toBe('written');
  });

  it('不匹配时返回 undefined', () => {
    expect(lookupWordLens('xyzzy')).toBeUndefined();
    expect(lookupWordLens('inter-ideograph')).toBeUndefined();
    expect(lookupWordLens('uninvented')).toBeUndefined();
    expect(lookupWordLens('')).toBeUndefined();
    expect(lookupWordLens('   ')).toBeUndefined();
    expect(lookupWordLens('...')).toBeUndefined();
    expect(lookupWordLens('12345')).toBeUndefined();
    expect(lookupWordLens(undefined as unknown as string)).toBeUndefined();
  });
});

describe('wordLens · meetsWordLensLevel（当前等级及以上）', () => {
  it('A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2 的 6×6 真值表', () => {
    for (const entryLevel of LEVELS) {
      for (const selected of LEVELS) {
        expect(meetsWordLensLevel(entryLevel, selected), `${entryLevel} >= ${selected}`).toBe(
          RANK[entryLevel] >= RANK[selected],
        );
      }
    }
    // 典型语义
    expect(meetsWordLensLevel('a1', 'a1')).toBe(true);
    expect(meetsWordLensLevel('c2', 'a1')).toBe(true); // 选 A1 标注全部
    expect(meetsWordLensLevel('a1', 'a2')).toBe(false);
    expect(meetsWordLensLevel('b2', 'b1')).toBe(true);
    expect(meetsWordLensLevel('a2', 'b1')).toBe(false);
    expect(meetsWordLensLevel('c1', 'b1')).toBe(true); // 选 B1 包含 C1/C2
    expect(meetsWordLensLevel('c1', 'c2')).toBe(false);
    expect(meetsWordLensLevel('c2', 'c2')).toBe(true); // 选 C2 只标注 C2
    expect(meetsWordLensLevel('bogus' as never, 'a1')).toBe(false);
    expect(meetsWordLensLevel('a1', 'bogus' as never)).toBe(false);
  });
});

describe('wordLens · findLensWords', () => {
  it('阈值语义：A1 命中全部，B1 包含 C1/C2，C2 只命中 C2，按出现顺序去重', () => {
    const text = 'A book, a lantern, a flicker, irreplaceable.';
    expect(wordsOf('a1', text)).toEqual(['book', 'lantern', 'flicker', 'irreplaceable']);
    expect(wordsOf('a2', text)).toEqual(['lantern', 'flicker', 'irreplaceable']);
    expect(wordsOf('b1', text)).toEqual(['flicker', 'irreplaceable']);
    expect(wordsOf('b2', text)).toEqual(['flicker', 'irreplaceable']);
    expect(wordsOf('c1', text)).toEqual(['flicker', 'irreplaceable']);
    expect(wordsOf('c2', text)).toEqual(['irreplaceable']);
    // 级别字段与过滤条件一致
    expect(lookupWordLens('book')?.level).toBe('a1');
    expect(lookupWordLens('lantern')?.level).toBe('a2');
    expect(lookupWordLens('flicker')?.level).toBe('c1');
    expect(lookupWordLens('irreplaceable')?.level).toBe('c2');
    for (const selected of LEVELS) {
      for (const entry of findLensWords(text, selected)) {
        expect(meetsWordLensLevel(entry.level, selected)).toBe(true);
      }
    }
  });

  it('多词句：按阈值逐级收窄且保持出现顺序', () => {
    const text = 'The lantern lit the harbor. Lanterns and tides! An invitation, a warning, and a catalogue.';
    expect(wordsOf('a1', text)).toEqual(['lantern', 'light', 'harbor', 'tide', 'invitation', 'warning', 'catalogue']);
    expect(wordsOf('a2', text)).toEqual(['lantern', 'harbor', 'tide', 'invitation', 'warning', 'catalogue']);
    expect(wordsOf('b1', text)).toEqual(['harbor', 'tide', 'invitation', 'warning', 'catalogue']);
    expect(wordsOf('b2', text)).toEqual(['catalogue']);
    expect(wordsOf('c1', text)).toEqual([]);
    expect(wordsOf('c2', text)).toEqual([]);
  });

  it('enabled=false、空文本或非法级别返回空数组', () => {
    const text = 'The lantern is in the harbor.';
    expect(findLensWords(text, 'a1', false)).toEqual([]);
    expect(findLensWords(text, 'a1', true).length).toBeGreaterThan(0);
    expect(findLensWords('', 'a1')).toEqual([]);
    expect(findLensWords('12345 !!!', 'a1')).toEqual([]);
    expect(findLensWords(text, 'bogus' as never)).toEqual([]);
  });

  it('所有格与屈折形式同样出现在结果中（每条词条只出现一次）', () => {
    const text = "The librarian's lanterns lit the shelves; the lantern's glow reached the coastlines.";
    expect(wordsOf('a1', text)).toEqual(['librarian', 'lantern', 'light', 'shelf', 'glow', 'reach', 'coastline']);
    expect(wordsOf('a2', text)).toEqual(['librarian', 'lantern', 'glow', 'reach', 'coastline']);
    expect(wordsOf('b1', text)).toEqual(['librarian', 'glow', 'coastline']);
    expect(wordsOf('b2', text)).toEqual(['glow', 'coastline']);
    expect(wordsOf('c1', text)).toEqual([]);
    expect(wordsOf('c2', text)).toEqual([]);
  });
});

describe('wordLens · 对 The Lantern Library 的覆盖', () => {
  const coverage = Object.fromEntries(LEVELS.map((level) => [level, findLensWords(LANTERN_TEXT, level)])) as Record<
    EnglishLevel,
    ReturnType<typeof findLensWords>
  >;

  it('每个阈值级别都有足够标注，且逐级收窄（A1 ⊇ A2 ⊇ B1 ⊇ B2 ⊇ C1 ⊇ C2）', () => {
    const minimums: Record<EnglishLevel, number> = { a1: 300, a2: 150, b1: 80, b2: 30, c1: 10, c2: 5 };
    for (const level of LEVELS) {
      const words = coverage[level].map((e) => e.word);
      expect(words.length, `${level} 覆盖 ${words.length} 词`).toBeGreaterThanOrEqual(minimums[level]);
      expect(new Set(words).size).toBe(words.length);
      for (const entry of coverage[level]) {
        expect(meetsWordLensLevel(entry.level, level), `${entry.word}(${entry.level}) 不应出现在 ${level}`).toBe(true);
      }
    }
    // 子集关系：更高级别的结果全部出现在更低级别阈值的结果中，且顺序一致
    for (let i = 0; i < LEVELS.length - 1; i += 1) {
      const wider = coverage[LEVELS[i]].map((e) => e.word);
      const narrower = coverage[LEVELS[i + 1]].map((e) => e.word);
      expect(narrower.length, `${LEVELS[i]} ⊇ ${LEVELS[i + 1]}`).toBeLessThanOrEqual(wider.length);
      let cursor = -1;
      for (const word of narrower) {
        const index = wider.indexOf(word, cursor + 1);
        expect(index, `${LEVELS[i + 1]} 的 ${word} 应包含在 ${LEVELS[i]} 且顺序一致`).toBeGreaterThan(cursor);
        cursor = index;
      }
    }
    expect(coverage.a1.length).toBeGreaterThan(coverage.c2.length);
  });

  it('A1 阈值覆盖基础词与最难词；B1 阈值包含 C1/C2 词；C2 阈值只含 C2 词', () => {
    const a1 = coverage.a1.map((e) => e.word);
    for (const required of ['book', 'door', 'sea', 'rain', 'room', 'night', 'water', 'lantern', 'tide', 'harbor', 'irreplaceable', 'christening']) {
      expect(a1, `A1 阈值缺少 ${required}`).toContain(required);
    }
    const b1 = coverage.b1.map((e) => e.word);
    for (const required of ['tide', 'harbor', 'candle', 'satchel', 'ledger', 'invitation', 'warning', 'slanting', 'flicker', 'rustle', 'irreplaceable', 'unanswered', 'christening']) {
      expect(b1, `B1 阈值缺少 ${required}`).toContain(required);
    }
    const b1Levels = new Set(coverage.b1.map((e) => e.level));
    expect(b1Levels.has('c1')).toBe(true);
    expect(b1Levels.has('c2')).toBe(true);
    expect(b1Levels.has('a1')).toBe(false);
    expect(b1Levels.has('a2')).toBe(false);

    const c2 = coverage.c2.map((e) => e.word);
    for (const required of ['irreplaceable', 'soundings', 'mislaid', 'unanswered', 'crossbar', 'oilcloth', 'christening']) {
      expect(c2, `C2 阈值缺少 ${required}`).toContain(required);
    }
    for (const entry of coverage.c2) expect(entry.level).toBe('c2');
    expect(coverage.c2.length).toBeGreaterThanOrEqual(5);
  });

  it('每章在 A1 / A2 / B1 阈值下均有足够词汇', () => {
    for (let chapterIndex = 0; chapterIndex < LANTERN.chapters.length; chapterIndex += 1) {
      const chapterText = LANTERN.chapters[chapterIndex].blocks.map((b) => b.text).join('\n');
      expect(findLensWords(chapterText, 'a1').length, `第 ${chapterIndex + 1} 章 A1`).toBeGreaterThanOrEqual(30);
      expect(findLensWords(chapterText, 'a2').length, `第 ${chapterIndex + 1} 章 A2`).toBeGreaterThanOrEqual(15);
      expect(findLensWords(chapterText, 'b1').length, `第 ${chapterIndex + 1} 章 B1`).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('wordLens · 级别工具函数', () => {
  it('normalizeEnglishLevel 接受 CEFR 代码（大小写不敏感、trim）', () => {
    for (const level of LEVELS) {
      expect(normalizeEnglishLevel(level, 'a1')).toBe(level);
      expect(normalizeEnglishLevel(level.toUpperCase(), 'a1')).toBe(level);
      expect(normalizeEnglishLevel(`  ${level.toUpperCase()}  `, 'c2')).toBe(level);
    }
    expect(normalizeEnglishLevel('B2')).toBe('b2');
    expect(normalizeEnglishLevel('c1', 'a1')).toBe('c1');
  });

  it('normalizeEnglishLevel 兼容旧别名 beginner→a2、intermediate→b1、advanced→c1', () => {
    expect(normalizeEnglishLevel('beginner')).toBe('a2');
    expect(normalizeEnglishLevel('intermediate')).toBe('b1');
    expect(normalizeEnglishLevel('advanced')).toBe('c1');
    expect(normalizeEnglishLevel('Beginner', 'c2')).toBe('a2');
    expect(normalizeEnglishLevel('  ADVANCED ', 'a1')).toBe('c1');
    expect(normalizeEnglishLevel('expert', 'beginner' as never)).toBe('a2');
    expect(normalizeEnglishLevel('expert', 'advanced' as never)).toBe('c1');
  });

  it('normalizeEnglishLevel 非法值回退 fallback，fallback 非法也回退 b1', () => {
    expect(normalizeEnglishLevel('expert', 'c2')).toBe('c2');
    expect(normalizeEnglishLevel(undefined, 'a1')).toBe('a1');
    expect(normalizeEnglishLevel(null, 'c2')).toBe('c2');
    expect(normalizeEnglishLevel('', 'a2')).toBe('a2');
    expect(normalizeEnglishLevel(42, 'b2')).toBe('b2');
    expect(normalizeEnglishLevel('expert')).toBe('b1');
    expect(normalizeEnglishLevel(null)).toBe('b1');
    expect(normalizeEnglishLevel('expert', 'bogus' as never)).toBe('b1');
    expect(normalizeEnglishLevel(null, '' as never)).toBe('b1');
    expect(normalizeEnglishLevel(12 as never, 99 as never)).toBe('b1');
    expect(normalizeEnglishLevel('初级', 'c2')).toBe('c2');
  });

  it('getEnglishLevelLabel 返回 A1–C2', () => {
    expect(getEnglishLevelLabel('a1')).toBe('A1');
    expect(getEnglishLevelLabel('a2')).toBe('A2');
    expect(getEnglishLevelLabel('b1')).toBe('B1');
    expect(getEnglishLevelLabel('b2')).toBe('B2');
    expect(getEnglishLevelLabel('c1')).toBe('C1');
    expect(getEnglishLevelLabel('c2')).toBe('C2');
    expect(getEnglishLevelLabel('bogus' as never)).toBe('B1');
    expect(getEnglishLevelLabel('beginner' as never)).toBe('B1');
  });
});
