import { useCallback, useEffect, useRef, useState } from 'react';
import type { Book, Chapter } from '../../types';
import { createBestTtsEngine } from '../../lib/ttsEngines';
import {
  clampTtsRate,
  pickVoice,
  TtsController,
  TtsError,
  type TtsChunk,
  type TtsEngine,
  type TtsLang,
  type TtsQueueItem,
  type TtsStatus,
} from '../../lib/tts';

export interface UseReaderTtsOptions {
  book: Book;
  chapter: Chapter;
  chapterIndex: number;
  chapterCount: number;
  frontierBlockId: number | null;
  setChapterIndex: (updater: number | ((prev: number) => number)) => void;
  onErrorToast?: (message: string) => void;
}

export interface ReaderTtsController {
  status: TtsStatus;
  error: string | null;
  notice: string | null;
  rate: number;
  activeBlockId: number | null;
  engineKind: 'web' | 'native' | 'mock' | null;
  chunkIndex: number;
  chunkTotal: number;
  start: (fromBlockId?: number | null) => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  toggle: () => void;
  setRate: (rate: number) => void;
}

function speakable(block: { type: string; text: string }): boolean {
  return block.type !== 'image' && block.type !== 'divider' && block.text.trim().length > 0;
}

function buildItems(chapter: Chapter, fromBlockId?: number | null): TtsQueueItem[] {
  const blocks = (chapter?.blocks ?? []).filter(speakable);
  if (blocks.length === 0) return [];
  let start = 0;
  if (fromBlockId !== undefined && fromBlockId !== null) {
    const index = blocks.findIndex((block) => block.id === fromBlockId);
    if (index >= 0) start = index;
  }
  return blocks.slice(start).map((block) => ({ blockId: block.id, text: block.text }));
}

/** 阅读器朗读：Web Speech / Android 原生 TTS，离开阅读器自动停止，章末自动续读下一章 */
export function useReaderTts({
  book,
  chapter,
  chapterIndex,
  chapterCount,
  frontierBlockId,
  setChapterIndex,
  onErrorToast,
}: UseReaderTtsOptions): ReaderTtsController {
  const [status, setStatus] = useState<TtsStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rate, setRateState] = useState(1);
  const [activeBlockId, setActiveBlockId] = useState<number | null>(null);
  const [engineKind, setEngineKind] = useState<'web' | 'native' | 'mock' | null>(null);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [chunkTotal, setChunkTotal] = useState(0);

  const engineRef = useRef<TtsEngine | null>(null);
  const controllerRef = useRef<TtsController | null>(null);
  const statusRef = useRef<TtsStatus>('idle');
  const rateRef = useRef(1);
  const pendingContinueRef = useRef(false);
  const onErrorToastRef = useRef(onErrorToast);
  onErrorToastRef.current = onErrorToast;
  const setChapterIndexRef = useRef(setChapterIndex);
  setChapterIndexRef.current = setChapterIndex;

  const liveRef = useRef({ book, chapter, chapterIndex, chapterCount, frontierBlockId });
  liveRef.current = { book, chapter, chapterIndex, chapterCount, frontierBlockId };

  const applyStatus = useCallback((next: TtsStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const updateNotice = useCallback((engine: TtsEngine, lang: TtsLang) => {
    if (engine.kind !== 'web') {
      setNotice(null);
      return;
    }
    const chosen = pickVoice(engine.getVoices(), lang);
    if (chosen && !chosen.local) {
      setNotice(`当前使用浏览器在线语音「${chosen.name}」，朗读内容可能经系统语音服务联网处理`);
    } else {
      setNotice(null);
    }
  }, []);

  const ensureController = useCallback(async (): Promise<TtsController> => {
    if (controllerRef.current) return controllerRef.current;
    const engine = createBestTtsEngine();
    await engine.init();
    const controller = new TtsController(engine, {
      onStateChange: (next, message) => {
        applyStatus(next);
        if (next === 'error') {
          const text = message || '朗读失败，请稍后重试';
          setError(text);
          setActiveBlockId(null);
          onErrorToastRef.current?.(text);
        }
      },
      onChunk: (chunk: TtsChunk, index: number, total: number) => {
        setChunkIndex(index);
        setChunkTotal(total);
        updateNotice(engine, chunk.lang);
      },
      onBlock: (blockId: number) => setActiveBlockId(blockId),
      onQueueEnd: () => {
        const live = liveRef.current;
        if (live.chapterIndex < live.book.chapters.length - 1) {
          pendingContinueRef.current = true;
          setChapterIndexRef.current(live.chapterIndex + 1);
          return true;
        }
        pendingContinueRef.current = false;
        setActiveBlockId(null);
        return false;
      },
    });
    controller.setRate(rateRef.current);
    engineRef.current = engine;
    controllerRef.current = controller;
    setEngineKind(engine.kind);
    return controller;
  }, [applyStatus, updateNotice]);

  const start = useCallback(
    async (fromBlockId?: number | null) => {
      setError(null);
      setNotice(null);
      let controller: TtsController;
      try {
        controller = await ensureController();
      } catch (err) {
        const message =
          err instanceof TtsError ? err.message : '当前环境不支持系统语音朗读（未检测到可用的语音引擎）';
        applyStatus('error');
        setError(message);
        setActiveBlockId(null);
        onErrorToastRef.current?.(message);
        return;
      }
      const live = liveRef.current;
      const target = fromBlockId !== undefined && fromBlockId !== null ? fromBlockId : live.frontierBlockId;
      const items = buildItems(live.chapter, target);
      if (items.length === 0) {
        const message = '本章没有可朗读的文本';
        setError(message);
        onErrorToastRef.current?.(message);
        return;
      }
      const ok = controller.start(items, live.book.language);
      if (!ok) {
        const message = '本章没有可朗读的文本';
        setError(message);
        onErrorToastRef.current?.(message);
      }
    },
    [applyStatus, ensureController],
  );

  const pause = useCallback(() => controllerRef.current?.pause(), []);
  const resume = useCallback(() => controllerRef.current?.resume(), []);
  const stop = useCallback(() => {
    pendingContinueRef.current = false;
    controllerRef.current?.stop();
    applyStatus('idle');
    setActiveBlockId(null);
    setError(null);
    setNotice(null);
    setChunkIndex(0);
    setChunkTotal(0);
  }, [applyStatus]);

  const toggle = useCallback(() => {
    const current = statusRef.current;
    const controller = controllerRef.current;
    if (current === 'playing') {
      controller?.pause();
    } else if (current === 'paused') {
      controller?.resume();
    } else {
      void start();
    }
  }, [start]);

  const setRate = useCallback((next: number) => {
    const clamped = controllerRef.current ? controllerRef.current.setRate(next) : clampTtsRate(next, rateRef.current);
    rateRef.current = clamped;
    setRateState(clamped);
  }, []);

  // 章节切换：自动续读（朗读触发）或停止（用户手动跳章）
  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (pendingContinueRef.current) {
      pendingContinueRef.current = false;
      const items = buildItems(chapter, null);
      if (items.length === 0) {
        controller.stop();
        setActiveBlockId(null);
        return;
      }
      controller.start(items, book.language);
      return;
    }
    const current = statusRef.current;
    if (current === 'playing' || current === 'paused') {
      controller.stop();
      applyStatus('idle');
      setActiveBlockId(null);
      setError(null);
      setNotice(null);
      setChunkIndex(0);
      setChunkTotal(0);
    }
  }, [book, chapter, chapterIndex, applyStatus]);

  // 离开阅读器：立即停止朗读并释放引擎
  useEffect(
    () => () => {
      pendingContinueRef.current = false;
      const controller = controllerRef.current;
      const engine = engineRef.current;
      controllerRef.current = null;
      engineRef.current = null;
      try {
        controller?.dispose();
      } catch {
        // ignore
      }
      try {
        engine?.dispose();
      } catch {
        // ignore
      }
    },
    [],
  );

  return {
    status,
    error,
    notice,
    rate,
    activeBlockId,
    engineKind,
    chunkIndex,
    chunkTotal,
    start,
    pause,
    resume,
    stop,
    toggle,
    setRate,
  };
}
