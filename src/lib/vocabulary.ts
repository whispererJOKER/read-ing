import type { VocabularyEntry, VocabularyStatus } from '../types';
import { LEXICON_LANGUAGE_LABELS, normalizeLexiconToken } from './lexicon';

export const VOCABULARY_STATUS_OPTIONS: Array<{ id: VocabularyStatus; label: string }> = [
  { id: 'new', label: '新学' },
  { id: 'learning', label: '学习中' },
  { id: 'mastered', label: '已掌握' },
];

export const VOCABULARY_STATUS_LABELS: Record<VocabularyStatus, string> = {
  new: '新学',
  learning: '学习中',
  mastered: '已掌握',
};

export function vocabularyLanguageLabel(language: string): string {
  return LEXICON_LANGUAGE_LABELS[language] ?? language.toUpperCase();
}

export function normalizeVocabularyWord(word: string): string {
  return normalizeLexiconToken(word).slice(0, 120) || String(word ?? '').trim().slice(0, 120);
}

function isStatus(value: unknown): value is VocabularyStatus {
  return value === 'new' || value === 'learning' || value === 'mastered';
}

export function normalizeVocabularyEntry(raw: unknown, now: number = Date.now()): VocabularyEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const id = typeof src.id === 'string' ? src.id.trim() : '';
  const word = typeof src.word === 'string' ? src.word.replace(/\s+/g, ' ').trim() : '';
  if (!id || !word) return null;
  const language = typeof src.language === 'string' && src.language.trim() ? src.language.trim().slice(0, 20) : 'und';
  const source = src.source === 'manual' || src.source === 'import' ? src.source : 'selection';
  const createdAt = typeof src.createdAt === 'number' && Number.isFinite(src.createdAt) ? src.createdAt : now;
  const updatedAt = typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt) ? src.updatedAt : createdAt;
  const entry: VocabularyEntry = {
    id,
    word: word.slice(0, 160),
    normalizedWord:
      typeof src.normalizedWord === 'string' && src.normalizedWord.trim()
        ? src.normalizedWord.trim().slice(0, 120)
        : normalizeVocabularyWord(word),
    language,
    source,
    status: isStatus(src.status) ? src.status : 'new',
    createdAt,
    updatedAt,
  };
  if (typeof src.definition === 'string' && src.definition.trim()) entry.definition = src.definition.trim().slice(0, 4000);
  if (typeof src.aiDefinition === 'string' && src.aiDefinition.trim()) entry.aiDefinition = src.aiDefinition.trim().slice(0, 2000);
  if (typeof src.aiDefinitionModel === 'string' && src.aiDefinitionModel.trim()) entry.aiDefinitionModel = src.aiDefinitionModel.trim().slice(0, 120);
  if (typeof src.aiDefinitionAt === 'number' && Number.isFinite(src.aiDefinitionAt) && src.aiDefinitionAt > 0) {
    entry.aiDefinitionAt = Math.floor(src.aiDefinitionAt);
  }
  if (typeof src.context === 'string' && src.context.trim()) entry.context = src.context.trim().slice(0, 2000);
  if (typeof src.contextBefore === 'string' && src.contextBefore.trim()) entry.contextBefore = src.contextBefore.trim().slice(0, 300);
  if (typeof src.contextAfter === 'string' && src.contextAfter.trim()) entry.contextAfter = src.contextAfter.trim().slice(0, 300);
  if (typeof src.bookId === 'string' && src.bookId) entry.bookId = src.bookId.slice(0, 200);
  if (typeof src.bookTitle === 'string' && src.bookTitle) entry.bookTitle = src.bookTitle.slice(0, 500);
  if (typeof src.chapterTitle === 'string' && src.chapterTitle) entry.chapterTitle = src.chapterTitle.slice(0, 500);
  if (typeof src.chapterIndex === 'number' && Number.isFinite(src.chapterIndex) && src.chapterIndex >= 0) {
    entry.chapterIndex = Math.floor(src.chapterIndex);
  }
  if (typeof src.blockId === 'number' && Number.isFinite(src.blockId) && src.blockId >= 0) {
    entry.blockId = Math.floor(src.blockId);
  }
  return entry;
}

export function isDuplicateVocabulary(
  entries: VocabularyEntry[],
  word: string,
  language: string,
  ignoreId?: string,
): VocabularyEntry | undefined {
  const norm = normalizeVocabularyWord(word);
  return entries.find(
    (entry) => entry.id !== ignoreId && entry.language === language && (entry.normalizedWord || normalizeVocabularyWord(entry.word)) === norm,
  );
}

export interface VocabularyFilterOptions {
  status?: VocabularyStatus | 'all';
  language?: string;
  query?: string;
  sort?: 'recent' | 'created' | 'word';
  /** 仅看无释义词条（definition 为空的条目） */
  missingDefinition?: boolean;
}

export function filterVocabularyEntries(entries: VocabularyEntry[], options: VocabularyFilterOptions = {}): VocabularyEntry[] {
  const { status = 'all', language = '', query = '', sort = 'recent', missingDefinition = false } = options;
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out = entries.filter((entry) => {
    if (status !== 'all' && entry.status !== status) return false;
    if (language && entry.language !== language) return false;
    if (missingDefinition && (entry.definition ?? '').trim() !== '') return false;
    if (tokens.length > 0) {
      const haystack = [entry.word, entry.definition ?? '', entry.context ?? '', entry.contextBefore ?? '', entry.contextAfter ?? '', entry.bookTitle ?? '', entry.chapterTitle ?? '']
        .join('\n')
        .toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
  out.sort((a, b) => {
    if (sort === 'word') return a.word.localeCompare(b.word, 'zh-CN');
    if (sort === 'created') return b.createdAt - a.createdAt || b.id.localeCompare(a.id);
    return b.updatedAt - a.updatedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id);
  });
  return out;
}

export function vocabularyStatusCounts(entries: VocabularyEntry[]): Record<VocabularyStatus | 'all', number> {
  const counts: Record<VocabularyStatus | 'all', number> = { all: entries.length, new: 0, learning: 0, mastered: 0 };
  for (const entry of entries) counts[entry.status] += 1;
  return counts;
}

function escapeCsv(value: string | number): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function vocabularyExportStem(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `read-ing-vocabulary-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function buildVocabularyCsv(entries: VocabularyEntry[]): string {
  const header = ['单词', '语言', '学习状态', '释义', '原句与上下文', '来源', '书籍', '章节', '添加时间', '更新时间', 'ID'];
  const rows = entries.map((entry) => {
    const context = [entry.contextBefore, entry.context, entry.contextAfter].filter(Boolean).join(' ｜ ');
    return [
      entry.word,
      vocabularyLanguageLabel(entry.language),
      VOCABULARY_STATUS_LABELS[entry.status],
      entry.definition ?? '',
      context,
      entry.source === 'selection' ? '选区收藏' : entry.source === 'manual' ? '手动添加' : '备份导入',
      entry.bookTitle ?? '',
      entry.chapterIndex !== undefined ? `${entry.chapterIndex + 1}${entry.chapterTitle ? ` · ${entry.chapterTitle}` : ''}` : '',
      new Date(entry.createdAt).toISOString(),
      new Date(entry.updatedAt).toISOString(),
      entry.id,
    ]
      .map(escapeCsv)
      .join(',');
  });
  return `\uFEFF${[header.map(escapeCsv).join(','), ...rows].join('\r\n')}\r\n`;
}

export function buildVocabularyMarkdown(entries: VocabularyEntry[], now = new Date()): string {
  const lines: string[] = ['# Read I.N.G 生词本', '', `导出时间：${now.toISOString()}`, `条目数：${entries.length}`, ''];
  if (entries.length === 0) {
    lines.push('_生词本为空。_', '');
    return lines.join('\n');
  }
  const sorted = entries.slice().sort((a, b) => a.language.localeCompare(b.language) || a.word.localeCompare(b.word, 'zh-CN'));
  let currentLang = '';
  for (const entry of sorted) {
    if (entry.language !== currentLang) {
      currentLang = entry.language;
      lines.push(`## ${vocabularyLanguageLabel(entry.language)} (${entry.language})`, '');
    }
    lines.push(`### ${entry.word} · ${VOCABULARY_STATUS_LABELS[entry.status]}`, '');
    lines.push(`- **释义：** ${entry.definition || '（暂无释义）'}`);
    if (entry.context) lines.push(`- **原句/上下文：** ${entry.context.replace(/\s+/g, ' ')}`);
    if (entry.contextBefore || entry.contextAfter) {
      lines.push(`- **前后文：** …${entry.contextBefore ?? ''}【${entry.context}】${entry.contextAfter ?? ''}…`);
    }
    if (entry.bookTitle) {
      lines.push(
        `- **来源：** ${entry.source === 'selection' ? '选区收藏' : entry.source === 'manual' ? '手动添加' : '备份导入'} · 《${entry.bookTitle}》${entry.chapterIndex !== undefined ? ` 第 ${entry.chapterIndex + 1} 章` : ''}`,
      );
    }
    lines.push(`- **日期：** ${new Date(entry.createdAt).toISOString().slice(0, 10)}`, '');
  }
  return lines.join('\n');
}
