import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TtsController,
  TtsError,
  clampTtsRate,
  pickVoice,
  resolveTtsLang,
  splitSpeechChunks,
  type TtsChunk,
  type TtsEngine,
  type TtsLang,
  type TtsSpeakOptions,
  type TtsStatus,
  type TtsVoice,
  TTS_MAX_CHUNK_EN,
  TTS_MAX_CHUNK_ZH,
} from '../src/lib/tts';
import { WebSpeechEngine, createBestTtsEngine, isSpeechSynthesisSupported } from '../src/lib/ttsEngines';

interface MockCall {
  type: 'init' | 'speak' | 'pause' | 'resume' | 'stop' | 'dispose';
  text?: string;
  opts?: TtsSpeakOptions;
}

class MockEngine implements TtsEngine {
  readonly kind = 'mock' as const;
  voices: TtsVoice[] = [
    { id: 'zh-local', name: '中文（本机）', lang: 'zh-CN', local: true },
    { id: 'en-remote', name: 'English Online', lang: 'en-US', local: false },
  ];
  calls: MockCall[] = [];
  pending: Array<{ text: string; opts: TtsSpeakOptions; resolve: () => void; reject: (err: unknown) => void }> = [];
  autoResolve = false;
  initError: unknown = null;
  speakError: unknown = null;

  async init(): Promise<void> {
    this.calls.push({ type: 'init' });
    if (this.initError) throw this.initError;
  }
  getVoices(): TtsVoice[] {
    return this.voices;
  }
  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    this.calls.push({ type: 'speak', text, opts });
    if (this.speakError) {
      const err = this.speakError;
      return Promise.reject(err);
    }
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ text, opts, resolve, reject });
      if (this.autoResolve) queueMicrotask(() => this.finishNext());
    });
  }
  finishNext(): void {
    const next = this.pending.shift();
    next?.resolve();
  }
  failNext(err: unknown): void {
    const next = this.pending.shift();
    next?.reject(err);
  }
  pause(): void {
    this.calls.push({ type: 'pause' });
  }
  resume(): void {
    this.calls.push({ type: 'resume' });
  }
  stop(): void {
    this.calls.push({ type: 'stop' });
    const pending = this.pending.splice(0);
    for (const item of pending) item.reject(new TtsError('aborted', '朗读已取消'));
  }
  dispose(): void {
    this.calls.push({ type: 'dispose' });
  }
  speakCalls(): MockCall[] {
    return this.calls.filter((c) => c.type === 'speak');
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('tts · 文本分块与语言', () => {
  it('splitSpeechChunks 对空文本返回空数组，短文本原样返回', () => {
    expect(splitSpeechChunks('', 'zh-CN')).toEqual([]);
    expect(splitSpeechChunks('   \n\t ', 'en-US')).toEqual([]);
    expect(splitSpeechChunks('  你好，世界。  ', 'zh-CN')).toEqual(['你好，世界。']);
    expect(splitSpeechChunks('Hello world.', 'en-US')).toEqual(['Hello world.']);
  });

  it('中文长文本按句合并且每块不超过 90 字符，不丢内容', () => {
    const sentence = '夜晚的潮水漫过石阶，带来远方的咸味与旧信的气息。';
    const text = Array.from({ length: 24 }, (_, i) => `第${i + 1}句：${sentence}`).join('');
    const chunks = splitSpeechChunks(text, 'zh-CN');
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(TTS_MAX_CHUNK_ZH);
    }
    expect(chunks.join('')).toBe(text);
    expect(TTS_MAX_CHUNK_ZH).toBe(90);
  });

  it('英文长文本按句聚合且每块不超过 180 字符', () => {
    const sentence = 'The lantern in the upper window was lit only when the tide came in after dark. ';
    const text = sentence.repeat(10).trim();
    const chunks = splitSpeechChunks(text, 'en-US');
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(TTS_MAX_CHUNK_EN);
    }
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
    expect(TTS_MAX_CHUNK_EN).toBe(180);
  });

  it('超长无标点句子会被硬切分且不超过上限', () => {
    const text = '甲'.repeat(250);
    const chunks = splitSpeechChunks(text, 'zh-CN');
    expect(chunks.length).toBe(3); // 90 + 90 + 70
    expect(chunks.map((c) => c.length)).toEqual([90, 90, 70]);
    expect(chunks.join('')).toBe(text);
    const custom = splitSpeechChunks('a'.repeat(50), 'en-US', 20);
    expect(custom.every((c) => c.length <= 20)).toBe(true);
    expect(custom.join('')).toBe('a'.repeat(50));
  });

  it('resolveTtsLang 按书籍语言与文本主体选择中 / 英文语音', () => {
    expect(resolveTtsLang('zh', 'Hello world')).toBe('zh-CN');
    expect(resolveTtsLang('en', '你好，世界')).toBe('en-US');
    expect(resolveTtsLang('mixed', '这是一段中文，English words here')).toBe('zh-CN');
    expect(
      resolveTtsLang('mixed', 'This is a much longer English sentence that contains many more words than before 中文'),
    ).toBe('en-US');
    expect(resolveTtsLang('mixed', '!!!')).toBe('zh-CN');
  });

  it('clampTtsRate 限制在 0.5–2', () => {
    expect(clampTtsRate(1.5)).toBe(1.5);
    expect(clampTtsRate(9)).toBe(2);
    expect(clampTtsRate(0.1)).toBe(0.5);
    expect(clampTtsRate('1.25')).toBe(1.25);
    expect(clampTtsRate(Number.NaN, 1)).toBe(1);
  });
});

describe('tts · 音色选择 pickVoice', () => {
  const voices: TtsVoice[] = [
    { id: 'zh-tw', name: '中文（台灣）', lang: 'zh-TW', local: true },
    { id: 'zh-cn-remote', name: '中文（在线）', lang: 'zh-CN', local: false },
    { id: 'zh-cn-local', name: '中文（本机）', lang: 'zh_CN', local: true },
    { id: 'zh-hk', name: '中文（香港）', lang: 'zh-HK', local: true },
    { id: 'en-gb', name: 'English UK', lang: 'en-GB', local: true },
    { id: 'en-us-remote', name: 'English US Online', lang: 'en-US', local: false },
  ];

  it('中文优先简体本机音色，其次简体在线，不优先港台口音', () => {
    const picked = pickVoice(voices, 'zh-CN');
    expect(picked?.id).toBe('zh-cn-local');
    const noLocal = voices.filter((v) => v.id !== 'zh-cn-local');
    expect(pickVoice(noLocal, 'zh-CN')?.id).toBe('zh-cn-remote');
    const onlyTw = voices.filter((v) => {
      const l = v.lang.toLowerCase();
      return l.startsWith('zh-tw') || l.startsWith('zh-hk');
    });
    expect(onlyTw.map((v) => v.id)).toEqual(['zh-tw', 'zh-hk']);
    expect(pickVoice(onlyTw, 'zh-CN')?.id).toBe('zh-tw');
  });

  it('英文优先 en-US；无匹配语言返回 undefined', () => {
    expect(pickVoice(voices, 'en-US')?.id).toBe('en-us-remote');
    const onlyGb = voices.filter((v) => v.id === 'en-gb');
    expect(pickVoice(onlyGb, 'en-US')?.id).toBe('en-gb');
    expect(pickVoice(voices.filter((v) => v.lang.startsWith('zh')), 'en-US')).toBeUndefined();
    expect(pickVoice([], 'zh-CN')).toBeUndefined();
  });
});

describe('tts · TtsController 状态流（Mock 引擎）', () => {
  it('顺序朗读全部块：playing → 逐块回调 → idle + onQueueEnd', async () => {
    const engine = new MockEngine();
    const statuses: TtsStatus[] = [];
    const blocks: number[] = [];
    const chunks: Array<[number, number, number, TtsLang]> = [];
    let ended = 0;
    const controller = new TtsController(engine, {
      onStateChange: (s) => statuses.push(s),
      onBlock: (id) => blocks.push(id),
      onChunk: (chunk, index, total) => chunks.push([chunk.blockId, index, total, chunk.lang]),
      onQueueEnd: () => {
        ended += 1;
      },
    });

    const started = controller.start(
      [
        { blockId: 3, text: '第一段文字。' },
        { blockId: 5, text: 'Second paragraph.' },
        { blockId: 7, text: '   ' },
        { blockId: 9, text: '第三段：结束。' },
      ],
      'mixed',
    );
    expect(started).toBe(true);
    expect(controller.getStatus()).toBe('playing');
    expect(statuses).toEqual(['playing']);
    expect(engine.speakCalls()).toHaveLength(1);

    await flush();
    expect(engine.speakCalls()[0]).toMatchObject({ text: '第一段文字。', opts: { lang: 'zh-CN', rate: 1 } });
    engine.finishNext();
    await flush();
    expect(engine.speakCalls()).toHaveLength(2);
    expect(engine.speakCalls()[1]).toMatchObject({ text: 'Second paragraph.', opts: { lang: 'en-US' } });
    engine.finishNext();
    await flush();
    expect(engine.speakCalls()).toHaveLength(3);
    expect(engine.speakCalls()[2]).toMatchObject({ text: '第三段：结束。', opts: { lang: 'zh-CN' } });
    engine.finishNext();
    await flush();

    expect(engine.speakCalls()).toHaveLength(3);
    expect(controller.getStatus()).toBe('idle');
    expect(statuses).toEqual(['playing', 'idle']);
    expect(ended).toBe(1);
    expect(blocks).toEqual([3, 5, 9]);
    expect(chunks).toEqual([
      [3, 0, 3, 'zh-CN'],
      [5, 1, 3, 'en-US'],
      [9, 2, 3, 'zh-CN'],
    ]);
  });

  it('长段落自动切分为多块（同一 blockId，每块 ≤ 上限）', async () => {
    const engine = new MockEngine();
    engine.autoResolve = true;
    const controller = new TtsController(engine, { onChunk: () => {} });
    const text = '春眠不觉晓，处处闻啼鸟。'.repeat(30); // 360 字符（超 90 上限）
    controller.start([{ blockId: 0, text }], 'zh');
    await flush();
    await flush();
    const calls = engine.speakCalls();
    expect(calls.length).toBeGreaterThanOrEqual(4);
    for (const call of calls) {
      expect(call.text!.length).toBeLessThanOrEqual(TTS_MAX_CHUNK_ZH);
      expect(call.opts?.lang).toBe('zh-CN');
    }
    expect(calls.map((c) => c.text).join('')).toBe(text);
    expect(controller.getStatus()).toBe('idle');
  });

  it('暂停 / 继续：调用引擎 pause/resume 并切换状态，之后继续朗读下一块', async () => {
    const engine = new MockEngine();
    const statuses: TtsStatus[] = [];
    const controller = new TtsController(engine, { onStateChange: (s) => statuses.push(s) });
    controller.start([{ blockId: 0, text: '第一块。' }, { blockId: 1, text: '第二块。' }], 'zh');
    await flush();
    controller.pause();
    expect(engine.calls.some((c) => c.type === 'pause')).toBe(true);
    expect(controller.getStatus()).toBe('paused');
    controller.pause(); // 重复暂停无副作用
    controller.resume();
    expect(engine.calls.some((c) => c.type === 'resume')).toBe(true);
    expect(controller.getStatus()).toBe('playing');
    engine.finishNext();
    await flush();
    expect(engine.speakCalls()).toHaveLength(2);
    expect(engine.speakCalls()[1].text).toBe('第二块。');
    engine.finishNext();
    await flush();
    expect(controller.getStatus()).toBe('idle');
    expect(statuses).toEqual(['playing', 'paused', 'playing', 'idle']);
  });

  it('停止：取消当前朗读、回到 idle，不再继续后续块', async () => {
    const engine = new MockEngine();
    const statuses: TtsStatus[] = [];
    const controller = new TtsController(engine, { onStateChange: (s) => statuses.push(s) });
    controller.start([{ blockId: 0, text: '第一块。' }, { blockId: 1, text: '第二块。' }], 'zh');
    await flush();
    controller.stop();
    await flush();
    expect(controller.getStatus()).toBe('idle');
    expect(engine.speakCalls()).toHaveLength(1);
    expect(engine.calls.some((c) => c.type === 'stop')).toBe(true);
    expect(statuses).toEqual(['playing', 'idle']);
  });

  it('语速：setRate 影响后续块的 rate，并钳制到 0.5–2', async () => {
    const engine = new MockEngine();
    const controller = new TtsController(engine);
    expect(controller.setRate(1.5)).toBe(1.5);
    expect(controller.setRate(9)).toBe(2);
    controller.start([{ blockId: 0, text: 'One.' }, { blockId: 1, text: 'Two.' }], 'en');
    await flush();
    engine.finishNext();
    await flush();
    expect(engine.speakCalls().map((c) => c.opts?.rate)).toEqual([2, 2]);
    controller.setRate(0.75);
    engine.finishNext();
    await flush();
    expect(controller.getRate()).toBe(0.75);
  });

  it('引擎报错（无语音 / 失败）进入 error 状态并回调错误信息，可重新开始', async () => {
    const engine = new MockEngine();
    engine.speakError = new TtsError('no-voice', '当前设备没有可用的中文语音');
    const errors: Array<[TtsStatus, string | undefined]> = [];
    const controller = new TtsController(engine, { onStateChange: (s, err) => errors.push([s, err]) });
    controller.start([{ blockId: 0, text: '第一块。' }], 'zh');
    await flush();
    expect(controller.getStatus()).toBe('error');
    expect(errors[errors.length - 1]).toEqual(['error', '当前设备没有可用的中文语音']);

    engine.speakError = null;
    engine.autoResolve = true;
    expect(controller.start([{ blockId: 0, text: '重试。' }], 'zh')).toBe(true);
    expect(controller.getStatus()).toBe('playing');
    await flush();
    await flush();
    expect(controller.getStatus()).toBe('idle');
  });

  it('队列播完且调用方返回 true（自动续读下一章）时保持 playing', async () => {
    const engine = new MockEngine();
    engine.autoResolve = true;
    const statuses: TtsStatus[] = [];
    let continued = true;
    const controller = new TtsController(engine, {
      onStateChange: (s) => statuses.push(s),
      onQueueEnd: () => {
        const value = continued;
        continued = false;
        return value;
      },
    });
    controller.start([{ blockId: 0, text: '第一章末。' }], 'zh');
    await flush();
    await flush();
    expect(statuses).toEqual(['playing']);
    expect(controller.getStatus()).toBe('playing');

    controller.start([{ blockId: 0, text: '第二章末。' }], 'zh');
    await flush();
    await flush();
    expect(statuses).toEqual(['playing', 'playing', 'idle']);
    expect(controller.getStatus()).toBe('idle');
  });

  it('空队列不启动；重新 start 会停止旧任务；dispose 后不可再启动', async () => {
    const engine = new MockEngine();
    const controller = new TtsController(engine);
    expect(controller.start([], 'zh')).toBe(false);
    expect(controller.start([{ blockId: 0, text: '   ' }], 'zh')).toBe(false);
    expect(controller.getStatus()).toBe('idle');
    expect(engine.speakCalls()).toHaveLength(0);

    controller.start([{ blockId: 0, text: '旧任务。' }, { blockId: 1, text: '旧任务二。' }], 'zh');
    await flush();
    expect(engine.speakCalls()).toHaveLength(1);
    controller.start([{ blockId: 2, text: '新任务。' }], 'zh');
    await flush();
    expect(engine.speakCalls().map((c) => c.text)).toEqual(['旧任务。', '新任务。']);
    expect(controller.getStatus()).toBe('playing');

    controller.dispose();
    expect(engine.calls.some((c) => c.type === 'dispose')).toBe(true);
    expect(controller.start([{ blockId: 3, text: '不应开始。' }], 'zh')).toBe(false);
  });
});

describe('tts · WebSpeechEngine（jsdom mock）', () => {
  interface FakeUtterance {
    text: string;
    lang: string;
    rate: number;
    voice: unknown;
    onend: (() => void) | null;
    onerror: ((event: { error?: string }) => void) | null;
  }

  function installFakeSpeech(voices: Array<{ voiceURI: string; name: string; lang: string; localService: boolean }>) {
    const spoken: FakeUtterance[] = [];
    const synth = {
      paused: false,
      speak: vi.fn((utterance: FakeUtterance) => {
        spoken.push(utterance);
      }),
      cancel: vi.fn(),
      pause: vi.fn(() => {
        synth.paused = true;
      }),
      resume: vi.fn(() => {
        synth.paused = false;
      }),
      getVoices: vi.fn(() => voices),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    class FakeSpeechSynthesisUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((event: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeSpeechSynthesisUtterance });
    return { synth, spoken };
  }

  afterEach(() => {
    try {
      delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
      delete (window as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
    } catch {
      // ignore
    }
  });

  it('未注入 mock 时不支持 Web Speech：createBestTtsEngine 抛出 unsupported / no-voice 提示', () => {
    // jsdom 默认没有 speechSynthesis
    expect(isSpeechSynthesisSupported()).toBe(false);
    let caught: unknown;
    try {
      createBestTtsEngine();
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(TtsError);
    expect((caught as TtsError).code).toBe('unsupported');
    expect((caught as Error).message).toContain('不支持');
  });

  it('speak 设置 lang / rate / 匹配音色，onend 后 resolve；无匹配语言时提示无语音', async () => {
    const { synth, spoken } = installFakeSpeech([
      { voiceURI: 'zh-voice', name: '中文语音', lang: 'zh-CN', localService: true },
    ]);
    expect(isSpeechSynthesisSupported()).toBe(true);
    const engine = new WebSpeechEngine();
    await engine.init();
    expect(engine.getVoices()).toEqual([{ id: 'zh-voice', name: '中文语音', lang: 'zh-CN', local: true }]);
    const promise = engine.speak('你好，世界。', { lang: 'zh-CN', rate: 1.25 });
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('你好，世界。');
    expect(spoken[0].lang).toBe('zh-CN');
    expect(spoken[0].rate).toBe(1.25);
    expect(spoken[0].voice).toEqual(expect.objectContaining({ voiceURI: 'zh-voice' }));
    spoken[0].onend?.();
    await expect(promise).resolves.toBeUndefined();

    await expect(engine.speak('Hello', { lang: 'en-US', rate: 1 })).rejects.toMatchObject({
      name: 'TtsError',
      code: 'no-voice',
    });
    await expect(engine.speak('Hello', { lang: 'en-US', rate: 1 })).rejects.toThrow('没有可用的英文语音');
    synth.pause();
    expect(synth.paused).toBe(true);
  });

  it('pause / resume / stop：调用浏览器合成器，停止时中止当前朗读', async () => {
    const { synth, spoken } = installFakeSpeech([
      { voiceURI: 'en-voice', name: 'English', lang: 'en-US', localService: true },
    ]);
    const engine = new WebSpeechEngine();
    await engine.init();
    const promise = engine.speak('Long text', { lang: 'en-US', rate: 1 });
    engine.pause();
    expect(synth.pause).toHaveBeenCalledTimes(1);
    engine.resume();
    expect(synth.resume).toHaveBeenCalledTimes(1);
    engine.stop();
    expect(synth.cancel).toHaveBeenCalledTimes(1);
    await expect(promise).rejects.toMatchObject({ name: 'TtsError', code: 'aborted' });
    expect(spoken).toHaveLength(1);

    // onerror: canceled → aborted；其他错误 → failed
    const p2 = engine.speak('again', { lang: 'en-US', rate: 1 });
    spoken[1].onerror?.({ error: 'canceled' });
    await expect(p2).rejects.toMatchObject({ code: 'aborted' });

    const p3 = engine.speak('again', { lang: 'en-US', rate: 1 });
    spoken[2].onerror?.({ error: 'synthesis-failed' });
    await expect(p3).rejects.toMatchObject({ code: 'failed' });
  });
});
