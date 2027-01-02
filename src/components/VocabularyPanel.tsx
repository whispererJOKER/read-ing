import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import {
  BookOpen,
  Check,
  ChevronDown,
  Download,
  FileText,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { DictionaryPackage, VocabularyEntry, VocabularyStatus } from '../types';
import {
  VOCABULARY_STATUS_LABELS,
  VOCABULARY_STATUS_OPTIONS,
  buildVocabularyCsv,
  buildVocabularyMarkdown,
  filterVocabularyEntries,
  isDuplicateVocabulary,
  normalizeVocabularyWord,
  vocabularyExportStem,
  vocabularyLanguageLabel,
  vocabularyStatusCounts,
} from '../lib/vocabulary';
import {
  LEXICON_LANGUAGE_LABELS,
  definitionFromCandidates,
  detectWordLanguage,
  lookupLexiconCandidates,
  lookupLexiconCandidatesAsync,
  type LexiconCandidate,
} from '../lib/lexicon';
import { hasVocabularyDefinition, fillMissingVocabularyDefinitions } from '../lib/vocabularyFill';
import { BUNDLED_DICTIONARY_INFO } from '../lib/bundledDictionary';
import { isAIConfigured, AI_PROVIDERS } from '../lib/ai';
import { isAbortError } from '../lib/ai';
import { askVocabularyDefinition } from '../lib/vocabAi';
import { DICTIONARY_LIMITS, parseDictionaryPackageText } from '../lib/dictionaryPackages';
import ConfirmDialog from './ConfirmDialog';
import Modal from './Modal';
import { useToast } from './ToastProvider';
import { downloadBlob, errorMessage, formatDateTime, relativeTime } from './ui-utils';
import '../styles/vocabulary.css';

function newVocabId(): string {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `vocab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

const LANGUAGE_OPTIONS = Object.entries(LEXICON_LANGUAGE_LABELS).filter(([id]) => id !== 'und');

export default function VocabularyPanel() {
  const toast = useToast();
  const navigate = useNavigate();
  const {
    vocabulary,
    saveVocabulary,
    removeVocabulary,
    dictionaryPackages,
    saveDictionaryPackage,
    removeDictionaryPackage,
    settings,
  } = useApp();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<VocabularyStatus | 'all'>('all');
  const [language, setLanguage] = useState('');
  const [sort, setSort] = useState<'recent' | 'created' | 'word'>('recent');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [exporting, setExporting] = useState<'md' | 'csv' | null>(null);

  const [editing, setEditing] = useState<VocabularyEntry | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [formWord, setFormWord] = useState('');
  const [formLanguage, setFormLanguage] = useState('en');
  const [formDefinition, setFormDefinition] = useState('');
  const [formContext, setFormContext] = useState('');
  const [formStatus, setFormStatus] = useState<VocabularyStatus>('new');
  const [lookupNote, setLookupNote] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<VocabularyEntry | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // 本地批量补空释义（不覆盖已有释义、不调用 AI）
  const [fillBusy, setFillBusy] = useState(false);
  const [fillNote, setFillNote] = useState('');

  // 词典包管理
  const [dictOpen, setDictOpen] = useState(false);
  const [dictBusy, setDictBusy] = useState(false);
  const [dictError, setDictError] = useState('');
  const dictFileRef = useRef<HTMLInputElement | null>(null);

  // 显式单次逐词 AI 释义
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiConfirmed, setAiConfirmed] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiNotice, setAiNotice] = useState('');
  const [aiResult, setAiResult] = useState<{ text: string; model: string; at: number } | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiConfigured = isAIConfigured(settings.ai);
  const aiProviderName = AI_PROVIDERS.find((p) => p.id === settings.ai.provider)?.name ?? settings.ai.provider;

  const resetAiState = useCallback(() => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setAiBusy(false);
    setAiPanelOpen(false);
    setAiConfirmed(false);
    setAiError('');
    setAiNotice('');
    setAiResult(null);
  }, []);

  useEffect(() => {
    return () => {
      if (aiAbortRef.current) aiAbortRef.current.abort();
    };
  }, []);

  const counts = useMemo(() => vocabularyStatusCounts(vocabulary), [vocabulary]);
  const missingDefinitionCount = useMemo(() => vocabulary.filter((entry) => !hasVocabularyDefinition(entry)).length, [vocabulary]);
  const languageChoices = useMemo(() => {
    const ids = new Set(vocabulary.map((entry) => entry.language));
    return [...ids].sort();
  }, [vocabulary]);
  const filtered = useMemo(
    () => filterVocabularyEntries(vocabulary, { status, language, query, sort, missingDefinition: onlyMissing }),
    [vocabulary, status, language, query, sort, onlyMissing],
  );
  const hasFilter = query.trim() !== '' || status !== 'all' || language !== '' || sort !== 'recent' || onlyMissing;

  const clearFilters = useCallback(() => {
    setQuery('');
    setStatus('all');
    setLanguage('');
    setSort('recent');
    setOnlyMissing(false);
  }, []);

  const updateStatus = useCallback(
    async (entry: VocabularyEntry, next: VocabularyStatus) => {
      if (entry.status === next) return;
      try {
        await saveVocabulary({ ...entry, status: next, updatedAt: Date.now() });
        toast.success(`「${entry.word}」已标记为${VOCABULARY_STATUS_LABELS[next]}`);
      } catch (err) {
        toast.error(errorMessage(err), { title: '更新学习状态失败' });
      }
    },
    [saveVocabulary, toast],
  );

  const openNew = useCallback(() => {
    resetAiState();
    setIsNew(true);
    setEditing(null);
    setFormWord('');
    setFormLanguage('en');
    setFormDefinition('');
    setFormContext('');
    setFormStatus('new');
    setLookupNote('');
  }, [resetAiState]);

  const openEdit = useCallback(
    (entry: VocabularyEntry) => {
      resetAiState();
      setIsNew(false);
      setEditing(entry);
      setFormWord(entry.word);
      setFormLanguage(entry.language);
      setFormDefinition(entry.definition ?? '');
      setFormContext(entry.context ?? [entry.contextBefore, entry.contextAfter].filter(Boolean).join(' … '));
      setFormStatus(entry.status);
      setLookupNote('');
    },
    [resetAiState],
  );

  const closeEditor = useCallback(() => {
    if (saving) return;
    resetAiState();
    setEditing(null);
    setIsNew(false);
  }, [resetAiState, saving]);

  const applyOfflineCandidates = useCallback(
    (candidates: LexiconCandidate[], detected: string): boolean => {
      if (candidates.length === 0) return false;
      const chosen = candidates.find((c) => c.language === formLanguage) ?? candidates.find((c) => c.language === detected) ?? candidates[0];
      const definition = definitionFromCandidates([chosen]);
      if (!definition) {
        setLookupNote('暂无离线释义，可直接保存，稍后补充。');
        return false;
      }
      setFormDefinition(definition);
      setFormLanguage(chosen.language);
      const sources = [
        ...new Set(
          chosen.definitions
            .filter((d) => d.text && d.text !== '（生词本已收藏，暂无释义）')
            .map((d) => d.source),
        ),
      ].join('、');
      const cefr = chosen.cefr ? ` · CEFR ${chosen.cefr}` : '';
      setLookupNote(`来源：${sources}${cefr}（离线）`);
      return true;
    },
    [formLanguage],
  );

  const runOfflineLookup = useCallback(async () => {
    if (lookupBusy) return;
    const word = formWord.trim();
    if (!word) {
      toast.info('请先输入单词或短语。');
      return;
    }
    const detected = detectWordLanguage(word, formLanguage);
    const options = {
      saved: vocabulary,
      fallbackLanguage: formLanguage || detected,
      packages: dictionaryPackages,
    };
    // 1) 同步基础层（生词本 / CEFR / 原创基础词表 / 用户词典包）立即出结果，不等待分片加载。
    const baseCandidates = lookupLexiconCandidates(word, options);
    const baseApplied = baseCandidates.length > 0 && applyOfflineCandidates(baseCandidates, detected);
    // 2) 内置 FreeDict 英汉词典分片按需加载后再合并；失败时保留基础结果。
    setLookupBusy(true);
    try {
      const candidates = await lookupLexiconCandidatesAsync(word, options);
      if (candidates.length === 0) {
        setLookupNote('暂无离线释义，可直接保存，稍后补充。');
        if (!baseApplied) toast.info('暂无离线释义，仍可保存。');
        return;
      }
      const applied = applyOfflineCandidates(candidates, detected);
      if (!applied) {
        setLookupNote('暂无离线释义，可直接保存，稍后补充。');
        if (!baseApplied) toast.info('暂无离线释义，仍可保存。');
      }
    } finally {
      setLookupBusy(false);
    }
  }, [applyOfflineCandidates, dictionaryPackages, formLanguage, formWord, lookupBusy, toast, vocabulary]);


  const importDictionaryFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file || dictBusy) return;
      setDictError('');
      if (file.size > DICTIONARY_LIMITS.maxBytes) {
        const message = '词典包文件超过 2 MiB 上限。';
        setDictError(message);
        toast.error(message, { title: '词典包未导入' });
        return;
      }
      setDictBusy(true);
      try {
        const text = await file.text();
        const pkg: DictionaryPackage = parseDictionaryPackageText(text);
        if (dictionaryPackages.length >= DICTIONARY_LIMITS.maxPackages && !dictionaryPackages.some((item) => item.id === pkg.id)) {
          throw new Error('本地词典包数量已达上限（50 个）。');
        }
        await saveDictionaryPackage(pkg);
        toast.success(`已导入词典包「${pkg.name}」（${pkg.entries.length} 词，许可：${pkg.license}）`, { title: '词典包已导入' });
      } catch (err) {
        const message = errorMessage(err);
        setDictError(message);
        toast.error(message, { title: '词典包未导入' });
      } finally {
        setDictBusy(false);
        if (dictFileRef.current) dictFileRef.current.value = '';
      }
    },
    [dictBusy, dictionaryPackages, saveDictionaryPackage, toast],
  );

  const removeDictionary = useCallback(
    async (pkg: DictionaryPackage) => {
      try {
        await removeDictionaryPackage(pkg.id);
        toast.info(`已移除词典包「${pkg.name}」`);
      } catch (err) {
        toast.error(errorMessage(err), { title: '移除词典包失败' });
      }
    },
    [removeDictionaryPackage, toast],
  );

  const fillMissingDefinitions = useCallback(async () => {
    if (fillBusy) return;
    const missing = vocabulary.filter((entry) => !hasVocabularyDefinition(entry));
    if (missing.length === 0) {
      setFillNote('所有生词都已有释义，无需补全。');
      toast.info('所有生词都已有释义。');
      return;
    }
    setFillBusy(true);
    setFillNote('');
    try {
      // 仅本地：内置词表/内置 FreeDict 分片/已导入词典包；不调用 AI、不联网、不覆盖已有释义。
      const result = await fillMissingVocabularyDefinitions(vocabulary, { packages: dictionaryPackages });
      let saved = 0;
      let failed = 0;
      for (const entry of result.updated) {
        try {
          await saveVocabulary(entry);
          saved += 1;
        } catch {
          failed += 1;
        }
      }
      const notFound = result.notFound.length + failed;
      const note = `已补全 ${saved} 条，未找到 ${notFound} 条，保留已有释义 ${result.keptExisting.length} 条（仅本地词表/词典包，未调用 AI）`;
      setFillNote(note);
      if (saved > 0) toast.success(note, { title: '本地批量补释义完成' });
      else toast.info(note, { title: '本地批量补释义完成' });
    } catch (err) {
      toast.error(errorMessage(err), { title: '批量补释义失败' });
    } finally {
      setFillBusy(false);
    }
  }, [dictionaryPackages, fillBusy, saveVocabulary, toast, vocabulary]);

  const runAiDefinition = useCallback(async () => {
    if (aiBusy) return;
    const word = formWord.replace(/\s+/g, ' ').trim();
    if (!word) {
      toast.info('请先输入单词或短语。');
      return;
    }
    if (!isAIConfigured(settings.ai)) {
      setAiError('尚未配置 AI，请前往设置填写 Base URL、模型与密钥。');
      return;
    }
    if (aiAbortRef.current) aiAbortRef.current.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiBusy(true);
    setAiError('');
    setAiNotice('');
    setAiResult(null);
    try {
      const text = await askVocabularyDefinition(
        settings.ai,
        { word, language: formLanguage, context: formContext },
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setAiResult({ text, model: settings.ai.model, at: Date.now() });
      setAiPanelOpen(false);
      setAiConfirmed(false);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        if (aiAbortRef.current === controller) setAiNotice('已取消本次 AI 释义请求，可手动重试。');
      } else if (aiAbortRef.current === controller) {
        setAiError(errorMessage(err));
      }
    } finally {
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
        setAiBusy(false);
      }
    }
  }, [aiBusy, formContext, formLanguage, formWord, settings.ai, toast]);

  const cancelAiDefinition = useCallback(() => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setAiBusy(false);
    setAiNotice('已取消本次 AI 释义请求，可手动重试。');
  }, []);

  const adoptAiResult = useCallback(() => {
    if (!aiResult) return;
    setFormDefinition(aiResult.text);
    setAiNotice('已将 AI 释义填入上方释义框，可继续手工编辑后保存。');
  }, [aiResult]);

  const discardAiResult = useCallback(() => {
    setAiResult(null);
    setAiPanelOpen(false);
    setAiConfirmed(false);
    setAiError('');
    setAiNotice('');
  }, []);

  const saveEditor = useCallback(async () => {
    if (saving) return;
    const word = formWord.replace(/\s+/g, ' ').trim();
    if (!word) {
      toast.error('请填写单词或短语。');
      return;
    }
    const duplicate = isDuplicateVocabulary(vocabulary, word, formLanguage, editing?.id);
    if (duplicate) {
      toast.error(`生词本中已有「${duplicate.word}」（${vocabularyLanguageLabel(duplicate.language)}）。`, { title: '未保存重复生词' });
      return;
    }
    const now = Date.now();
    const base = editing;
    const entry: VocabularyEntry = {
      id: base?.id ?? newVocabId(),
      word: word.slice(0, 160),
      normalizedWord: normalizeVocabularyWord(word),
      language: formLanguage || 'und',
      source: base?.source ?? 'manual',
      status: formStatus,
      createdAt: base?.createdAt ?? now,
      updatedAt: now,
    };
    // 保留已有释义：编辑其他字段或 AI 候选未采用时不丢失原有 definition
    const definitionText = formDefinition.trim() || base?.definition?.trim() || '';
    if (definitionText) entry.definition = definitionText;
    if (formContext.trim()) entry.context = formContext.trim();
    if (base?.contextBefore) entry.contextBefore = base.contextBefore;
    if (base?.contextAfter) entry.contextAfter = base.contextAfter;
    if (base?.bookId) entry.bookId = base.bookId;
    if (base?.chapterIndex !== undefined) entry.chapterIndex = base.chapterIndex;
    if (base?.blockId !== undefined) entry.blockId = base.blockId;
    if (base?.bookTitle) entry.bookTitle = base.bookTitle;
    if (base?.chapterTitle) entry.chapterTitle = base.chapterTitle;
    if (aiResult) {
      entry.aiDefinition = aiResult.text;
      entry.aiDefinitionModel = aiResult.model;
      entry.aiDefinitionAt = aiResult.at;
    } else if (base?.aiDefinition) {
      entry.aiDefinition = base.aiDefinition;
      if (base.aiDefinitionModel) entry.aiDefinitionModel = base.aiDefinitionModel;
      if (base.aiDefinitionAt !== undefined) entry.aiDefinitionAt = base.aiDefinitionAt;
    }
    setSaving(true);
    try {
      await saveVocabulary(entry);
      toast.success(isNew ? `已添加「${entry.word}」` : `已更新「${entry.word}」`);
      setEditing(null);
      setIsNew(false);
    } catch (err) {
      toast.error(errorMessage(err), { title: '保存生词失败' });
    } finally {
      setSaving(false);
    }
  }, [aiResult, editing, formContext, formDefinition, formLanguage, formStatus, formWord, isNew, saveVocabulary, saving, toast, vocabulary]);

  const confirmDelete = useCallback(async () => {
    if (!deleting || deletingBusy) return;
    setDeletingBusy(true);
    try {
      await removeVocabulary(deleting.id);
      toast.info(`已从生词本删除「${deleting.word}」`);
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err), { title: '删除生词失败' });
    } finally {
      setDeletingBusy(false);
    }
  }, [deleting, deletingBusy, removeVocabulary, toast]);

  const handleExport = useCallback(
    async (format: 'md' | 'csv') => {
      if (exporting) return;
      setExporting(format);
      try {
        const text = format === 'md' ? buildVocabularyMarkdown(filtered) : buildVocabularyCsv(filtered);
        const blob = new Blob([text], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/csv;charset=utf-8' });
        const filename = `${vocabularyExportStem()}.${format}`;
        const result = await downloadBlob(blob, filename);
        if (result === 'cancelled') toast.info(`已取消导出 ${filename}。`, { title: '导出已取消' });
        else toast.success(`已导出 ${filename}（${filtered.length} 条生词）。`, { title: '生词本已导出' });
      } catch (err) {
        toast.error(errorMessage(err), { title: '导出失败' });
      } finally {
        setExporting(null);
      }
    },
    [exporting, filtered, toast],
  );

  return (
    <div data-vocabulary-panel>
      <div className="vocab-toolbar panel">
        <div className="vocab-toolbar-main">
          <label className="notebook-search">
            <Search size={17} strokeWidth={1.9} aria-hidden="true" />
            <input
              type="search"
              className="input"
              placeholder="搜索生词、释义、原句或书名…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-testid="vocab-search"
              aria-label="搜索生词"
            />
            {query ? (
              <button type="button" className="notebook-search-clear" onClick={() => setQuery('')} aria-label="清空搜索">
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </label>
          <div className="select-wrap notebook-select">
            <select
              className="select"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              data-testid="vocab-language-filter"
              aria-label="按语言筛选生词"
            >
              <option value="">全部语言</option>
              {languageChoices.map((id) => (
                <option key={id} value={id}>
                  {vocabularyLanguageLabel(id)}
                </option>
              ))}
            </select>
            <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="select-wrap notebook-select notebook-select--sort">
            <select
              className="select"
              value={sort}
              onChange={(event) => setSort(event.target.value as 'recent' | 'created' | 'word')}
              data-testid="vocab-sort"
              aria-label="生词排序"
            >
              <option value="recent">最近更新</option>
              <option value="created">添加时间</option>
              <option value="word">按字母</option>
            </select>
            <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="vocab-toolbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setDictError('');
                setDictOpen(true);
              }}
              data-testid="vocab-dict-manage"
            >
              <BookOpen size={14} aria-hidden="true" />
              词典包{dictionaryPackages.length > 0 ? ` (${dictionaryPackages.length})` : ''}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={openNew} data-testid="vocab-add">
              <Plus size={14} aria-hidden="true" />
              手动添加
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleExport('md')}
              disabled={exporting !== null}
              data-testid="vocab-export-md"
            >
              {exporting === 'md' ? <Loader2 className="spin" aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}
              Markdown
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleExport('csv')}
              disabled={exporting !== null}
              data-testid="vocab-export-csv"
            >
              {exporting === 'csv' ? <Loader2 className="spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
              CSV
            </button>
          </div>
        </div>
        <div className="notebook-toolbar-sub">
          <div className="notebook-type-tabs" role="tablist" aria-label="按学习状态筛选">
            <button
              type="button"
              role="tab"
              aria-selected={status === 'all'}
              className={clsx('notebook-type-tab', status === 'all' && 'is-active')}
              onClick={() => setStatus('all')}
              data-testid="vocab-status-all"
            >
              全部 <span>{counts.all}</span>
            </button>
            {VOCABULARY_STATUS_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="tab"
                aria-selected={status === option.id}
                className={clsx('notebook-type-tab', status === option.id && 'is-active')}
                onClick={() => setStatus(option.id)}
                data-testid={`vocab-status-${option.id}`}
              >
                {option.label} <span>{counts[option.id]}</span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={onlyMissing}
              className={clsx('notebook-type-tab', onlyMissing && 'is-active')}
              onClick={() => setOnlyMissing((prev) => !prev)}
              data-testid="vocab-only-missing"
              title="仅看还没有释义的词条"
            >
              仅看无释义
            </button>
          </div>
          {hasFilter ? (
            <button type="button" className="btn btn-ghost btn-sm notebook-clear" onClick={clearFilters}>
              <X size={14} aria-hidden="true" />
              清除筛选
            </button>
          ) : null}
        </div>
      </div>

      <div className="notebook-result-bar" aria-live="polite">
        <div className="vocab-result-summary">
          <span>
            显示 <strong>{filtered.length}</strong> / {vocabulary.length} 条生词
          </span>
          {missingDefinitionCount > 0 ? <span className="vocab-missing-hint">{missingDefinitionCount} 条还没有释义</span> : <span className="vocab-complete-hint">释义已补齐</span>}
        </div>
        <div className="vocab-fill-tools">
          {fillNote ? (
            <span className="vocab-fill-note" data-testid="vocab-fill-note">
              {fillNote}
            </span>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void fillMissingDefinitions()}
            disabled={fillBusy}
            title="仅用本机词表、内置离线词典与已导入词典包补全空释义；不覆盖已有释义，不调用 AI，不联网、不收费"
            data-testid="vocab-fill-missing"
          >
            {fillBusy ? <Loader2 className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
            {fillBusy ? '本地补全中…' : `一键补空释义${missingDefinitionCount > 0 ? `（${missingDefinitionCount}）` : ''}`}
          </button>
        </div>
      </div>

      {vocabulary.length === 0 ? (
        <section className="panel notebook-empty" data-vocab-empty>
          <span className="notebook-empty-icon" aria-hidden="true">
            <BookOpen size={28} strokeWidth={1.6} />
          </span>
          <h2>生词本还是空的</h2>
          <p>阅读时选中词语，在选区浮层点「收藏生词」；无释义也可保存。</p>
        </section>
      ) : filtered.length === 0 ? (
        <section className="panel notebook-empty" data-vocab-empty>
          <span className="notebook-empty-icon" aria-hidden="true">
            <Search size={28} strokeWidth={1.6} />
          </span>
          <h2>没有符合条件的生词</h2>
          <p>换一个关键词、语言或学习状态试试。</p>
          <button type="button" className="btn btn-secondary" onClick={clearFilters}>
            清除筛选
          </button>
        </section>
      ) : (
        <section className="vocab-list" aria-label="生词列表">
          {filtered.map((entry) => (
            <article
              key={entry.id}
              className={clsx('vocab-card', `is-${entry.status}`)}
              data-vocab-card
              data-vocab-id={entry.id}
              data-status={entry.status}
              data-language={entry.language}
            >
              <header className="vocab-card-head">
                <div className="vocab-word-wrap">
                  <strong className="vocab-word">{entry.word}</strong>
                  <span className="vocab-lang">{vocabularyLanguageLabel(entry.language)}</span>
                  <span className={clsx('vocab-status-badge', `is-${entry.status}`)}>{VOCABULARY_STATUS_LABELS[entry.status]}</span>
                </div>
                <div className="vocab-card-tools">
                  <div className="select-wrap vocab-status-select">
                    <select
                      className="select"
                      value={entry.status}
                      onChange={(event) => void updateStatus(entry, event.target.value as VocabularyStatus)}
                      aria-label={`调整 ${entry.word} 的学习状态`}
                      data-vocab-status-select
                    >
                      {VOCABULARY_STATUS_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(entry)} data-vocab-edit>
                    编辑
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger-ghost btn-sm"
                    onClick={() => setDeleting(entry)}
                    data-vocab-delete
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    删除
                  </button>
                </div>
              </header>
              <p className={clsx('vocab-definition', !entry.definition && 'is-empty')}>
                {entry.definition || '暂无释义（可稍后编辑补释义）'}
              </p>
              {!entry.definition && entry.aiDefinition ? (
                <p className="vocab-ai-cache" data-vocab-ai-cache>
                  AI 候选（未采用）：{entry.aiDefinition}
                </p>
              ) : null}
              {entry.context ? (
                <p className="vocab-context">
                  <span>原句/上下文</span>
                  …<mark>{entry.context}</mark>…
                </p>
              ) : entry.contextBefore || entry.contextAfter ? (
                <p className="vocab-context">
                  <span>原句/上下文</span>…{entry.contextBefore ?? ''} <mark>{entry.word}</mark> {entry.contextAfter ?? ''}…
                </p>
              ) : null}
              <footer className="vocab-meta">
                <span>
                  {entry.source === 'selection' ? '选区收藏' : entry.source === 'manual' ? '手动添加' : '备份导入'}
                  {entry.bookTitle ? ` · 《${entry.bookTitle}》` : ''}
                  {entry.bookTitle && entry.chapterIndex !== undefined ? ` 第 ${entry.chapterIndex + 1} 章` : ''}
                </span>
                <time title={formatDateTime(entry.updatedAt)}>
                  {formatDateTime(entry.createdAt)} · {relativeTime(entry.updatedAt)}
                </time>
              </footer>
            </article>
          ))}
        </section>
      )}

      <Modal
        open={!!editing || isNew}
        title={isNew ? '手动添加生词' : '编辑生词'}
        description="仅保存在本机。"
        size="md"
        onClose={closeEditor}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeEditor} disabled={saving}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void saveEditor()}
              disabled={saving}
              aria-busy={saving || undefined}
              data-testid="vocab-save"
            >
              {saving ? <Loader2 className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
              {saving ? '保存中…' : '保存生词'}
            </button>
          </>
        }
      >
        <div className="vocab-editor">
          <div className="vocab-editor-row">
            <label className="notebook-editor-field">
              <span className="notebook-editor-label">单词或短语</span>
              <input
                className="input"
                value={formWord}
                onChange={(event) => setFormWord(event.target.value)}
                placeholder="如 serendipity / 読書 / 谢谢"
                maxLength={160}
                data-testid="vocab-word-input"
              />
            </label>
            <label className="notebook-editor-field vocab-editor-lang">
              <span className="notebook-editor-label">语言</span>
              <div className="select-wrap">
                <select
                  className="select"
                  value={formLanguage}
                  onChange={(event) => setFormLanguage(event.target.value)}
                  data-testid="vocab-language-input"
                >
                  {LANGUAGE_OPTIONS.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
              </div>
            </label>
          </div>
          <label className="notebook-editor-field">
            <span className="notebook-editor-label">释义（可留空）</span>
            <textarea
              className="input notebook-textarea"
              rows={3}
              value={formDefinition}
              onChange={(event) => setFormDefinition(event.target.value)}
              placeholder="手动填写，或点击下方离线查词候选填入…"
              data-testid="vocab-definition-input"
            />
          </label>
          <div className="vocab-lookup-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void runOfflineLookup()}
              disabled={lookupBusy}
              data-testid="vocab-lookup-offline"
            >
              {lookupBusy ? <Loader2 className="spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}
              {lookupBusy ? '正在按需加载内置词典…' : '离线查词（内置英汉 + 词表 + 词典包）'}
            </button>
            <span className="vocab-lookup-note" data-testid="vocab-lookup-note">
              {lookupNote || '不联网；含内置 FreeDict 英汉词典（按需加载分片）、CEFR 词表、生词本与已导入词典包'}
            </span>
          </div>
          <div className="vocab-ai-box" data-testid="vocab-ai-box">
            {!aiConfigured ? (
              <div className="vocab-ai-row">
                <span className="vocab-ai-note">尚未配置 AI；可先手工补释义，或前往设置连接已有接口。</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    closeEditor();
                    navigate('/settings');
                  }}
                  data-testid="vocab-ai-go-settings"
                >
                  前往设置
                </button>
              </div>
            ) : (
              <>
                <div className="vocab-ai-row">
                  <span className="vocab-ai-note">
                    AI 释义仅在点击后发送 1 次请求（只含单词、语言与上下文），可能产生费用（按服务商计费）。
                  </span>
                  {!aiPanelOpen && !aiBusy ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAiPanelOpen(true);
                        setAiError('');
                        setAiNotice('');
                        setAiResult(null);
                        setAiConfirmed(false);
                      }}
                      data-testid="vocab-ai-start"
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      AI 补释义（单次）
                    </button>
                  ) : null}
                </div>
                {aiPanelOpen && !aiBusy ? (
                  <div className="vocab-ai-confirm" data-testid="vocab-ai-confirm-panel">
                    <p className="vocab-ai-provider">
                      服务商：{aiProviderName} · 模型：{settings.ai.model || '未填写'} · 本次仅 1 次请求
                    </p>
                    <label className="vocab-ai-check">
                      <input
                        type="checkbox"
                        checked={aiConfirmed}
                        onChange={(event) => setAiConfirmed(event.target.checked)}
                        data-testid="vocab-ai-confirm"
                      />
                      <span>我了解这会调用我配置的接口并可能消耗 API 额度（可能产生费用）</span>
                    </label>
                    <div className="vocab-ai-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void runAiDefinition()}
                        disabled={!aiConfirmed || aiBusy}
                        data-testid="vocab-ai-send"
                      >
                        发送给 AI
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setAiPanelOpen(false);
                          setAiConfirmed(false);
                        }}
                        data-testid="vocab-ai-close-confirm"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : null}
                {aiBusy ? (
                  <div className="vocab-ai-progress" role="status" aria-live="polite" data-testid="vocab-ai-busy">
                    <span>
                      <Loader2 className="spin" size={14} aria-hidden="true" /> 正在请求单次 AI 释义…
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={cancelAiDefinition}
                      data-testid="vocab-ai-cancel"
                    >
                      取消请求
                    </button>
                  </div>
                ) : null}
                {aiError ? (
                  <div className="vocab-ai-error" role="alert" data-testid="vocab-ai-error">
                    <span>{aiError}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAiPanelOpen(true);
                        setAiConfirmed(false);
                        setAiError('');
                      }}
                      data-testid="vocab-ai-retry"
                    >
                      重试
                    </button>
                  </div>
                ) : null}
                {aiNotice ? (
                  <p className="vocab-ai-note" data-testid="vocab-ai-notice">
                    {aiNotice}
                    {(aiNotice.includes('已取消') || aiNotice.includes('失败')) && !aiBusy ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm vocab-ai-inline-btn"
                        onClick={() => {
                          setAiPanelOpen(true);
                          setAiConfirmed(false);
                          setAiNotice('');
                        }}
                        data-testid="vocab-ai-retry"
                      >
                        重试
                      </button>
                    ) : null}
                  </p>
                ) : null}
                {aiResult ? (
                  <div className="vocab-ai-result" data-testid="vocab-ai-result">
                    <div className="vocab-ai-result-head">
                      <strong>AI 候选释义</strong>
                      <span>
                        {aiResult.model} · AI 生成，可能出错 · 未自动覆盖现有释义
                      </span>
                    </div>
                    <p className="vocab-ai-result-text" data-testid="vocab-ai-result-text">
                      {aiResult.text}
                    </p>
                    <div className="vocab-ai-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={adoptAiResult}
                        data-testid="vocab-ai-adopt"
                      >
                        {formDefinition.trim() && formDefinition.trim() !== aiResult.text ? '替换现有释义' : '采用为释义'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={discardAiResult}
                        data-testid="vocab-ai-discard"
                      >
                        放弃候选
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
          <label className="notebook-editor-field">
            <span className="notebook-editor-label">原句 / 上下文（可选）</span>
            <textarea
              className="input notebook-textarea"
              rows={2}
              value={formContext}
              onChange={(event) => setFormContext(event.target.value)}
              placeholder="遇到这个词时的原句或场景…"
              data-testid="vocab-context-input"
            />
          </label>
          <label className="notebook-editor-field">
            <span className="notebook-editor-label">学习状态</span>
            <div className="notebook-color-options" role="radiogroup" aria-label="学习状态">
              {VOCABULARY_STATUS_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={formStatus === option.id}
                  className={clsx('notebook-color-option', formStatus === option.id && 'is-active')}
                  onClick={() => setFormStatus(option.id)}
                  data-vocab-status-option={option.id}
                >
                  {option.label}
                  {formStatus === option.id ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          </label>
        </div>
      </Modal>

      <Modal
        open={dictOpen}
        title="本地词典包"
        description="仅保存在本机；导入前校验许可、来源与字段，不联网、不执行脚本。"
        size="md"
        onClose={() => {
          if (!dictBusy) setDictOpen(false);
        }}
        footer={
          <button type="button" className="btn btn-secondary" onClick={() => setDictOpen(false)} disabled={dictBusy}>
            关闭
          </button>
        }
      >
        <div className="vocab-dict-panel" data-testid="vocab-dict-panel">
          <article className="vocab-dict-card vocab-dict-card--builtin" data-testid="vocab-dict-builtin">
            <header>
              <strong>{BUNDLED_DICTIONARY_INFO.name}（内置）</strong>
              <span className="vocab-lang">English · {BUNDLED_DICTIONARY_INFO.entryCount.toLocaleString('en-US')} 词</span>
            </header>
            <p className="vocab-dict-meta">
              许可：{BUNDLED_DICTIONARY_INFO.license} · 版本：{BUNDLED_DICTIONARY_INFO.sourceVersion} · 按首字母分片按需加载，已预缓存供断网使用
            </p>
            <p className="vocab-dict-meta">
              来源：{BUNDLED_DICTIONARY_INFO.sourceHome} · 数据经裁剪与词形归一化，未机器翻译；许可见 public/dict/freedict-en-zh/NOTICE.md 与 LICENSE-CC-BY-SA-4.0.txt
            </p>
          </article>
          <div className="vocab-dict-import">
            <label className="notebook-editor-field">
              <span className="notebook-editor-label">导入 read-ing-dictionary-v1 JSON 词典包（≤2 MiB）</span>
              <input
                ref={dictFileRef}
                type="file"
                accept=".json,application/json"
                className="input vocab-dict-file"
                disabled={dictBusy}
                onChange={(event) => void importDictionaryFile(event.target.files?.[0])}
                data-testid="vocab-dict-file"
              />
            </label>
            <p className="vocab-ai-note">
              必填字段：schema=read-ing-dictionary-v1、id、name、language、license、sourceUrl、attribution、version、entries（word + definitions）。重复词、占位许可、超限或无效地址会被拒绝。
            </p>
            {dictBusy ? (
              <span className="vocab-ai-note" role="status">
                <Loader2 className="spin" size={14} aria-hidden="true" /> 正在校验并导入…
              </span>
            ) : null}
            {dictError ? (
              <p className="vocab-ai-error" role="alert" data-testid="vocab-dict-error">
                {dictError}
              </p>
            ) : null}
          </div>
          <div className="vocab-dict-list" data-testid="vocab-dict-list">
            {dictionaryPackages.length === 0 ? (
              <p className="vocab-ai-note">还没有导入词典包；离线查词仍可使用内置词表与生词本。</p>
            ) : (
              dictionaryPackages.map((pkg) => (
                <article key={pkg.id} className="vocab-dict-card" data-vocab-dict-card={pkg.id}>
                  <header>
                    <strong>{pkg.name}</strong>
                    <span className="vocab-lang">{vocabularyLanguageLabel(pkg.language)} · v{pkg.version}</span>
                    <button
                      type="button"
                      className="btn btn-danger-ghost btn-sm"
                      onClick={() => void removeDictionary(pkg)}
                      data-testid={`vocab-dict-remove-${pkg.id}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      移除
                    </button>
                  </header>
                  <p className="vocab-dict-meta">
                    {pkg.entries.length} 词 · 许可：{pkg.license} · 归属：{pkg.attribution}
                  </p>
                  <p className="vocab-dict-meta">
                    来源：
                    <a href={pkg.sourceUrl} target="_blank" rel="noopener noreferrer">
                      {pkg.sourceUrl}
                    </a>
                  </p>
                </article>
              ))
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title={deleting ? `删除生词「${deleting.word}」？` : '删除生词？'}
        description="仅删除生词本中的这条记录，不会影响书籍、阅读进度或标注。此操作不可撤销。"
        confirmLabel="确认删除"
        loading={deletingBusy}
        tone="danger"
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deletingBusy) setDeleting(null);
        }}
      />
    </div>
  );
}
