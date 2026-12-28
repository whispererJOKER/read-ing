import { describe, expect, it } from 'vitest';
import { annotateEnglishHtml, findWordLensRuby } from '../src/components/reader/wordLensDom';
import { READER_FONT_STACKS } from '../src/components/reader/utils';
import { lensGloss, lookupWordLens } from '../src/lib/wordLens';

describe('annotateEnglishHtml · Word Lens', () => {
  it('禁用或空 HTML 时原样返回', () => {
    const html = '<p>The lantern was lit.</p>';
    expect(annotateEnglishHtml(html, 'a2', false)).toBe(html);
    expect(annotateEnglishHtml('', 'a2', true)).toBe('');
  });

  it('按当前级别包裹词汇，保留原词大小写、标点与相邻文本', () => {
    const lantern = lookupWordLens('lantern')!;
    expect(lantern.level).toBe('a2');
    const out = annotateEnglishHtml('<p>“Lantern,” she said. LANTERN!</p>', 'a2', true);
    expect(out).toContain('“<ruby class="word-lens"');
    expect(out).toMatch(/>Lantern<rt>/);
    expect(out).toMatch(/>LANTERN<rt>/);
    expect(out).toContain('</rt></ruby>!');
    expect(out).toContain('data-word="lantern"');
    expect(out).toContain(`aria-label="lantern：${lensGloss(lantern)}"`);
    expect(out).toContain(`<rt>${lensGloss(lantern)}</rt>`);
    expect(out).toContain('role="button"');
    expect(out).toContain('tabindex="0"');
    expect((out.match(/<ruby class="word-lens"/g) || []).length).toBe(2);
  });

  it('只包裹与 level 匹配的词汇（级别过滤）', () => {
    const hardest = lookupWordLens('irreplaceable')!;
    expect(hardest.level).toBe('c2');
    const a2Only = annotateEnglishHtml('<p>The lantern was irreplaceable.</p>', 'a2', true);
    expect(a2Only).toMatch(/>lantern<rt>/);
    expect(a2Only).not.toContain('data-word="irreplaceable"');
    const c2Only = annotateEnglishHtml('<p>The lantern was irreplaceable.</p>', 'c2', true);
    expect(c2Only).not.toMatch(/>lantern<rt>/);
    expect(c2Only).toContain(`data-word="${hardest.word}"`);
    // 中间级别 B1：lantern（A2）与 irreplaceable（C2）都不包裹
    const b1Only = annotateEnglishHtml('<p>The lantern was irreplaceable.</p>', 'b1', true);
    expect(b1Only).toBe('<p>The lantern was irreplaceable.</p>');
  });

  it('跳过 a / code / pre / ruby / script / style 内部文本', () => {
    const src =
      '<p><a href="#">lantern</a><code>lantern</code><strong>lantern</strong></p><pre><code>lantern</code></pre><ruby>lantern<rt>x</rt></ruby><script>lantern</script><style>.lantern{}</style>';
    const out = annotateEnglishHtml(src, 'a2', true);
    expect((out.match(/<ruby class="word-lens"/g) || []).length).toBe(1);
    expect(out).toContain('<a href="#">lantern</a>');
    expect(out).toContain('<code>lantern</code>');
    expect(out).toContain('<pre><code>lantern</code></pre>');
    expect(out).toContain('<ruby>lantern<rt>x</rt></ruby>');
    expect(out).toContain('<strong><ruby class="word-lens"');
  });

  it('没有匹配词时原样返回 HTML 字符串', () => {
    const src = '<p>Zz qq vv.</p>';
    expect(annotateEnglishHtml(src, 'a2', true)).toBe(src);
  });

  it('findWordLensRuby 可识别 ruby 及其 rt 子节点', () => {
    const host = document.createElement('div');
    host.innerHTML = annotateEnglishHtml('<p><strong>lantern</strong></p>', 'a2', true);
    document.body.appendChild(host);
    const ruby = host.querySelector('ruby.word-lens')!;
    const rt = host.querySelector('rt')!;
    expect(findWordLensRuby(ruby)).toBe(ruby);
    expect(findWordLensRuby(rt)).toBe(ruby);
    expect(findWordLensRuby(host.querySelector('strong'))).toBeNull();
    host.remove();
  });
});

describe('READER_FONT_STACKS · 8 种字体', () => {
  it('包含全部 8 种字体栈与关键 family 名', () => {
    expect(Object.keys(READER_FONT_STACKS).sort()).toEqual(
      ['instrument', 'inter', 'kai', 'lora', 'mono', 'sans', 'serif', 'system'].sort(),
    );
    expect(READER_FONT_STACKS.serif).toContain('Noto Serif SC Variable');
    expect(READER_FONT_STACKS.sans).toContain('Noto Sans SC Variable');
    expect(READER_FONT_STACKS.kai).toContain('LXGW WenKai Screen');
    expect(READER_FONT_STACKS.system).toContain('system-ui');
    expect(READER_FONT_STACKS.lora).toContain('Lora Variable');
    expect(READER_FONT_STACKS.inter).toContain('Inter Variable');
    expect(READER_FONT_STACKS.instrument).toContain('Instrument Serif');
    expect(READER_FONT_STACKS.mono).toContain('JetBrains Mono Variable');
  });
});
