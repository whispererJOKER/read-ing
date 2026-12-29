import { useCallback, useMemo, useState } from 'react';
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
import type { VocabularyEntry, VocabularyStatus } from '../types';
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
} from '../lib/lexicon';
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
  const { vocabulary, saveVocabulary, removeVocabulary } = useApp();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<VocabularyStatus | 'all'>('all');
  const [language, setLanguage] = useState('');
  const [sort, setSort] = useState<'recent' | 'created' | 'word'>('recent');
  const [exporting, setExporting] = useState<'md' | 'csv' | null>(null);

  const [editing, setEditing] = useState<VocabularyEntry | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [formWord, setFormWord] = useState('');
  const [formLanguage, setFormLanguage] = useState('en');
  const [formDefinition, setFormDefinition] = useState('');
  const [formContext, setFormContext] = useState('');
  const [formStatus, setFormStatus] = useState<VocabularyStatus>('new');
  const [lookupNote, setLookupNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<VocabularyEntry | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const counts = useMemo(() => vocabularyStatusCounts(vocabulary), [vocabulary]);
  const languageChoices = useMemo(() => {
    const ids = new Set(vocabulary.map((entry) => entry.language));
    return [...ids].sort();
  }, [vocabulary]);
  const filtered = useMemo(
    () => filterVocabularyEntries(vocabulary, { status, language, query, sort }),
    [vocabulary, status, language, query, sort],
  );
  const hasFilter = query.trim() !== '' || status !== 'all' || language !== '' || sort !== 'recent';

  const clearFilters = useCallback(() => {
    setQuery('');
    setStatus('all');
    setLanguage('');
    setSort('recent');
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
    setIsNew(true);
    setEditing(null);
    setFormWord('');
    setFormLanguage('en');
    setFormDefinition('');
    setFormContext('');
    setFormStatus('new');
    setLookupNote('');
  }, []);

  const openEdit = useCallback((entry: VocabularyEntry) => {
    setIsNew(false);
    setEditing(entry);
    setFormWord(entry.word);
    setFormLanguage(entry.language);
    setFormDefinition(entry.definition ?? '');
    setFormContext(entry.context ?? [entry.contextBefore, entry.contextAfter].filter(Boolean).join(' … '));
    setFormStatus(entry.status);
    setLookupNote('');
  }, []);

  const closeEditor = useCallback(() => {
    if (saving) return;
    setEditing(null);
    setIsNew(false);
  }, [saving]);

  const runOfflineLookup = useCallback(() => {
    const word = formWord.trim();
    if (!word) {
      toast.info('请先输入单词或短语。');
      return;
    }
    const detected = detectWordLanguage(word, formLanguage);
    const candidates = lookupLexiconCandidates(word, { saved: vocabulary, fallbackLanguage: formLanguage || detected });
    if (candidates.length === 0) {
      setLookupNote('离线词表暂无命中：可直接保存为无释义词条，稍后手动补充。');
      toast.info('离线词表暂无命中，可手动填写释义；无释义也可保存。');
      return;
    }
    const chosen = candidates.find((c) => c.language === formLanguage) ?? candidates.find((c) => c.language === detected) ?? candidates[0];
    const definition = definitionFromCandidates([chosen]);
    if (definition) setFormDefinition(definition);
    setFormLanguage(chosen.language);
    const sources = [...new Set(chosen.definitions.map((d) => d.source))].join('、');
    const cefr = chosen.cefr ? ` · CEFR ${chosen.cefr}` : '';
    setLookupNote(`离线候选来源：${sources}${cefr}（未联网；候选不等于完整词典）`);
  }, [formLanguage, formWord, toast, vocabulary]);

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
    if (formDefinition.trim()) entry.definition = formDefinition.trim();
    if (formContext.trim()) entry.context = formContext.trim();
    if (base?.contextBefore) entry.contextBefore = base.contextBefore;
    if (base?.contextAfter) entry.contextAfter = base.contextAfter;
    if (base?.bookId) entry.bookId = base.bookId;
    if (base?.chapterIndex !== undefined) entry.chapterIndex = base.chapterIndex;
    if (base?.blockId !== undefined) entry.blockId = base.blockId;
    if (base?.bookTitle) entry.bookTitle = base.bookTitle;
    if (base?.chapterTitle) entry.chapterTitle = base.chapterTitle;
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
  }, [editing, formContext, formDefinition, formLanguage, formStatus, formWord, isNew, saveVocabulary, saving, toast, vocabulary]);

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
        <span>
          显示 <strong>{filtered.length}</strong> / {vocabulary.length} 条生词 · 离线收藏，不自动联网
        </span>
        <span className="notebook-result-hint">释义仅来自内置可核源词表与本机词条，不声称绝对最全</span>
      </div>

      {vocabulary.length === 0 ? (
        <section className="panel notebook-empty" data-vocab-empty>
          <span className="notebook-empty-icon" aria-hidden="true">
            <BookOpen size={28} strokeWidth={1.6} />
          </span>
          <h2>生词本还是空的</h2>
          <p>阅读时用鼠标拖选或长按选中词语，在选区浮层点「收藏生词」即可离线加入；没有释义也可以先收藏，稍后补充或调整学习状态。</p>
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
                {entry.definition || '暂无释义（无释义也可保存；可离线查词或手动补充）'}
              </p>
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
        description="离线保存到本机 IndexedDB；只有当你点击翻译/离线查词时才读取本地词表，不会自动联网。"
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={runOfflineLookup} data-testid="vocab-lookup-offline">
              <Sparkles size={14} aria-hidden="true" />
              离线查词（聚合词表 + 生词本）
            </button>
            <span className="vocab-lookup-note" data-testid="vocab-lookup-note">
              {lookupNote || '不联网；英语保留 CEFR，其他语言来自项目原创基础词表'}
            </span>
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
