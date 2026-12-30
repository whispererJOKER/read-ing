import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { AlertTriangle, BookOpen, Loader2, Search, Send, Settings2, Square, Sparkles } from 'lucide-react';
import type { AIConfig, Book } from '../../types';
import {
  BOOK_CHAT_MAX_QUESTION_CHARS,
  askBookQuestion,
  parseBookChatAnswer,
  retrieveBookExcerpts,
  splitBookChatAnswer,
  type BookChatCitation,
  type BookChatExcerpt,
  type BookChatScope,
} from '../../lib/bookChat';
import { isAbortError, AI_PROVIDERS } from '../../lib/ai';
import { errorMessage } from '../ui-utils';

export interface BookChatPanelProps {
  book: Book;
  chapterIndex: number;
  ai: AIConfig;
  configured: boolean;
  onOpenSettings: () => void;
  onJumpToCitation: (chapterIndex: number, blockId: number) => void;
}

interface PreparedQuestion {
  question: string;
  scope: BookChatScope;
  excerpts: BookChatExcerpt[];
}

interface ChatTurn {
  id: string;
  question: string;
  answer: string;
  citations: BookChatCitation[];
}

interface ChatFeedback {
  kind: 'error' | 'cancelled' | 'invalid';
  message: string;
}

function newTurnId(): string {
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * AI 问书（书内局部 RAG）：
 * 1) 纯本地检索当前章（默认）或全书，最多 6 段 / 4000 字符；
 * 2) 无命中直接提示「书中未找到依据」，不调用 AI；
 * 3) 只有勾选费用确认并点击「发送给 AI」才发 1 次请求；关闭/换书/换范围/改配置即取消；
 * 4) 回答必须含有效 [S#] 引用，可点击跳转到对应章节/段落；失败可手动重试，不自动重试。
 */
export default function BookChatPanel({
  book,
  chapterIndex,
  ai,
  configured,
  onOpenSettings,
  onJumpToCitation,
}: BookChatPanelProps) {
  const [scope, setScope] = useState<BookChatScope>('chapter');
  const [question, setQuestion] = useState('');
  const [prepared, setPrepared] = useState<PreparedQuestion | null>(null);
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ChatFeedback | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const configuredRef = useRef(configured);
  configuredRef.current = configured;

  const providerName = AI_PROVIDERS.find((p) => p.id === ai.provider)?.name ?? ai.provider;

  const abortInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      abortInFlight();
    };
  }, [abortInFlight]);

  // 换书：清空内存对话与待发送摘录，并取消请求
  useEffect(() => {
    abortInFlight();
    setPrepared(null);
    setNotice('');
    setConfirmed(false);
    setBusy(false);
    setFeedback(null);
    setTurns([]);
    setQuestion('');
    setScope('chapter');
  }, [book.id, abortInFlight]);

  // 换范围：取消进行中的请求并清除待发送摘录
  const changeScope = useCallback(
    (next: BookChatScope) => {
      if (next === scope) return;
      abortInFlight();
      setScope(next);
      setPrepared(null);
      setNotice('');
      setConfirmed(false);
      setBusy(false);
      setFeedback(null);
    },
    [abortInFlight, scope],
  );

  // 改配置：取消进行中的请求并清除待发送摘录（不打印密钥）
  useEffect(() => {
    abortInFlight();
    setPrepared(null);
    setNotice('');
    setConfirmed(false);
    setBusy(false);
    setFeedback(null);
  }, [ai.provider, ai.baseUrl, ai.model, ai.apiKey, ai.enabled, abortInFlight]);

  const preparedChars = useMemo(
    () => (prepared ? prepared.excerpts.reduce((n, e) => n + e.text.length, 0) : 0),
    [prepared],
  );

  const prepareQuestion = useCallback(() => {
    const q = question.replace(/\s+/g, ' ').trim().slice(0, BOOK_CHAT_MAX_QUESTION_CHARS);
    if (!q) {
      setPrepared(null);
      setNotice('请先输入问题。');
      setFeedback(null);
      return;
    }
    const excerpts = retrieveBookExcerpts(book, q, scope, chapterIndex);
    setFeedback(null);
    setConfirmed(false);
    if (excerpts.length === 0) {
      setPrepared(null);
      setNotice('书中未找到依据：当前范围没有与问题匹配的摘录，未调用 AI。');
      return;
    }
    setNotice('');
    setPrepared({ question: q, scope, excerpts });
  }, [book, chapterIndex, question, scope]);

  const sendPrepared = useCallback(
    async (target: PreparedQuestion) => {
      if (busy) return;
      if (!configuredRef.current) {
        setFeedback({ kind: 'error', message: '尚未配置 AI，请先前往设置连接已有接口。' });
        return;
      }
      if (!target.excerpts.length) return;
      abortInFlight();
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setFeedback(null);
      try {
        const answer = await askBookQuestion(ai, book.title, target.question, target.excerpts, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const parsed = parseBookChatAnswer(answer, target.excerpts);
        if (!parsed.ok) {
          setFeedback({ kind: 'invalid', message: '回答未通过引用校验，请重试。' });
          return;
        }
        setTurns((prev) => [
          ...prev,
          { id: newTurnId(), question: target.question, answer: parsed.answer, citations: parsed.citations },
        ]);
        setPrepared(null);
        setConfirmed(false);
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          if (abortRef.current === controller) setFeedback({ kind: 'cancelled', message: '已取消本次提问。' });
        } else if (abortRef.current === controller) {
          setFeedback({ kind: 'error', message: errorMessage(err) });
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setBusy(false);
        }
      }
    },
    [abortInFlight, ai, book.title, busy],
  );

  const cancelRequest = useCallback(() => {
    abortInFlight();
    setBusy(false);
    setFeedback({ kind: 'cancelled', message: '已取消本次提问。' });
  }, [abortInFlight]);

  const retry = useCallback(() => {
    if (!prepared) return;
    void sendPrepared(prepared);
  }, [prepared, sendPrepared]);

  if (!configured) {
    return (
      <div className="book-chat-panel" data-book-chat-panel>
        <div className="book-chat-callout" data-book-chat-unconfigured>
          <Sparkles size={18} strokeWidth={1.9} aria-hidden="true" />
          <div>
            <strong>先连接你的 AI</strong>
            <p>问书复用现有 AI 设置，仅在点击发送后调用你配置的接口。</p>
          </div>
          <button type="button" className="reader-btn reader-btn--primary" onClick={onOpenSettings} data-testid="book-chat-open-settings">
            <Settings2 size={15} strokeWidth={1.9} aria-hidden="true" />
            前往设置
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="book-chat-panel" data-book-chat-panel>
      <div className="book-chat-scope" role="radiogroup" aria-label="检索范围">
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'chapter'}
          className={clsx('book-chat-scope-btn', scope === 'chapter' && 'is-active')}
          onClick={() => changeScope('chapter')}
          data-testid="book-chat-scope-chapter"
        >
          当前章
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={scope === 'book'}
          className={clsx('book-chat-scope-btn', scope === 'book' && 'is-active')}
          onClick={() => changeScope('book')}
          data-testid="book-chat-scope-book"
        >
          整本书
        </button>
        <span className="book-chat-scope-hint">仅本地检索，最多 6 段 / 4000 字符</span>
      </div>

      <label className="book-chat-question">
        <span>关于这本书，你想问什么？</span>
        <textarea
          className="input book-chat-textarea"
          rows={3}
          maxLength={BOOK_CHAT_MAX_QUESTION_CHARS}
          placeholder="例如：提灯在故事里象征什么？/ Why did Ivo keep the rule?"
          value={question}
          onChange={(event) => {
            const next = event.target.value;
            setQuestion(next);
            if (prepared && next.replace(/\s+/g, ' ').trim() !== prepared.question) {
              setPrepared(null);
              setConfirmed(false);
              setNotice('');
              setFeedback(null);
            }
          }}
          disabled={busy}
          data-testid="book-chat-input"
        />
      </label>

      <div className="book-chat-prepare-row">
        <button
          type="button"
          className="reader-btn book-chat-prepare-btn"
          onClick={prepareQuestion}
          disabled={busy || !question.trim()}
          data-testid="book-chat-retrieve"
        >
          <Search size={15} strokeWidth={1.9} aria-hidden="true" />
          检索书中依据（本地）
        </button>
        <span className="book-chat-hint">检索不联网；确认后才调用 AI</span>
      </div>

      {notice ? (
        <div className="book-chat-notice" role="status" data-testid="book-chat-nohit">
          <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {prepared ? (
        <div className="book-chat-prepared" data-testid="book-chat-prepared">
          <div className="book-chat-prepared-head">
            <strong>找到 {prepared.excerpts.length} 段摘录</strong>
            <span>
              共 {preparedChars} 字符 · 范围：{prepared.scope === 'chapter' ? '当前章' : '整本书'}
            </span>
          </div>
          <ul className="book-chat-excerpts">
            {prepared.excerpts.map((excerpt) => (
              <li key={excerpt.id} data-book-chat-excerpt={excerpt.id}>
                <span className="book-chat-excerpt-id">[{excerpt.id}]</span>
                <div>
                  <p className="book-chat-excerpt-meta">
                    《{book.title}》· 第 {excerpt.chapterIndex + 1} 章 {excerpt.chapterTitle} · 第 {excerpt.blockNumber} 段
                  </p>
                  <p className="book-chat-excerpt-text">{excerpt.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="book-chat-confirm-box" data-testid="book-chat-confirm-box">
            <p className="book-chat-confirm-meta">
              服务商：{providerName} · 模型：{ai.model} · 仅发送你的问题与以上 {prepared.excerpts.length} 段摘录（{preparedChars} 字符）
            </p>
            <label className="book-chat-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                disabled={busy}
                data-testid="book-chat-confirm"
              />
              <span>我了解这会调用我配置的接口，可能产生费用（按服务商计费），且不会自动发送或重试</span>
            </label>
            <div className="book-chat-send-row">
              <button
                type="button"
                className="reader-ai-primary-action book-chat-send-btn"
                onClick={() => void sendPrepared(prepared)}
                disabled={!confirmed || busy}
                data-testid="book-chat-send"
              >
                {busy ? <Loader2 className="spin" size={16} aria-hidden="true" /> : <Send size={15} strokeWidth={1.9} aria-hidden="true" />}
                {busy ? '正在等待回答…' : '发送给 AI（1 次请求）'}
              </button>
              {busy ? (
                <button
                  type="button"
                  className="reader-btn book-chat-cancel-btn"
                  onClick={cancelRequest}
                  data-testid="book-chat-cancel"
                >
                  <Square size={13} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                  取消请求
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {feedback ? (
        <div className={`book-chat-feedback is-${feedback.kind}`} role="alert" data-testid="book-chat-feedback" data-kind={feedback.kind}>
          <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>{feedback.message}</span>
          {prepared && !busy ? (
            <button type="button" className="reader-btn book-chat-retry-btn" onClick={retry} data-testid="book-chat-retry">
              重试
            </button>
          ) : null}
        </div>
      ) : null}

      {turns.length > 0 ? (
        <div className="book-chat-thread" data-testid="book-chat-thread">
          {turns.map((turn) => {
            const segments = splitBookChatAnswer(turn.answer, turn.citations);
            return (
              <article key={turn.id} className="book-chat-turn" data-testid="book-chat-turn">
                <p className="book-chat-turn-q">
                  <BookOpen size={14} strokeWidth={1.9} aria-hidden="true" />
                  {turn.question}
                </p>
                <div className="book-chat-turn-a" data-testid="book-chat-answer">
                  {segments.map((segment, index) =>
                    segment.type === 'citation' && segment.citation ? (
                      <button
                        key={`${turn.id}-${index}`}
                        type="button"
                        className="book-chat-cite"
                        onClick={() => onJumpToCitation(segment.citation!.chapterIndex, segment.citation!.blockId)}
                        data-citation={segment.citation.id}
                        title={`跳转到 ${segment.citation.label}`}
                      >
                        {segment.text}
                      </button>
                    ) : (
                      <span key={`${turn.id}-${index}`}>{segment.text}</span>
                    ),
                  )}
                </div>
                <div className="book-chat-citations" data-testid="book-chat-citations">
                  {turn.citations.map((citation) => (
                    <button
                      key={`${turn.id}-${citation.id}`}
                      type="button"
                      className="book-chat-citation-chip"
                      onClick={() => onJumpToCitation(citation.chapterIndex, citation.blockId)}
                      data-citation-chip={citation.id}
                    >
                      <span>[{citation.id}] 《{book.title}》· 第 {citation.chapterIndex + 1} 章 · 第 {citation.blockNumber} 段</span>
                      <em>跳转</em>
                    </button>
                  ))}
                </div>
                <p className="book-chat-disclaimer">AI 生成，可能出错 · 引用来自本地检索摘录</p>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
