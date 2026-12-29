import type { BookLanguage } from '../types';
import { countCjkChars, countLatinWords } from './words';

/** 朗读核心（无 DOM 依赖）：语言/音色选择、长文本分块、播放状态机；可注入 mock 引擎单测。 */

export type TtsLang = 'zh-CN' | 'en-US';
export type TtsStatus = 'idle' | 'playing' | 'paused' | 'error';

export interface TtsVoice {
  id: string;
  name: string;
  lang: string;
  local: boolean;
}

export interface TtsSpeakOptions {
  lang: TtsLang;
  rate: number;
  voiceId?: string;
}

export type TtsErrorCode = 'unsupported' | 'no-voice' | 'aborted' | 'failed';

export class TtsError extends Error {
  readonly code: TtsErrorCode;
  constructor(code: TtsErrorCode, message: string) {
    super(message);
    this.name = 'TtsError';
    this.code = code;
  }
}

export interface TtsEngine {
  readonly kind: 'web' | 'native' | 'mock';
  init(): Promise<void>;
  getVoices(): TtsVoice[];
  /** 朗读一段文本，结束（或出错/被停止）时 settle */
  speak(text: string, opts: TtsSpeakOptions): Promise<void>;
  pause(): void;
  resume(): void;
  stop(): void;
  dispose(): void;
}

export interface TtsQueueItem {
  blockId: number;
  text: string;
}

export interface TtsChunk {
  blockId: number;
  text: string;
  lang: TtsLang;
}

export const TTS_RATE_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
export const TTS_MAX_CHUNK_ZH = 90;
export const TTS_MAX_CHUNK_EN = 180;
export const TTS_MIN_RATE = 0.5;
export const TTS_MAX_RATE = 2;

export function clampTtsRate(rate: unknown, fallback = 1): number {
  const n = typeof rate === 'number' ? rate : Number(rate);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(TTS_MAX_RATE, Math.max(TTS_MIN_RATE, Math.round(n * 100) / 100));
}

/** 根据书籍语言与文本内容选择朗读语言（中英混排按文本主体判断） */
export function resolveTtsLang(bookLanguage: BookLanguage, text: string): TtsLang {
  if (bookLanguage === 'zh') return 'zh-CN';
  if (bookLanguage === 'en') return 'en-US';
  const cjk = countCjkChars(text);
  const latin = countLatinWords(text);
  const total = cjk + latin;
  if (total === 0) return 'zh-CN';
  return cjk / total > 0.15 ? 'zh-CN' : 'en-US';
}

export function ttsLangLabel(lang: TtsLang): string {
  return lang === 'zh-CN' ? '中文' : '英文';
}

/** 将一段文本拆成适合 TTS 的短块（按句切分，超长句再按标点/长度硬切，合并到不超过上限） */
export function splitSpeechChunks(text: string, lang: TtsLang, maxLen?: number): string[] {
  const limit = Math.max(8, Math.floor(maxLen ?? (lang === 'zh-CN' ? TTS_MAX_CHUNK_ZH : TTS_MAX_CHUNK_EN)));
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  if (clean.length <= limit) return [clean];

  const rough = clean
    .split(/(?<=[。！？!?；;])|(?<=\.)(?=\s|$)/)
    .map((part) => part.trim())
    .filter(Boolean);
  const pieces: string[] = [];
  for (const part of rough) {
    if (part.length <= limit) {
      pieces.push(part);
      continue;
    }
    let rest = part;
    while (rest.length > limit) {
      const windowStr = rest.slice(0, limit + 1);
      let cut = -1;
      for (const sep of ['，', ',', '、', '：', ':', ' ', '—', '-']) {
        const idx = windowStr.lastIndexOf(sep);
        if (idx >= Math.floor(limit * 0.5)) cut = Math.max(cut, idx + 1);
      }
      if (cut <= 0) cut = limit;
      const head = rest.slice(0, cut).trim();
      if (head) pieces.push(head);
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (!piece) continue;
    if (!current) {
      current = piece;
      continue;
    }
    const candidate = lang === 'zh-CN' ? `${current}${piece}` : `${current} ${piece}`;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function normLang(lang: string): string {
  return String(lang || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');
}

export function voiceMatchesLang(voiceLang: string, target: TtsLang): boolean {
  const v = normLang(voiceLang);
  if (!v) return false;
  if (target === 'zh-CN') return v.startsWith('zh') || v.startsWith('cmn') || v.includes('chinese');
  return v.startsWith('en') || v.includes('english');
}

/** 选择最合适的音色：精确语言优先、本机音色优先；同分时中文避免港台口音 */
export function pickVoice(voices: TtsVoice[], target: TtsLang): TtsVoice | undefined {
  const targetNorm = normLang(target);
  const primary = targetNorm.split('-')[0];
  let best: TtsVoice | undefined;
  let bestScore = -1;
  for (const voice of voices ?? []) {
    const v = normLang(voice.lang);
    if (!v) continue;
    let match = 0;
    if (v === targetNorm || v.replace(/-/g, '') === targetNorm.replace(/-/g, '')) match = 3;
    else if (v === primary || v.startsWith(`${primary}-`)) match = 2;
    else if (target === 'zh-CN' && (v.startsWith('cmn') || v.startsWith('zh'))) match = 2;
    else if (voiceMatchesLang(v, target)) match = 1;
    if (match === 0) continue;
    let score = match * 10 + (voice.local ? 4 : 0);
    if (target === 'zh-CN') {
      if (v.startsWith('zh-cn') || v.startsWith('zh-hans') || v.startsWith('cmn-hans')) score += 2;
      else if (v.startsWith('zh-tw') || v.startsWith('zh-hk') || v.startsWith('zh-hant')) score -= 3;
    } else if (v.startsWith('en-us')) {
      score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

export interface TtsControllerOptions {
  onStateChange?: (status: TtsStatus, error?: string) => void;
  onChunk?: (chunk: TtsChunk, index: number, total: number) => void;
  onBlock?: (blockId: number) => void;
  /** 队列播完；返回 true 表示调用方会立即接续下一个队列（保持 playing 状态） */
  onQueueEnd?: () => boolean | void;
  maxChunkZh?: number;
  maxChunkEn?: number;
}

/** 朗读控制器：跨块顺序朗读、暂停/继续/停止/语速、错误状态 */
export class TtsController {
  private readonly engine: TtsEngine;
  private readonly opts: TtsControllerOptions;
  private chunks: TtsChunk[] = [];
  private cursor = 0;
  private generation = 0;
  private status: TtsStatus = 'idle';
  private rate = 1;
  private disposed = false;
  private activeBlockId: number | null = null;

  constructor(engine: TtsEngine, opts: TtsControllerOptions = {}) {
    this.engine = engine;
    this.opts = opts;
  }

  getStatus(): TtsStatus {
    return this.status;
  }

  getRate(): number {
    return this.rate;
  }

  setRate(rate: number): number {
    this.rate = clampTtsRate(rate, this.rate);
    return this.rate;
  }

  buildChunks(items: TtsQueueItem[], bookLanguage: BookLanguage): TtsChunk[] {
    const chunks: TtsChunk[] = [];
    for (const item of items) {
      const text = String(item?.text ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) continue;
      const lang = resolveTtsLang(bookLanguage, text);
      const maxLen = lang === 'zh-CN' ? this.opts.maxChunkZh : this.opts.maxChunkEn;
      for (const part of splitSpeechChunks(text, lang, maxLen)) chunks.push({ blockId: item.blockId, text: part, lang });
    }
    return chunks;
  }

  start(items: TtsQueueItem[], bookLanguage: BookLanguage): boolean {
    if (this.disposed) return false;
    const chunks = this.buildChunks(items, bookLanguage);
    if (chunks.length === 0) return false;
    this.generation += 1;
    try {
      this.engine.stop();
    } catch {
      // ignore
    }
    this.chunks = chunks;
    this.cursor = 0;
    this.activeBlockId = null;
    this.setStatus('playing');
    void this.run(this.generation);
    return true;
  }

  private async run(gen: number): Promise<void> {
    while (gen === this.generation && this.cursor < this.chunks.length) {
      const chunk = this.chunks[this.cursor];
      if (this.activeBlockId !== chunk.blockId) {
        this.activeBlockId = chunk.blockId;
        this.opts.onBlock?.(chunk.blockId);
      }
      this.opts.onChunk?.(chunk, this.cursor, this.chunks.length);
      try {
        await this.engine.speak(chunk.text, { lang: chunk.lang, rate: this.rate });
      } catch (err) {
        if (gen !== this.generation) return;
        if (err instanceof TtsError && err.code === 'aborted') return;
        this.fail(err);
        return;
      }
      if (gen !== this.generation) return;
      this.cursor += 1;
    }
    if (gen !== this.generation) return;
    const continued = this.opts.onQueueEnd?.() === true;
    if (gen !== this.generation) return;
    if (continued) this.status = 'playing';
    else this.setStatus('idle');
  }

  pause(): void {
    if (this.status !== 'playing') return;
    try {
      this.engine.pause();
    } catch {
      // ignore
    }
    this.setStatus('paused');
  }

  resume(): void {
    if (this.status !== 'paused') return;
    try {
      this.engine.resume();
    } catch (err) {
      this.fail(err);
      return;
    }
    this.setStatus('playing');
  }

  stop(): void {
    this.generation += 1;
    this.chunks = [];
    this.cursor = 0;
    this.activeBlockId = null;
    try {
      this.engine.stop();
    } catch {
      // ignore
    }
    if (this.status !== 'idle') this.setStatus('idle');
    else this.status = 'idle';
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.chunks = [];
    this.cursor = 0;
    this.status = 'idle';
    try {
      this.engine.stop();
      this.engine.dispose();
    } catch {
      // ignore
    }
  }

  private fail(err: unknown): void {
    this.generation += 1;
    try {
      this.engine.stop();
    } catch {
      // ignore
    }
    const message = err instanceof TtsError ? err.message : `朗读失败：${err instanceof Error ? err.message : '未知错误'}`;
    this.setStatus('error', message);
  }

  private setStatus(status: TtsStatus, error?: string): void {
    this.status = status;
    this.opts.onStateChange?.(status, error);
  }
}
