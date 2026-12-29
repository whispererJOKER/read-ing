import { Capacitor, registerPlugin } from '@capacitor/core';
import { pickVoice, TtsError, ttsLangLabel, voiceMatchesLang } from './tts';
import type { TtsEngine, TtsLang, TtsSpeakOptions, TtsVoice } from './tts';

/** 朗读引擎实现：浏览器 Web Speech API 与 Android 原生系统 TTS（Capacitor 本地插件） */

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof (window as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance === 'function'
  );
}

interface NativeTtsEvent {
  utteranceId?: string;
  code?: string;
  message?: string;
}

interface NativeTtsPlugin {
  speak(options: { text: string; lang: string; rate: number; utteranceId: string }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'onDone' | 'onError',
    listener: (data: NativeTtsEvent) => void,
  ): Promise<{ remove: () => Promise<void> | void }>;
}

let nativePlugin: NativeTtsPlugin | null = null;

function getNativePlugin(): NativeTtsPlugin {
  if (!nativePlugin) nativePlugin = registerPlugin<NativeTtsPlugin>('NativeTts');
  return nativePlugin;
}

export function isNativeTtsAvailable(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android' &&
      Capacitor.isPluginAvailable('NativeTts')
    );
  } catch {
    return false;
  }
}

export class WebSpeechEngine implements TtsEngine {
  readonly kind = 'web' as const;
  private readonly synth: SpeechSynthesis;
  private current: { utterance: SpeechSynthesisUtterance; abort: () => void } | null = null;

  constructor() {
    if (!isSpeechSynthesisSupported()) throw new TtsError('unsupported', '当前环境不支持系统语音朗读');
    this.synth = window.speechSynthesis;
  }

  async init(): Promise<void> {
    if (this.getVoices().length > 0) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try {
          this.synth.removeEventListener?.('voiceschanged', onChanged);
        } catch {
          // ignore
        }
        resolve();
      };
      const onChanged = (): void => {
        if (this.getVoices().length > 0) finish();
      };
      const timer = window.setTimeout(finish, 1500);
      try {
        this.synth.addEventListener?.('voiceschanged', onChanged);
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        if (this.getVoices().length > 0) finish();
      }, 60);
    });
  }

  getVoices(): TtsVoice[] {
    try {
      const list = this.synth.getVoices?.() ?? [];
      return Array.from(list).map((voice) => ({
        id: voice.voiceURI || voice.name,
        name: voice.name || voice.voiceURI || 'voice',
        lang: voice.lang || '',
        local: voice.localService !== false,
      }));
    } catch {
      return [];
    }
  }

  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const voices = this.getVoices();
      if (voices.length === 0) {
        reject(new TtsError('no-voice', `当前设备没有可用的${ttsLangLabel(opts.lang)}语音`));
        return;
      }
      const selected = opts.voiceId
        ? voices.find((voice) => voice.id === opts.voiceId && voiceMatchesLang(voice.lang, opts.lang))
        : pickVoice(voices, opts.lang);
      if (!selected) {
        reject(new TtsError('no-voice', `当前设备没有可用的${ttsLangLabel(opts.lang)}语音`));
        return;
      }

      let utterance: SpeechSynthesisUtterance;
      try {
        utterance = new SpeechSynthesisUtterance(text);
      } catch {
        reject(new TtsError('failed', '无法创建语音朗读'));
        return;
      }
      utterance.lang = opts.lang;
      utterance.rate = opts.rate;
      try {
        const raw = Array.from(this.synth.getVoices?.() ?? []).find(
          (voice) => (voice.voiceURI || voice.name) === selected.id,
        );
        if (raw) utterance.voice = raw;
      } catch {
        // ignore
      }

      let settled = false;
      let timer = 0;
      const settle = (error?: unknown): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (this.current?.utterance === utterance) this.current = null;
        if (error) reject(error);
        else resolve();
      };
      utterance.onend = () => settle();
      utterance.onerror = (event: Event) => {
        const code = String((event as { error?: string } | null)?.error ?? '');
        if (code === 'canceled' || code === 'interrupted') settle(new TtsError('aborted', '朗读已取消'));
        else settle(new TtsError('failed', `语音朗读失败（${code || '未知错误'}）`));
      };
      this.current = { utterance, abort: () => settle(new TtsError('aborted', '朗读已取消')) };

      // 某些浏览器在异常长文本上不触发 onend：按朗读时长加保护定时器
      const estimateMs = Math.max(10_000, text.length * 900 + 10_000);
      timer = window.setTimeout(() => {
        if (!settled) {
          try {
            this.synth.cancel();
          } catch {
            // ignore
          }
          settle();
        }
      }, estimateMs);

      try {
        if (this.synth.paused) this.synth.resume();
        this.synth.speak(utterance);
      } catch {
        settle(new TtsError('failed', '启动语音朗读失败'));
      }
    });
  }

  pause(): void {
    try {
      this.synth.pause();
    } catch {
      // ignore
    }
  }

  resume(): void {
    try {
      this.synth.resume();
    } catch {
      // ignore
    }
  }

  stop(): void {
    const current = this.current;
    this.current = null;
    try {
      this.synth.cancel();
    } catch {
      // ignore
    }
    current?.abort();
  }

  dispose(): void {
    this.stop();
  }
}

export class NativeTtsEngine implements TtsEngine {
  readonly kind = 'native' as const;
  private listeners: Array<{ remove: () => Promise<void> | void }> = [];
  private counter = 0;
  private inited = false;
  private current: {
    id: string;
    text: string;
    opts: TtsSpeakOptions;
    paused: boolean;
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null = null;

  async init(): Promise<void> {
    if (this.inited) return;
    const plugin = getNativePlugin();
    const done = await plugin.addListener('onDone', (data) => {
      const cur = this.current;
      if (cur && (!data?.utteranceId || data.utteranceId === cur.id)) cur.resolve();
    });
    const error = await plugin.addListener('onError', (data) => {
      const cur = this.current;
      if (!cur || (data?.utteranceId && data.utteranceId !== cur.id)) return;
      const code = data?.code || 'failed';
      if (code === 'no_voice') cur.reject(new TtsError('no-voice', `当前设备没有可用的${ttsLangLabel(cur.opts.lang)}语音`));
      else if (code === 'aborted') cur.reject(new TtsError('aborted', '朗读已取消'));
      else cur.reject(new TtsError('failed', data?.message || '系统语音朗读失败'));
    });
    this.listeners.push(done, error);
    this.inited = true;
  }

  getVoices(): TtsVoice[] {
    return [
      { id: 'system-zh-CN', name: 'Android 系统语音（中文）', lang: 'zh-CN', local: true },
      { id: 'system-en-US', name: 'Android 系统语音（英文）', lang: 'en-US', local: true },
    ];
  }

  speak(text: string, opts: TtsSpeakOptions): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const plugin = getNativePlugin();
      const id = `tts-${++this.counter}`;
      const cur = {
        id,
        text,
        opts,
        paused: false,
        resolve: () => {
          if (this.current === cur) this.current = null;
          resolve();
        },
        reject: (error: unknown) => {
          if (this.current === cur) this.current = null;
          reject(error);
        },
      };
      this.current = cur;
      plugin.speak({ text, lang: opts.lang, rate: opts.rate, utteranceId: id }).catch((err: unknown) => {
        if (this.current === cur) {
          this.current = null;
          cur.reject(new TtsError('failed', err instanceof Error ? err.message : '系统语音朗读失败'));
        }
      });
    });
  }

  pause(): void {
    const cur = this.current;
    if (!cur) return;
    cur.paused = true;
    void getNativePlugin()
      .stop()
      .catch(() => {});
  }

  resume(): void {
    const cur = this.current;
    if (!cur || !cur.paused) return;
    cur.paused = false;
    void getNativePlugin()
      .speak({ text: cur.text, lang: cur.opts.lang, rate: cur.opts.rate, utteranceId: cur.id })
      .catch(() => {});
  }

  stop(): void {
    const cur = this.current;
    this.current = null;
    void getNativePlugin()
      .stop()
      .catch(() => {});
    cur?.reject(new TtsError('aborted', '朗读已取消'));
  }

  dispose(): void {
    this.stop();
    for (const listener of this.listeners) {
      try {
        void listener.remove();
      } catch {
        // ignore
      }
    }
    this.listeners = [];
    this.inited = false;
  }
}

/** 选择可用引擎：Android 原生系统 TTS 优先，其次浏览器 Web Speech API；都不可用抛出 unsupported */
export function createBestTtsEngine(): TtsEngine {
  if (isNativeTtsAvailable()) {
    try {
      return new NativeTtsEngine();
    } catch {
      // fall through to web speech
    }
  }
  if (isSpeechSynthesisSupported()) return new WebSpeechEngine();
  throw new TtsError('unsupported', '当前环境不支持系统语音朗读（未检测到可用的语音引擎）');
}
