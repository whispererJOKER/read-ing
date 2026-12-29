/**
 * AI 译文状态机：缓存加载、单段流式翻译、整章 / 可见段落并发任务（并发 2）、取消、重试与清除。
 *
 * 状态：
 * - translations: 已完成 / 已缓存的译文（blockId → text）
 * - streaming: 流式输出中的当前文本（45ms 合并刷新，保证流畅且不过度渲染）
 * - loading: 正在请求中的段落（单段或整章任务）
 * - errors: 段落级错误信息（可重试）
 * - chapterJob: 整章 / 可见段落任务进度（active / done / total / succeeded / failed / cancelled / scope）
 *
 * 取消与竞态：
 * - 每个请求持有独立 AbortController 与请求令牌（token），旧请求被取消后不会清除新请求的状态；
 * - 切章 / 切换目标语言 / 卸载：epoch 递增并中止全部请求，旧请求结果不再写入状态；
 * - 再次发起整章 / 停止翻译 / 清除本章：中止旧任务，保留已完成缓存。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AIConfig, Block, Book, TranslationEntry } from '../../types';
import { isAIConfigured, isAbortError, translateText } from '../../lib/ai';
import type { ToastContextValue } from '../ToastProvider';
import { isTranslatableBlock, translationKey } from './utils';

export interface ChapterJobState {
  active: boolean;
  done: number;
  total: number;
  succeeded: number;
  failed: number;
  cancelled: boolean;
  scope: 'chapter' | 'visible' | null;
}

export const IDLE_CHAPTER_JOB: ChapterJobState = {
  active: false,
  done: 0,
  total: 0,
  succeeded: 0,
  failed: 0,
  cancelled: false,
  scope: null,
};

export interface UseTranslationEngineOptions {
  book: Book;
  chapterIndex: number;
  ai: AIConfig;
  loadChapterTranslations: (
    bookId: string,
    chapterIndex: number,
    targetLanguage: string,
  ) => Promise<Record<number, string>>;
  saveChapterTranslation: (entry: TranslationEntry) => Promise<void>;
  clearChapterTranslations: (bookId: string, chapterIndex: number, targetLanguage: string) => Promise<void>;
  toast: ToastContextValue;
}

export interface TranslationEngineApi {
  translations: Record<number, string>;
  streaming: Record<number, string>;
  loading: Record<number, boolean>;
  errors: Record<number, string>;
  chapterJob: ChapterJobState;
  cacheLoading: boolean;
  /**
   * 当前状态所属的 `bookId:chapterIndex:targetLanguage`。
   * 切章 / 切语言后的首帧（effect 尚未执行）会与当前 key 不一致，UI 应视为空状态，避免闪现上一章译文。
   */
  syncedKey: string;
  loadingCount: number;
  translateBlock(blockId: number, opts?: { force?: boolean; aiOverride?: AIConfig }): Promise<boolean>;
  startChapterJob(opts?: { force?: boolean; aiOverride?: AIConfig }): Promise<void>;
  startBlocksJob(
    blockIds: number[] | null,
    scope?: 'chapter' | 'visible',
    opts?: { force?: boolean; aiOverride?: AIConfig },
  ): Promise<void>;
  stopAll(): void;
  clearChapter(): Promise<void>;
  dismissJobSummary(): void;
  /** 外部（前向预翻译）写入当前章/目标语言的缓存后同步到 UI */
  injectTranslations(chapterIndex: number, targetLanguage: string, map: Record<number, string>): void;
}

interface JobInternal {
  id: number;
  cancelled: boolean;
  silent: boolean;
  controllers: Set<AbortController>;
}

interface TranslationContext {
  ai: AIConfig;
  epoch: number;
  chapterBlocks: Block[];
  bookId: string;
  chapterIndex: number;
  chapterTitle: string;
  bookTitle: string;
}

const STREAM_FLUSH_MS = 45;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function useTranslationEngine(options: UseTranslationEngineOptions): TranslationEngineApi {
  const { book, chapterIndex, ai } = options;

  const bookRef = useRef(book);
  bookRef.current = book;
  const chapterIndexRef = useRef(chapterIndex);
  chapterIndexRef.current = chapterIndex;
  const aiRef = useRef(ai);
  aiRef.current = ai;
  const ioRef = useRef({
    loadChapterTranslations: options.loadChapterTranslations,
    saveChapterTranslation: options.saveChapterTranslation,
    clearChapterTranslations: options.clearChapterTranslations,
    toast: options.toast,
  });
  ioRef.current = {
    loadChapterTranslations: options.loadChapterTranslations,
    saveChapterTranslation: options.saveChapterTranslation,
    clearChapterTranslations: options.clearChapterTranslations,
    toast: options.toast,
  };

  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [streaming, setStreaming] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState<Record<number, boolean>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [chapterJob, setChapterJob] = useState<ChapterJobState>(IDLE_CHAPTER_JOB);
  const [cacheLoading, setCacheLoading] = useState<boolean>(true);
  const stateKey = `${book.id}:${chapterIndex}:${ai.targetLanguage}`;
  const [syncedKey, setSyncedKey] = useState<string>(stateKey);

  const translationsRef = useRef<Record<number, string>>({});
  const streamingRef = useRef<Record<number, string>>({});
  const loadingRef = useRef<Record<number, boolean>>({});
  const errorsRef = useRef<Record<number, string>>({});

  const epochRef = useRef(0);
  const singleControllersRef = useRef<Map<number, AbortController>>(new Map());
  const jobRef = useRef<JobInternal | null>(null);
  const jobSeqRef = useRef(0);

  // 请求令牌：每个请求独占一个 token，旧请求被取消后不会误清 / 误写新请求的状态
  const requestSeqRef = useRef(0);
  const ownersRef = useRef<Map<number, number>>(new Map());

  // 流式文本批量刷新：blockId → { token, text }
  const pendingStreamRef = useRef<Map<number, { token: number; text: string }>>(new Map());
  const streamTimerRef = useRef<number | null>(null);

  const commitTranslations = useCallback((next: Record<number, string>) => {
    translationsRef.current = next;
    setTranslations(next);
  }, []);
  const commitStreaming = useCallback((next: Record<number, string>) => {
    streamingRef.current = next;
    setStreaming(next);
  }, []);
  const commitLoading = useCallback((next: Record<number, boolean>) => {
    loadingRef.current = next;
    setLoading(next);
  }, []);
  const commitErrors = useCallback((next: Record<number, string>) => {
    errorsRef.current = next;
    setErrors(next);
  }, []);

  const ownsBlock = useCallback((blockId: number, token: number) => {
    return ownersRef.current.get(blockId) === token;
  }, []);

  const flushPendingStream = useCallback(() => {
    streamTimerRef.current = null;
    const pending = pendingStreamRef.current;
    if (pending.size === 0) return;
    const next = { ...streamingRef.current };
    let changed = false;
    pending.forEach((entry, id) => {
      // 仅当该段仍由发起流式更新的请求持有时才写入
      if (ownersRef.current.get(id) !== entry.token) return;
      if (entry.text) {
        if (next[id] !== entry.text) {
          next[id] = entry.text;
          changed = true;
        }
      } else if (next[id] !== undefined) {
        delete next[id];
        changed = true;
      }
    });
    pending.clear();
    if (changed) commitStreaming(next);
  }, [commitStreaming]);

  const queueStream = useCallback(
    (blockId: number, full: string, epoch: number, token: number) => {
      if (epochRef.current !== epoch || ownersRef.current.get(blockId) !== token) return;
      pendingStreamRef.current.set(blockId, { token, text: full });
      if (streamTimerRef.current !== null) return;
      streamTimerRef.current = window.setTimeout(flushPendingStream, STREAM_FLUSH_MS);
    },
    [flushPendingStream],
  );

  /** 立即清空流式 / 加载中状态（取消任务、清章、切章时调用） */
  const clearTransient = useCallback(() => {
    pendingStreamRef.current.clear();
    ownersRef.current.clear();
    if (streamTimerRef.current !== null) {
      window.clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    if (Object.keys(streamingRef.current).length > 0) commitStreaming({});
    if (Object.keys(loadingRef.current).length > 0) commitLoading({});
  }, [commitLoading, commitStreaming]);

  /** 结束某段的加载 / 流式状态（只在该段仍属于 token 时生效） */
  const finishBlockTransient = useCallback(
    (blockId: number, epoch: number, token: number) => {
      if (epochRef.current !== epoch) return;
      if (!ownsBlock(blockId, token)) return;
      ownersRef.current.delete(blockId);
      pendingStreamRef.current.delete(blockId);
      if (streamingRef.current[blockId] !== undefined) {
        const next = { ...streamingRef.current };
        delete next[blockId];
        commitStreaming(next);
      }
      if (loadingRef.current[blockId]) {
        const next = { ...loadingRef.current };
        delete next[blockId];
        commitLoading(next);
      }
    },
    [commitLoading, commitStreaming, ownsBlock],
  );

  const setBlockLoading = useCallback(
    (blockId: number, epoch: number, token: number) => {
      if (epochRef.current !== epoch) return;
      ownersRef.current.set(blockId, token);
      if (loadingRef.current[blockId]) return;
      commitLoading({ ...loadingRef.current, [blockId]: true });
    },
    [commitLoading],
  );

  const setBlockError = useCallback(
    (blockId: number, message: string, epoch: number, token: number) => {
      if (epochRef.current !== epoch) return;
      if (!ownsBlock(blockId, token) && ownersRef.current.has(blockId)) return;
      commitErrors({ ...errorsRef.current, [blockId]: message });
    },
    [commitErrors, ownsBlock],
  );

  const clearBlockError = useCallback(
    (blockId: number, epoch: number) => {
      if (epochRef.current !== epoch) return;
      if (errorsRef.current[blockId] === undefined) return;
      const next = { ...errorsRef.current };
      delete next[blockId];
      commitErrors(next);
    },
    [commitErrors],
  );

  /**
   * 中止全部进行中的请求（不重置 jobRef；由调用方决定是否保留 job 以触发「已停止」收尾）。
   * silent=true 时被中止的任务不会 toast「已停止翻译」。
   */
  const abortInFlight = useCallback((silent: boolean) => {
    for (const controller of singleControllersRef.current.values()) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }
    singleControllersRef.current.clear();
    const job = jobRef.current;
    if (job) {
      job.cancelled = true;
      job.silent = silent;
      for (const controller of job.controllers) {
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }
      job.controllers.clear();
    }
  }, []);

  // -------------------------------------------------------------------------
  // 单段翻译执行（单段与整章任务共用）
  // -------------------------------------------------------------------------

  const executeTranslation = useCallback(
    async (
      block: Block,
      controller: AbortController,
      ctx: TranslationContext,
    ): Promise<{ ok: boolean; aborted?: boolean; error?: string }> => {
      const blockId = block.id;
      const { ai: aiCfg, epoch } = ctx;
      if (epochRef.current !== epoch) return { ok: false, aborted: true };

      const token = ++requestSeqRef.current;
      setBlockLoading(blockId, epoch, token);
      clearBlockError(blockId, epoch);

      const index = ctx.chapterBlocks.findIndex((b) => b.id === blockId);
      const beforeBlock = index > 0 ? ctx.chapterBlocks[index - 1] : undefined;
      const afterBlock =
        index >= 0 && index < ctx.chapterBlocks.length - 1 ? ctx.chapterBlocks[index + 1] : undefined;

      let accumulated = '';
      try {
        const result = await translateText(aiCfg, block.text, {
          bookTitle: ctx.bookTitle,
          chapterTitle: ctx.chapterTitle,
          targetLanguage: aiCfg.targetLanguage,
          customPrompt: aiCfg.customPrompt,
          contextBefore: beforeBlock?.text ? beforeBlock.text.slice(0, 300) : undefined,
          contextAfter: afterBlock?.text ? afterBlock.text.slice(0, 300) : undefined,
          signal: controller.signal,
          onDelta: (full: string) => {
            accumulated = full;
            if (controller.signal.aborted || epochRef.current !== epoch) return;
            queueStream(blockId, full, epoch, token);
          },
        });

        if (controller.signal.aborted || epochRef.current !== epoch) {
          finishBlockTransient(blockId, epoch, token);
          return { ok: false, aborted: true };
        }

        const text = (result || accumulated || '').trim();
        if (!text) throw new Error('AI 返回了空译文，请重试或更换模型。');

        let persisted = true;
        try {
          await ioRef.current.saveChapterTranslation({
            key: translationKey(ctx.bookId, ctx.chapterIndex, aiCfg.targetLanguage, blockId),
            bookId: ctx.bookId,
            chapterIndex: ctx.chapterIndex,
            targetLanguage: aiCfg.targetLanguage,
            blockId,
            text,
            model: aiCfg.model,
            createdAt: Date.now(),
          });
        } catch (err) {
          persisted = false;
          console.warn('[readest] 保存译文缓存失败', err);
        }

        // 先写入译文（此时仍持有该段 token），再清理 loading / streaming；
        // 已写入缓存的译文即使在保存完成瞬间被「停止」/ 取消，也同步到内存，保证刷新前后一致。
        if (epochRef.current === epoch) {
          const owner = ownersRef.current.get(blockId);
          if (owner === undefined || owner === token) {
            commitTranslations({ ...translationsRef.current, [blockId]: text });
          }
        }
        finishBlockTransient(blockId, epoch, token);
        if (controller.signal.aborted) {
          return { ok: false, aborted: true };
        }
        if (!persisted) {
          ioRef.current.toast.error('译文已生成，但写入本地缓存失败');
        }
        return { ok: true };
      } catch (err) {
        finishBlockTransient(blockId, epoch, token);
        if (controller.signal.aborted || isAbortError(err)) {
          return { ok: false, aborted: true };
        }
        const message = err instanceof Error && err.message ? err.message : '翻译失败，请稍后重试。';
        setBlockError(blockId, message, epoch, token);
        return { ok: false, error: message };
      }
    },
    [
      clearBlockError,
      commitTranslations,
      finishBlockTransient,
      queueStream,
      setBlockError,
      setBlockLoading,
    ],
  );

  // -------------------------------------------------------------------------
  // 单段翻译
  // -------------------------------------------------------------------------

  const translateBlock = useCallback(
    async (blockId: number, opts?: { force?: boolean; aiOverride?: AIConfig }): Promise<boolean> => {
      const bk = bookRef.current;
      const ch = chapterIndexRef.current;
      const chapter = bk.chapters[ch];
      if (!chapter) return false;
      const block = chapter.blocks.find((b) => b.id === blockId);
      if (!block || !isTranslatableBlock(block)) return false;

      const aiCfg = opts?.aiOverride ?? aiRef.current;
      if (!isAIConfigured(aiCfg)) return false;

      // 同段进行中忽略重复点击
      if (loadingRef.current[blockId]) return false;
      const hasTranslation = !!translationsRef.current[blockId];
      const hasError = !!errorsRef.current[blockId];
      if (!opts?.force && hasTranslation && !hasError) return false;

      const epoch = epochRef.current;
      const controller = new AbortController();
      singleControllersRef.current.set(blockId, controller);
      try {
        const res = await executeTranslation(block, controller, {
          ai: aiCfg,
          epoch,
          chapterBlocks: chapter.blocks,
          bookId: bk.id,
          chapterIndex: ch,
          chapterTitle: chapter.title,
          bookTitle: bk.title,
        });
        return res.ok;
      } finally {
        if (singleControllersRef.current.get(blockId) === controller) {
          singleControllersRef.current.delete(blockId);
        }
      }
    },
    [executeTranslation],
  );

  // -------------------------------------------------------------------------
  // 整章 / 可见段落任务（并发 2）
  // -------------------------------------------------------------------------

  const startBlocksJob = useCallback(
    async (
      blockIds: number[] | null,
      scope: 'chapter' | 'visible' = 'chapter',
      opts?: { force?: boolean; aiOverride?: AIConfig },
    ): Promise<void> => {
      const bk = bookRef.current;
      const ch = chapterIndexRef.current;
      const chapter = bk.chapters[ch];
      if (!chapter) return;
      const toast = ioRef.current.toast;
      const aiCfg = opts?.aiOverride ?? aiRef.current;
      if (!isAIConfigured(aiCfg)) {
        toast.info('请先完成 AI 翻译配置');
        return;
      }
      const force = !!opts?.force;

      const requestedBlocks =
        blockIds === null
          ? chapter.blocks
          : blockIds
              .map((id) => chapter.blocks.find((b) => b.id === id))
              .filter((b): b is Block => !!b);
      const translatable = requestedBlocks.filter((b) => isTranslatableBlock(b));
      const candidates = translatable.filter((b) => force || !translationsRef.current[b.id]);

      if (candidates.length === 0) {
        if (translatable.length === 0) {
          toast.info(scope === 'chapter' ? '本章没有可翻译的段落' : '当前可见区域没有可翻译的段落');
        } else {
          toast.info(scope === 'chapter' ? '本章所有段落都已有译文，无需重复翻译' : '当前可见段落都已有译文');
        }
        return;
      }

      // 中止旧任务与旧单段请求（保留已完成缓存），再开启新任务
      abortInFlight(true);
      clearTransient();

      const epoch = epochRef.current;
      const job: JobInternal = {
        id: ++jobSeqRef.current,
        cancelled: false,
        silent: false,
        controllers: new Set<AbortController>(),
      };
      jobRef.current = job;

      const stats = { done: 0, succeeded: 0, failed: 0 };
      const total = candidates.length;
      const publishJob = (active: boolean) => {
        if (epochRef.current !== epoch || jobRef.current !== job) return;
        setChapterJob({
          active,
          done: stats.done,
          total,
          succeeded: stats.succeeded,
          failed: stats.failed,
          cancelled: false,
          scope,
        });
      };
      publishJob(true);

      const ctxBase: TranslationContext = {
        ai: aiCfg,
        epoch,
        chapterBlocks: chapter.blocks,
        bookId: bk.id,
        chapterIndex: ch,
        chapterTitle: chapter.title,
        bookTitle: bk.title,
      };

      let cursor = 0;
      const worker = async (): Promise<void> => {
        while (true) {
          if (job.cancelled || epochRef.current !== epoch) return;
          const index = cursor;
          cursor += 1;
          if (index >= candidates.length) return;
          const block = candidates[index];

          if (!force && translationsRef.current[block.id]) {
            stats.done += 1;
            stats.succeeded += 1;
            publishJob(true);
            continue;
          }
          // 该段正被单段请求翻译时稍候，避免重复请求
          while (loadingRef.current[block.id] && !job.cancelled && epochRef.current === epoch) {
            await delay(120);
          }
          if (job.cancelled || epochRef.current !== epoch) return;
          if (!force && translationsRef.current[block.id]) {
            stats.done += 1;
            stats.succeeded += 1;
            publishJob(true);
            continue;
          }

          const controller = new AbortController();
          job.controllers.add(controller);
          const res = await executeTranslation(block, controller, ctxBase);
          job.controllers.delete(controller);
          if (job.cancelled || epochRef.current !== epoch) return;
          stats.done += 1;
          if (res.ok) stats.succeeded += 1;
          else if (!res.aborted) stats.failed += 1;
          publishJob(true);
        }
      };

      await Promise.all([worker(), worker()]);

      const stillOwned = jobRef.current === job;
      if (stillOwned) jobRef.current = null;
      if (epochRef.current !== epoch || !stillOwned) return;

      if (job.cancelled) {
        setChapterJob({
          active: false,
          done: stats.done,
          total,
          succeeded: stats.succeeded,
          failed: stats.failed,
          cancelled: true,
          scope,
        });
        if (!job.silent) toast.info(`已停止翻译，已完成 ${stats.succeeded} 段`);
        return;
      }

      setChapterJob({
        active: false,
        done: stats.done,
        total,
        succeeded: stats.succeeded,
        failed: stats.failed,
        cancelled: false,
        scope,
      });
      if (stats.failed > 0) {
        toast.showToast(`完成 ${stats.succeeded} 段，${stats.failed} 段失败，可点击重试`, { type: 'warning' });
      } else if (scope === 'chapter') {
        toast.success(`整章翻译完成，共 ${stats.succeeded} 段`);
      } else {
        toast.success(`已完成 ${stats.succeeded} 段可见段落翻译`);
      }
    },
    [abortInFlight, clearTransient, executeTranslation],
  );

  const startChapterJob = useCallback(
    (opts?: { force?: boolean; aiOverride?: AIConfig }) => startBlocksJob(null, 'chapter', opts),
    [startBlocksJob],
  );

  // -------------------------------------------------------------------------
  // 停止 / 清除
  // -------------------------------------------------------------------------

  const stopAll = useCallback(() => {
    const hadJob = jobRef.current !== null;
    // 中止单段请求 + 任务（保留 jobRef，让任务的收尾逻辑更新状态并 toast「已停止翻译」）
    abortInFlight(false);
    clearTransient();
    if (!hadJob) {
      setChapterJob((prev) => (prev.active ? { ...prev, active: false, cancelled: true } : prev));
    }
  }, [abortInFlight, clearTransient]);

  const clearChapter = useCallback(async () => {
    const bk = bookRef.current;
    const ch = chapterIndexRef.current;
    const lang = aiRef.current.targetLanguage;
    const toast = ioRef.current.toast;
    const count = Object.keys(translationsRef.current).length;
    const wasActive = !!jobRef.current || Object.keys(loadingRef.current).length > 0;

    // 使进行中的请求失效并中止
    epochRef.current += 1;
    abortInFlight(true);
    jobRef.current = null;
    clearTransient();
    commitTranslations({});
    commitErrors({});
    setChapterJob(IDLE_CHAPTER_JOB);
    setCacheLoading(false);

    if (count === 0 && !wasActive) {
      toast.info('本章没有译文缓存');
      return;
    }
    try {
      await ioRef.current.clearChapterTranslations(bk.id, ch, lang);
      toast.success(`已清除本章 ${count} 段译文缓存`);
    } catch (err) {
      console.warn('[readest] 清除本章译文失败', err);
      toast.error('清除本章译文失败，请稍后重试');
    }
  }, [abortInFlight, clearTransient, commitErrors, commitTranslations]);

  const dismissJobSummary = useCallback(() => {
    setChapterJob((prev) => (prev.active ? prev : IDLE_CHAPTER_JOB));
  }, []);

  const injectTranslations = useCallback(
    (targetChapter: number, targetLanguage: string, map: Record<number, string>) => {
      if (chapterIndexRef.current !== targetChapter) return;
      if (aiRef.current.targetLanguage !== targetLanguage) return;
      const next = { ...translationsRef.current };
      let changed = false;
      for (const [key, value] of Object.entries(map)) {
        const id = Number(key);
        if (!Number.isFinite(id) || typeof value !== 'string' || !value.trim()) continue;
        if (loadingRef.current[id]) continue;
        if (next[id] !== value) {
          next[id] = value;
          changed = true;
        }
      }
      if (changed) commitTranslations(next);
      const errorKeys = Object.keys(errorsRef.current).filter((key) => {
        const id = Number(key);
        return Number.isFinite(id) && map[id] !== undefined;
      });
      if (errorKeys.length > 0) {
        const nextErrors = { ...errorsRef.current };
        for (const key of errorKeys) delete nextErrors[Number(key)];
        commitErrors(nextErrors);
      }
    },
    [commitErrors, commitTranslations],
  );

  // -------------------------------------------------------------------------
  // 切章 / 切换目标语言 / 卸载：中止旧请求并加载对应语言缓存
  // -------------------------------------------------------------------------

  useEffect(() => {
    const epoch = ++epochRef.current;
    abortInFlight(true);
    jobRef.current = null;
    clearTransient();
    commitTranslations({});
    commitErrors({});
    setChapterJob(IDLE_CHAPTER_JOB);
    setCacheLoading(true);

    const bookId = book.id;
    const chapterIdx = chapterIndex;
    const lang = ai.targetLanguage;
    setSyncedKey(`${bookId}:${chapterIdx}:${lang}`);

    ioRef.current
      .loadChapterTranslations(bookId, chapterIdx, lang)
      .then((cache) => {
        if (epochRef.current !== epoch) return;
        const merged: Record<number, string> = {};
        const raw = cache || {};
        for (const key of Object.keys(raw)) {
          const id = Number(key);
          const value = raw[Number(key)];
          if (Number.isFinite(id) && typeof value === 'string' && value.trim()) merged[id] = value;
        }
        // 保留缓存读取期间已完成的单段译文
        for (const key of Object.keys(translationsRef.current)) {
          const id = Number(key);
          if (Number.isFinite(id)) merged[id] = translationsRef.current[id];
        }
        commitTranslations(merged);
        setCacheLoading(false);
      })
      .catch((err) => {
        if (epochRef.current !== epoch) return;
        console.warn('[readest] 加载本章译文缓存失败', err);
        setCacheLoading(false);
        ioRef.current.toast.error('加载本章译文缓存失败，请稍后重试');
      });

    return () => {
      if (epochRef.current === epoch) epochRef.current += 1;
      abortInFlight(true);
      jobRef.current = null;
      if (streamTimerRef.current !== null) {
        window.clearTimeout(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      pendingStreamRef.current.clear();
      ownersRef.current.clear();
    };
    // 只在书 / 章 / 目标语言变化时重置；IO 函数通过 refs 读取最新值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, chapterIndex, ai.targetLanguage]);

  const loadingCount = Object.keys(loading).length;

  return {
    translations,
    streaming,
    loading,
    errors,
    chapterJob,
    cacheLoading,
    syncedKey,
    loadingCount,
    translateBlock,
    startChapterJob,
    startBlocksJob,
    stopAll,
    clearChapter,
    dismissJobSummary,
    injectTranslations,
  };
}
