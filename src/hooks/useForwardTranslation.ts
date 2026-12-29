import { useCallback, useEffect, useRef, useState } from 'react';
import type { AIConfig, Book } from '../types';
import { isAIConfigured, isAbortError, translateBatchItems, translateText } from '../lib/ai';
import {
  FORWARD_PRETRANSLATION_DEFAULT_CHARS,
  FORWARD_PRETRANSLATION_MAX_CHARS,
  FORWARD_PRETRANSLATION_MIN_CHARS,
  batchInputTokenBudget,
  computeRetryDelay,
  estimateTokens,
  isFatalConfigError,
  isRetryableTranslationError,
  planBatchRequests,
  planForwardWindow,
  type ForwardWindowItem,
} from '../lib/translationBatch';
import { translationKey } from '../components/reader/utils';
import type { ToastContextValue } from '../components/ToastProvider';

export type ForwardJobStatus = 'idle' | 'running' | 'paused' | 'done' | 'error';

export interface ForwardJobState {
  status: ForwardJobStatus;
  active: boolean;
  paused: boolean;
  done: number;
  total: number;
  failed: number;
  charsTotal: number;
  charsDone: number;
  windowChars: number;
  error?: string;
}

export const IDLE_FORWARD_JOB: ForwardJobState = {
  status: 'idle',
  active: false,
  paused: false,
  done: 0,
  total: 0,
  failed: 0,
  charsTotal: 0,
  charsDone: 0,
  windowChars: FORWARD_PRETRANSLATION_DEFAULT_CHARS,
};

export interface UseForwardTranslationOptions {
  book: Book;
  ai: AIConfig;
  targetLanguage: string;
  currentChapterIndex: number;
  getStartBlockId: () => number | undefined;
  loadChapterTranslations: (bookId: string, chapterIndex: number, targetLanguage: string) => Promise<Record<number, string>>;
  saveChapterTranslation: (entry: import('../types').TranslationEntry) => Promise<void>;
  injectTranslations?: (chapterIndex: number, targetLanguage: string, map: Record<number, string>) => void;
  toast: ToastContextValue;
}

export interface ForwardTranslationApi {
  job: ForwardJobState;
  start(windowChars?: number): Promise<void>;
  pause(): void;
  resume(): void;
  cancel(): void;
  retryFailed(): Promise<void>;
}

interface ForwardTask {
  bookId: string;
  ai: AIConfig;
  targetLanguage: string;
  windowChars: number;
  pending: ForwardWindowItem[];
  done: number;
  failed: number;
  charsTotal: number;
  charsDone: number;
  paused: boolean;
  cancelled: boolean;
  controller: AbortController | null;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isAbortOrPaused(err: unknown, task: ForwardTask, controller?: AbortController): boolean {
  return task.cancelled || task.paused || !!controller?.signal.aborted || isAbortError(err);
}

/**
 * 有界、可暂停/取消/缓存的前向预翻译（按原文字符窗口：默认 600，最多 5000）。
 * - 仅在用户显式点击启动后调用用户自行配置的 API；
 * - 当前阅读位置开始按顺序取整段，跳过已有译文缓存；
 * - 按模型上下文预算分批并严格校验响应 ID 齐全/唯一/顺序；失败回退现有逐段翻译；
 * - 指数退避重试；离开书籍/改 AI 配置/切目标语言自动取消，已完成缓存保留。
 */
export function useForwardTranslation(options: UseForwardTranslationOptions): ForwardTranslationApi {
  const { book, ai, targetLanguage } = options;
  const [job, setJob] = useState<ForwardJobState>(IDLE_FORWARD_JOB);
  const taskRef = useRef<ForwardTask | null>(null);
  const lastWindowRef = useRef<number>(FORWARD_PRETRANSLATION_DEFAULT_CHARS);
  const bookRef = useRef(book);
  bookRef.current = book;
  const aiRef = useRef(ai);
  aiRef.current = ai;
  const targetRef = useRef(targetLanguage);
  targetRef.current = targetLanguage;
  const ioRef = useRef(options);
  ioRef.current = options;

  const publish = useCallback((task: ForwardTask, status: ForwardJobStatus, active: boolean, error?: string) => {
    if (taskRef.current !== task) return;
    setJob({
      status,
      active,
      paused: task.paused,
      done: task.done,
      total: task.pending.length + task.done + task.failed,
      failed: task.failed,
      charsTotal: task.charsTotal,
      charsDone: task.charsDone,
      windowChars: task.windowChars,
      error,
    });
  }, []);

  const saveResult = useCallback(async (task: ForwardTask, item: ForwardWindowItem, text: string): Promise<boolean> => {
    const bk = bookRef.current;
    try {
      await ioRef.current.saveChapterTranslation({
        key: translationKey(bk.id, item.chapterIndex, task.targetLanguage, item.blockId),
        bookId: bk.id,
        chapterIndex: item.chapterIndex,
        targetLanguage: task.targetLanguage,
        blockId: item.blockId,
        text,
        model: task.ai.model,
        createdAt: Date.now(),
      });
      ioRef.current.injectTranslations?.(item.chapterIndex, task.targetLanguage, { [item.blockId]: text });
      return true;
    } catch (err) {
      console.warn('[readest] 保存预翻译缓存失败', err);
      return false;
    }
  }, []);

  const translateSingleWithRetry = useCallback(
    async (
      task: ForwardTask,
      item: ForwardWindowItem,
      opts: { maxRetries: number; isBatchFallback?: boolean },
    ): Promise<string | null> => {
      const bk = bookRef.current;
      const chapterTitle = bk.chapters[item.chapterIndex]?.title ?? '';
      let lastError: unknown = null;
      for (let attempt = 0; attempt <= opts.maxRetries; attempt += 1) {
        if (task.cancelled || task.paused) return null;
        const controller = new AbortController();
        task.controller = controller;
        try {
          const text = await translateText(task.ai, item.text, {
            bookTitle: bk.title,
            chapterTitle,
            targetLanguage: task.targetLanguage,
            customPrompt: task.ai.customPrompt,
            signal: controller.signal,
          });
          task.controller = null;
          if (task.cancelled || task.paused) return null;
          return text.trim() || null;
        } catch (err) {
          task.controller = null;
          lastError = err;
          if (isAbortOrPaused(err, task, controller)) return null;
          if (isFatalConfigError(err)) throw err;
          if (!isRetryableTranslationError(err) || attempt >= opts.maxRetries) break;
          await wait(computeRetryDelay(attempt, opts.isBatchFallback ? 160 : 200));
        }
      }
      if (lastError && !task.cancelled && !task.paused) {
        console.warn('[readest] 预翻译单段失败', lastError);
      }
      return null;
    },
    [],
  );

  const runTask = useCallback(
    async (task: ForwardTask): Promise<void> => {
      while (task.pending.length > 0 && !task.cancelled && !task.paused && taskRef.current === task) {
        const bk = bookRef.current;
        const maxItemTokens = batchInputTokenBudget(task.ai.model) - 160 - 24 - 48;
        const batchable = task.pending.filter((item) => estimateTokens(item.text) + 24 <= maxItemTokens);
        if (batchable.length === 0) {
          const item = task.pending[0];
          let text: string | null = null;
          try {
            text = await translateSingleWithRetry(task, item, { maxRetries: 2 });
          } catch (err) {
            if (task.cancelled || task.paused) return;
            task.failed += 1;
            task.pending = task.pending.filter((it) => it !== item);
            if (!isAbortError(err)) {
              taskRef.current = null;
              setJob({
                status: 'error',
                active: false,
                paused: false,
                done: task.done,
                total: task.pending.length + task.done + task.failed,
                failed: task.failed,
                charsTotal: task.charsTotal,
                charsDone: task.charsDone,
                windowChars: task.windowChars,
                error: err instanceof Error ? err.message : '预翻译失败',
              });
              ioRef.current.toast.error(err instanceof Error ? err.message : '预翻译失败');
              return;
            }
          }
          if (task.cancelled || task.paused) return;
          if (text) {
            const saved = await saveResult(task, item, text);
            if (saved) {
              task.done += 1;
              task.charsDone += item.charCount;
            } else {
              task.failed += 1;
            }
          } else {
            task.failed += 1;
          }
          task.pending = task.pending.filter((it) => it !== item);
          publish(task, 'running', true);
          continue;
        }

        const batches = planBatchRequests(
          batchable.map((item) => ({ chapterIndex: item.chapterIndex, blockId: item.blockId, text: item.text })),
          { model: task.ai.model, targetLanguage: task.targetLanguage, customPrompt: task.ai.customPrompt },
        );
        if (batches.length === 0) break;
        const batch = batches[0];
        const coveredKeys = new Set(batch.items.map((item) => item.sourceKey));
        const covered = task.pending.filter((item) => coveredKeys.has(`${item.chapterIndex}:${item.blockId}`));
        let results: Map<string, string> | null = null;
        let lastError: unknown = null;
        let fatalError: unknown = null;

        for (let attempt = 0; attempt <= 2; attempt += 1) {
          if (task.cancelled || task.paused) return;
          const controller = new AbortController();
          task.controller = controller;
          try {
            results = await translateBatchItems(task.ai, batch, {
              targetLanguage: task.targetLanguage,
              customPrompt: task.ai.customPrompt,
              bookTitle: bk.title,
              chapterTitle: bk.chapters[covered[0]?.chapterIndex ?? 0]?.title,
              signal: controller.signal,
            });
            task.controller = null;
            lastError = null;
            break;
          } catch (err) {
            task.controller = null;
            lastError = err;
            if (isAbortOrPaused(err, task, controller)) return;
            if (isFatalConfigError(err)) {
              fatalError = err;
              break;
            }
            if (!isRetryableTranslationError(err) || attempt >= 2) break;
            await wait(computeRetryDelay(attempt, 160));
          }
        }
        if (task.cancelled || task.paused) return;

        if (fatalError) {
          task.failed += covered.length;
          task.pending = task.pending.filter((item) => !coveredKeys.has(`${item.chapterIndex}:${item.blockId}`));
          taskRef.current = null;
          const message = fatalError instanceof Error ? fatalError.message : '预翻译请求失败';
          setJob({
            status: 'error',
            active: false,
            paused: false,
            done: task.done,
            total: task.pending.length + task.done + task.failed,
            failed: task.failed,
            charsTotal: task.charsTotal,
            charsDone: task.charsDone,
            windowChars: task.windowChars,
            error: message,
          });
          ioRef.current.toast.error(message, { title: '预翻译已停止' });
          return;
        }

        const finalized = new Map<string, string>();
        const failedCovered = new Set<string>();
        if (results) {
          for (const item of covered) {
            const text = results.get(`${item.chapterIndex}:${item.blockId}`);
            if (text && text.trim()) finalized.set(`${item.chapterIndex}:${item.blockId}`, text.trim());
            else failedCovered.add(`${item.chapterIndex}:${item.blockId}`);
          }
        } else {
          console.warn('[readest] 批量预翻译失败，回退逐段翻译', lastError);
          for (const item of covered) {
            if (task.cancelled || task.paused) return;
            let text: string | null = null;
            try {
              text = await translateSingleWithRetry(task, item, { maxRetries: 1, isBatchFallback: true });
            } catch (err) {
              if (task.cancelled || task.paused) return;
              const message = err instanceof Error ? err.message : '预翻译请求失败';
              task.failed += covered.length;
              task.pending = task.pending.filter((it) => !coveredKeys.has(`${it.chapterIndex}:${it.blockId}`));
              taskRef.current = null;
              setJob({
                status: 'error',
                active: false,
                paused: false,
                done: task.done,
                total: task.pending.length + task.done + task.failed,
                failed: task.failed,
                charsTotal: task.charsTotal,
                charsDone: task.charsDone,
                windowChars: task.windowChars,
                error: message,
              });
              ioRef.current.toast.error(message, { title: '预翻译已停止' });
              return;
            }
            if (task.cancelled || task.paused) return;
            const key = `${item.chapterIndex}:${item.blockId}`;
            if (text && text.trim()) finalized.set(key, text.trim());
            else failedCovered.add(key);
          }
        }
        if (task.cancelled || task.paused) return;

        for (const item of covered) {
          const key = `${item.chapterIndex}:${item.blockId}`;
          if (failedCovered.has(key)) {
            task.failed += 1;
            continue;
          }
          const text = finalized.get(key);
          if (!text) {
            task.failed += 1;
            continue;
          }
          const saved = await saveResult(task, item, text);
          if (saved) {
            task.done += 1;
            task.charsDone += item.charCount;
          } else {
            task.failed += 1;
          }
        }
        task.pending = task.pending.filter((item) => !coveredKeys.has(`${item.chapterIndex}:${item.blockId}`));
        task.controller = null;
        publish(task, 'running', true);
      }

      if (taskRef.current !== task) return;
      if (task.cancelled) return;
      if (task.paused) {
        publish(task, 'paused', false);
        return;
      }
      taskRef.current = null;
      const total = task.done + task.failed;
      setJob({
        status: 'done',
        active: false,
        paused: false,
        done: task.done,
        total,
        failed: task.failed,
        charsTotal: task.charsTotal,
        charsDone: task.charsDone,
        windowChars: task.windowChars,
      });
      if (task.failed > 0) {
        ioRef.current.toast.showToast(`预翻译完成 ${task.done} 段（${task.charsDone} 字符），${task.failed} 段失败可重试`, {
          type: 'warning',
        });
      } else if (task.done > 0) {
        ioRef.current.toast.success(`预翻译完成：${task.done} 段（${task.charsDone} 字符）已缓存`);
      }
    },
    [publish, saveResult, translateSingleWithRetry],
  );

  const start = useCallback(
    async (requestedChars?: number): Promise<void> => {
      const cleanChars = Math.min(
        FORWARD_PRETRANSLATION_MAX_CHARS,
        Math.max(
          FORWARD_PRETRANSLATION_MIN_CHARS,
          Math.floor(Number(requestedChars ?? FORWARD_PRETRANSLATION_DEFAULT_CHARS) || FORWARD_PRETRANSLATION_DEFAULT_CHARS),
        ),
      );
      lastWindowRef.current = cleanChars;
      const ak = aiRef.current;
      const bk = bookRef.current;
      const lang = targetRef.current || ak.targetLanguage;
      if (!isAIConfigured(ak)) {
        ioRef.current.toast.info('请先完成 AI 翻译配置');
        return;
      }
      if (taskRef.current) {
        taskRef.current.cancelled = true;
        taskRef.current.controller?.abort();
        taskRef.current = null;
      }
      const startBlockId = ioRef.current.getStartBlockId();
      const startChapterIndex = Math.min(
        Math.max(0, bk.chapters.length - 1),
        Math.max(0, Math.floor(ioRef.current.currentChapterIndex || 0)),
      );
      const effectivePlan = planForwardWindow(bk, { startChapterIndex, startBlockId, windowChars: cleanChars });
      if (effectivePlan.items.length === 0) {
        if (effectivePlan.firstOversize) {
          ioRef.current.toast.error(`当前段落超过预翻译上限（${cleanChars} 字符），请使用单段翻译或减小分段。`);
        } else {
          ioRef.current.toast.info('当前位置之后没有可预翻译的段落');
        }
        return;
      }
      const task: ForwardTask = {
        bookId: bk.id,
        ai: { ...ak, targetLanguage: lang },
        targetLanguage: lang,
        windowChars: cleanChars,
        pending: [],
        done: 0,
        failed: 0,
        charsTotal: 0,
        charsDone: 0,
        paused: false,
        cancelled: false,
        controller: null,
      };
      taskRef.current = task;
      setJob({
        status: 'running',
        active: true,
        paused: false,
        done: 0,
        total: effectivePlan.items.length,
        failed: 0,
        charsTotal: effectivePlan.totalChars,
        charsDone: 0,
        windowChars: cleanChars,
      });

      const cachedByChapter = new Map<number, Record<number, string>>();
      const chapters = [...new Set(effectivePlan.items.map((item) => item.chapterIndex))];
      for (const ch of chapters) {
        try {
          cachedByChapter.set(ch, await ioRef.current.loadChapterTranslations(bk.id, ch, lang));
        } catch {
          cachedByChapter.set(ch, {});
        }
      }
      if (task.cancelled || taskRef.current !== task) return;
      const uncached = effectivePlan.items.filter((item) => {
        const cache = cachedByChapter.get(item.chapterIndex) ?? {};
        return !cache[item.blockId];
      });
      const charsTotal = uncached.reduce((n, item) => n + item.charCount, 0);
      if (uncached.length === 0) {
        taskRef.current = null;
        setJob({ ...IDLE_FORWARD_JOB, status: 'idle', windowChars: cleanChars });
        ioRef.current.toast.info('该窗口内段落都已有译文缓存，无需重复翻译');
        return;
      }
      task.pending = uncached;
      task.charsTotal = charsTotal;
      setJob({
        status: 'running',
        active: true,
        paused: false,
        done: 0,
        total: uncached.length,
        failed: 0,
        charsTotal,
        charsDone: 0,
        windowChars: cleanChars,
      });
      void runTask(task);
    },
    [runTask],
  );

  const pause = useCallback(() => {
    const task = taskRef.current;
    if (!task || task.paused || task.cancelled) return;
    task.paused = true;
    task.controller?.abort();
    task.controller = null;
    publish(task, 'paused', false);
    ioRef.current.toast.info('已暂停预翻译，已完成译文已缓存');
  }, [publish]);

  const resume = useCallback(() => {
    const task = taskRef.current;
    if (!task || !task.paused || task.cancelled) return;
    task.paused = false;
    task.controller = null;
    publish(task, 'running', true);
    void runTask(task);
  }, [publish, runTask]);

  const cancel = useCallback(() => {
    const task = taskRef.current;
    if (!task) return;
    task.cancelled = true;
    task.controller?.abort();
    task.controller = null;
    taskRef.current = null;
    setJob({ ...IDLE_FORWARD_JOB, windowChars: task.windowChars });
    ioRef.current.toast.info(`已取消预翻译，已完成的 ${task.done} 段缓存保留`);
  }, []);

  const retryFailed = useCallback(async () => {
    await start(lastWindowRef.current);
  }, [start]);

  const aiKey = `${ai.provider}|${ai.baseUrl}|${ai.model}|${ai.apiKey}|${ai.targetLanguage}|${ai.customPrompt}|${ai.temperature}|${ai.stream}`;
  useEffect(() => {
    return () => {
      const task = taskRef.current;
      if (task) {
        task.cancelled = true;
        task.controller?.abort();
        task.controller = null;
        taskRef.current = null;
      }
      setJob(IDLE_FORWARD_JOB);
    };
  }, [book.id, aiKey, targetLanguage]);

  useEffect(
    () => () => {
      const task = taskRef.current;
      if (task) {
        task.cancelled = true;
        task.controller?.abort();
        task.controller = null;
        taskRef.current = null;
      }
    },
    [],
  );

  return { job, start, pause, resume, cancel, retryFailed };
}
