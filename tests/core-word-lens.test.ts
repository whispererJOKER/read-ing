import { describe, expect, it } from 'vitest';
import {
  ENGLISH_LEVEL_OPTIONS,
  WORD_LENS_ENTRIES,
  findLensWords,
  getEnglishLevelLabel,
  lensGloss,
  lookupWordLens,
  normalizeEnglishLevel,
} from '../src/lib/wordLens';
import { getSampleBooks } from '../src/lib/samples';
import type { EnglishLevel } from '../src/types';

const LEVELS: EnglishLevel[] = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const LEVEL_COUNT_RANGES: Record<EnglishLevel, [number, number]> = {
  a1: [36, 42],
  a2: [40, 46],
  b1: [38, 44],
  b2: [34, 40],
  c1: [30, 36],
  c2: [20, 28],
};
const LANTERN = getSampleBooks().find((b) => b.id === 'sample-lantern-library')!;
const LANTERN_TEXT = LANTERN.chapters.map((c) => c.blocks.map((b) => b.text).join('\n')).join('\n');

function byLevel(level: EnglishLevel) {
  return WORD_LENS_ENTRIES.filter((e) => e.level === level);
}

describe('wordLens · 选项与词典完整性', () => {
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

  it('词典合计 216 词，6 级数量在目标区间内，无重复词条 / 别名冲突', () => {
    expect(WORD_LENS_ENTRIES).toHaveLength(216);
    let total = 0;
    for (const level of LEVELS) {
      const count = byLevel(level).length;
      const [min, max] = LEVEL_COUNT_RANGES[level];
      expect(count, `${level} 词数 ${count}`).toBeGreaterThanOrEqual(min);
      expect(count, `${level} 词数 ${count}`).toBeLessThanOrEqual(max);
      expect(count, `${level} 至少 20 词`).toBeGreaterThanOrEqual(20);
      total += count;
    }
    expect(total).toBe(216);

    const seen = new Map<string, string>();
    for (const entry of WORD_LENS_ENTRIES) {
      expect(LEVELS).toContain(entry.level);
      for (const key of [entry.word, ...(entry.aliases ?? [])]) {
        const lower = key.toLowerCase();
        expect(seen.has(lower), `重复键 ${lower}（${seen.get(lower)} 与 ${entry.word}）`).toBe(false);
        seen.set(lower, entry.word);
      }
    }
  });

  it('每个词条的字段完整：词、音标、级别、词性、中文释义、英文例句与中文翻译', () => {
    for (const entry of WORD_LENS_ENTRIES) {
      expect(entry.word).toMatch(/^[a-z][a-z-]*$/);
      expect(entry.phonetic, `${entry.word} 缺音标`).toBeTruthy();
      expect(entry.phonetic).toMatch(/^\/.+\/$/);
      expect(LEVELS).toContain(entry.level);
      expect(entry.senses.length, `${entry.word} 缺释义`).toBeGreaterThanOrEqual(1);
      for (const sense of entry.senses) {
        expect(sense.pos.trim().length, `${entry.word} 缺词性`).toBeGreaterThan(0);
        expect(sense.zh.trim().length, `${entry.word} 缺中文释义`).toBeGreaterThan(0);
        expect(/[\u4e00-\u9fff]/.test(sense.zh), `${entry.word} 释义应为中文`).toBe(true);
      }
      expect(entry.example, `${entry.word} 缺例句`).toBeTruthy();
      expect(entry.exampleZh, `${entry.word} 缺例句翻译`).toBeTruthy();
      expect(/[\u4e00-\u9fff]/.test(entry.exampleZh!), `${entry.word} 例句翻译应为中文`).toBe(true);
      expect(/[\u4e00-\u9fff]/.test(entry.example!), `${entry.word} 英文例句不应含中文`).toBe(false);
      const forms = [entry.word, ...(entry.aliases ?? [])].map((f) => f.toLowerCase().split(/[\s-]/)[0]);
      const exampleLower = entry.example!.toLowerCase();
      expect(
        forms.some((form) => form.length > 0 && exampleLower.includes(form)),
        `${entry.word} 例句未包含该词或其变形`,
      ).toBe(true);
      if (entry.aliases) {
        expect(entry.aliases.length).toBeGreaterThan(0);
        for (const alias of entry.aliases) {
          expect(alias.trim().length).toBeGreaterThan(0);
          expect(alias.toLowerCase()).not.toBe(entry.word.toLowerCase());
        }
      }
    }
  });

  it('lensGloss 以「；」连接 1–2 个义项', () => {
    const lantern = lookupWordLens('lantern')!;
    expect(lensGloss(lantern)).toBe('提灯，灯笼');
    const light = lookupWordLens('light')!;
    expect(lensGloss(light)).toBe('光，光线；点亮');
    const invitation = lookupWordLens('invitation')!;
    expect(lensGloss(invitation)).toBe('邀请；请柬');
    for (const entry of WORD_LENS_ENTRIES) {
      const gloss = lensGloss(entry);
      expect(gloss.length).toBeGreaterThan(0);
      expect(gloss).toBe(entry.senses.slice(0, 2).map((s) => s.zh).join('；'));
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
    // 连字符复合词优先整体匹配，其次匹配后一个成分（green-shaded → shade）
    expect(lookupWordLens('green-shaded')?.word).toBe('shade');
    expect(lookupWordLens('rain-soaked')?.word).toBe('rain');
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
    expect(lookupWordLens('glasses')?.word).toBe('glass');
    expect(lookupWordLens('brasses')?.word).toBe('brass');
    expect(lookupWordLens('coastlines')?.word).toBe('coastline');
    expect(lookupWordLens('shelves')?.word).toBe('shelf');
    expect(lookupWordLens('wives')?.word).toBe('wife');
    // 无别名、纯规则命中的形式
    expect(lookupWordLens('particulars')?.word).toBe('particular');
    expect(lookupWordLens('bookbindings')?.word).toBe('bookbinding');
    expect(lookupWordLens('pewters')?.word).toBe('pewter');
    expect(lookupWordLens('damped')?.word).toBe('damp');
    expect(lookupWordLens('damping')?.word).toBe('damp');
    expect(lookupWordLens('weathering')?.word).toBe('weather');
    expect(lookupWordLens('weathers')?.word).toBe('weather');
    expect(lookupWordLens('unfolding')?.word).toBe('unfold');
    expect(lookupWordLens('soothing')).toBeUndefined();
    // 比较级 / 最高级
    expect(lookupWordLens('faster')?.word).toBe('fast');
    expect(lookupWordLens('greatest')?.word).toBe('great');
    expect(lookupWordLens('longer')?.word).toBe('long');
    expect(lookupWordLens('warmer')?.word).toBe('warm');
    expect(lookupWordLens('firmer')?.word).toBe('firm');
    expect(lookupWordLens('later')?.word).toBe('late');
    expect(lookupWordLens('highest')?.word).toBe('high');
    expect(lookupWordLens('quietest')?.word).toBe('quiet');
    expect(lookupWordLens('easier')?.word).toBeUndefined();
  });

  it('不规则屈折通过 aliases 支持', () => {
    const pairs: Array<[string, string]> = [
      ['kept', 'keep'],
      ['left', 'leave'],
      ['wrote', 'write'],
      ['written', 'write'],
      ['shelves', 'shelf'],
      ['shelved', 'shelf'],
      ['felt', 'feel'],
      ['heard', 'hear'],
      ['took', 'take'],
      ['came', 'come'],
      ['made', 'make'],
      ['saw', 'see'],
      ['knew', 'know'],
      ['gave', 'give'],
      ['held', 'hold'],
      ['stood', 'stand'],
      ['brought', 'bring'],
      ['thought', 'think'],
      ['told', 'tell'],
      ['ran', 'run'],
      ['sat', 'sit'],
      ['lit', 'light'],
      ['found', 'find'],
      ['smudged', 'smudge'],
      ['smudges', 'smudge'],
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
      ['tired', 'tiredness'],
      ['faded', 'fade'],
      ['framed', 'frame'],
      ['patiently', 'patient'],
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
      ['crowded', 'crowd'],
      ['argued', 'argue'],
      ['passengers', 'passenger'],
      ['survivors', 'survivor'],
    ];
    for (const [form, base] of pairs) {
      expect(lookupWordLens(form)?.word, `${form} → ${base}`).toBe(base);
    }
    expect(lookupWordLens('invented')).toBeUndefined();
    expect(lookupWordLens('uninvented')).toBeUndefined();
  });

  it('不匹配时返回 undefined', () => {
    expect(lookupWordLens('xyzzy')).toBeUndefined();
    expect(lookupWordLens('inter-ideograph')).toBeUndefined();
    expect(lookupWordLens('')).toBeUndefined();
    expect(lookupWordLens('   ')).toBeUndefined();
    expect(lookupWordLens('...')).toBeUndefined();
    expect(lookupWordLens('12345')).toBeUndefined();
    expect(lookupWordLens(undefined as unknown as string)).toBeUndefined();
  });
});

describe('wordLens · findLensWords', () => {
  it('按出现顺序去重并严格按级别过滤', () => {
    const text = 'The lantern lit the harbor. Lanterns and tides! An invitation, a warning, and a catalogue.';
    expect(findLensWords(text, 'a1')).toEqual([]);
    expect(findLensWords(text, 'a2').map((e) => e.word)).toEqual(['lantern', 'light']);
    expect(findLensWords(text, 'b1').map((e) => e.word)).toEqual(['harbor', 'tide', 'invitation', 'warning']);
    expect(findLensWords(text, 'b2').map((e) => e.word)).toEqual(['catalogue']);
    expect(findLensWords(text, 'c1')).toEqual([]);
    expect(findLensWords(text, 'c2')).toEqual([]);
    for (const level of LEVELS) {
      for (const entry of findLensWords(text, level)) expect(entry.level).toBe(level);
    }
  });

  it('enabled=false 或空文本返回空数组', () => {
    const text = 'The lantern is in the harbor.';
    expect(findLensWords(text, 'a2', false)).toEqual([]);
    expect(findLensWords(text, 'a2', true).length).toBeGreaterThan(0);
    expect(findLensWords('', 'a2')).toEqual([]);
    expect(findLensWords('12345 !!!', 'a2')).toEqual([]);
  });

  it('所有格与屈折形式同样出现在结果中（每条词条只出现一次）', () => {
    const text = "The librarian's lanterns lit the shelves; the lantern's glow reached the coastlines.";
    expect(findLensWords(text, 'a2').map((e) => e.word)).toEqual(['lantern', 'light', 'shelf']);
    expect(findLensWords(text, 'b1').map((e) => e.word)).toEqual(['librarian']);
    expect(findLensWords(text, 'b2').map((e) => e.word)).toEqual(['coastline']);
  });
});

describe('wordLens · 对 The Lantern Library 的覆盖', () => {
  const coverage = Object.fromEntries(LEVELS.map((level) => [level, findLensWords(LANTERN_TEXT, level)])) as Record<
    EnglishLevel,
    ReturnType<typeof findLensWords>
  >;

  it('6 个级别在五章全文中各至少匹配 5 个不同词', () => {
    for (const level of LEVELS) {
      expect(
        coverage[level].length,
        `${level} 覆盖 ${coverage[level].length} 词：${coverage[level].map((e) => e.word).join(', ')}`,
      ).toBeGreaterThanOrEqual(5);
      expect(new Set(coverage[level].map((e) => e.word)).size).toBe(coverage[level].length);
      for (const entry of coverage[level]) expect(entry.level).toBe(level);
    }
  });

  it('A1 / A2 覆盖 The Lantern Library 的基础与日常词汇', () => {
    const a1 = coverage.a1.map((e) => e.word);
    for (const required of [
      'book',
      'door',
      'sea',
      'rain',
      'room',
      'night',
      'father',
      'mother',
      'water',
      'hand',
      'letter',
      'window',
      'table',
      'time',
      'house',
    ]) {
      expect(a1, `A1 缺少 ${required}`).toContain(required);
    }
    const a2 = coverage.a2.map((e) => e.word);
    for (const required of [
      'lantern',
      'candle',
      'shelf',
      'stair',
      'lamp',
      'clock',
      'light',
      'keep',
      'leave',
      'wife',
      'morning',
      'kitchen',
    ]) {
      expect(a2, `A2 缺少 ${required}`).toContain(required);
    }
    expect(a2).toContain('light'); // lit → light
    expect(a2).toContain('shelf'); // shelves → shelf
    expect(a2).toContain('wife'); // wives → wife
  });

  it('B1 覆盖叙事与场景词汇', () => {
    const words = coverage.b1.map((e) => e.word);
    for (const required of [
      'tide',
      'warning',
      'invitation',
      'quay',
      'harbor',
      'satchel',
      'pilot',
      'packet',
      'merchant',
      'coast',
      'weather',
      'librarian',
      'keeper',
      'passenger',
      'survivor',
      'borrow',
      'mend',
      'familiar',
      'ink',
      'storm',
    ]) {
      expect(words, `B1 缺少 ${required}`).toContain(required);
    }
  });

  it('B2 覆盖较长文本与文学叙事词', () => {
    const words = coverage.b2.map((e) => e.word);
    for (const required of [
      'ledger',
      'catalogue',
      'alcove',
      'landing',
      'chart',
      'shoal',
      'grief',
      'legible',
      'overdue',
      'bookbinding',
      'bindery',
      'pewter',
      'smudge',
      'damp',
      'valuable',
      'stairwell',
      'signature',
      'column',
      'margin',
      'coastline',
    ]) {
      expect(words, `B2 缺少 ${required}`).toContain(required);
    }
  });

  it('C1 覆盖原版文学进阶词', () => {
    const words = coverage.c1.map((e) => e.word);
    for (const required of [
      'slanting',
      'streak',
      'seep',
      'wedge',
      'swollen',
      'unmarked',
      'flicker',
      'rustle',
      'unsteady',
      'logbook',
    ]) {
      expect(words, `C1 缺少 ${required}`).toContain(required);
    }
  });

  it('C2 覆盖最难的文学与高阶词', () => {
    const words = coverage.c2.map((e) => e.word);
    for (const required of [
      'irreplaceable',
      'soundings',
      'mislaid',
      'unanswered',
      'crossbar',
      'oilcloth',
      'christening',
    ]) {
      expect(words, `C2 缺少 ${required}`).toContain(required);
    }
  });

  it('每章都能命中基础级别词汇（透镜在任何章节都有内容）', () => {
    for (let chapterIndex = 0; chapterIndex < LANTERN.chapters.length; chapterIndex += 1) {
      const chapterText = LANTERN.chapters[chapterIndex].blocks.map((b) => b.text).join('\n');
      expect(findLensWords(chapterText, 'a1').length, `第 ${chapterIndex + 1} 章 A1 命中`).toBeGreaterThanOrEqual(5);
      expect(findLensWords(chapterText, 'a2').length, `第 ${chapterIndex + 1} 章 A2 命中`).toBeGreaterThanOrEqual(5);
      expect(findLensWords(chapterText, 'b1').length, `第 ${chapterIndex + 1} 章 B1 命中`).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('wordLens · 级别工具函数', () => {
  it('normalizeEnglishLevel 接受 CEFR 代码（大小写不敏感、trim）', () => {
    for (const level of ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'] as const) {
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
    // fallback 本身也可以是旧别名或大小写混合
    expect(normalizeEnglishLevel('expert', 'beginner' as never)).toBe('a2');
    expect(normalizeEnglishLevel('expert', 'advanced' as never)).toBe('c1');
  });

  it('normalizeEnglishLevel 非法值回退 fallback，fallback 非法也回退 b1', () => {
    expect(normalizeEnglishLevel('expert', 'c2')).toBe('c2');
    expect(normalizeEnglishLevel('expert', 'b2')).toBe('b2');
    expect(normalizeEnglishLevel(undefined, 'a1')).toBe('a1');
    expect(normalizeEnglishLevel(null, 'c2')).toBe('c2');
    expect(normalizeEnglishLevel('', 'a2')).toBe('a2');
    expect(normalizeEnglishLevel(42, 'b2')).toBe('b2');
    expect(normalizeEnglishLevel({}, 'c1')).toBe('c1');
    // 默认 fallback 为 b1
    expect(normalizeEnglishLevel('expert')).toBe('b1');
    expect(normalizeEnglishLevel(null)).toBe('b1');
    expect(normalizeEnglishLevel(undefined)).toBe('b1');
    // fallback 非法 → b1
    expect(normalizeEnglishLevel('expert', 'bogus' as never)).toBe('b1');
    expect(normalizeEnglishLevel(null, '' as never)).toBe('b1');
    expect(normalizeEnglishLevel(12 as never, 99 as never)).toBe('b1');
    // 已废弃的「初级/中级/高级」中文标签不是合法 id → 回退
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
