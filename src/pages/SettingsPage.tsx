import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import clsx from 'clsx';
import {
  Archive,
  Check,
  Download,
  FileText,
  Gauge,
  Keyboard,
  Languages,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Timer,
  Upload,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { AppSettings } from '../types';
import { isAIConfigured } from '../lib/ai';
import { READER_LIMITS } from '../lib/defaults';
import { ENGLISH_LEVEL_OPTIONS, getEnglishLevelLabel } from '../lib/wordLens';
import { APP_VERSION, APP_VERSION_LABEL } from '../lib/version';
import { type PreparedBackup } from '../lib/backup';
import type { BackupCommitSummary } from '../lib/db';
import AISettingsPanel from '../components/AISettingsPanel';
import BrandMark from '../components/BrandMark';
import ConfirmDialog from '../components/ConfirmDialog';
import Modal from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { downloadBlob, errorMessage, formatDateStamp } from '../components/ui-utils';
import '../styles/backup.css';

const GOAL_MIN = READER_LIMITS.dailyGoalMinutes.min;
const GOAL_MAX = READER_LIMITS.dailyGoalMinutes.max;
const GOAL_DEFAULT = READER_LIMITS.dailyGoalMinutes.default;
const IDLE_MIN = READER_LIMITS.idleTimeoutSeconds.min;
const IDLE_MAX = READER_LIMITS.idleTimeoutSeconds.max;
const IDLE_DEFAULT = READER_LIMITS.idleTimeoutSeconds.default;

type EnglishLevel = AppSettings['englishLevel'];

interface ParsedNumber {
  value: number;
  invalid: boolean;
}

function parseClamped(raw: string, min: number, max: number, fallback: number): ParsedNumber {
  const trimmed = raw.trim();
  if (trimmed === '') return { value: fallback, invalid: true };
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return { value: fallback, invalid: true };
  return { value: Math.min(max, Math.max(min, Math.round(n))), invalid: false };
}

function rangePct(value: number, min: number, max: number): string {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return `${Math.max(0, Math.min(100, pct))}%`;
}

function SettingsSkeleton() {
  return (
    <div className="ui-page settings-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载设置…</span>
      <div className="page-head">
        <div className="page-head-text">
          <span className="sk" style={{ width: 130, height: 12 }} />
          <span className="sk" style={{ width: 150, height: 42, marginTop: 14, borderRadius: 12 }} />
          <span className="sk" style={{ width: 'min(420px, 80%)', height: 14, marginTop: 14 }} />
        </div>
      </div>
      <div className="settings-stack">
        <span className="sk" style={{ height: 280, borderRadius: 24 }} />
        <span className="sk" style={{ height: 300, borderRadius: 24 }} />
        <span className="sk" style={{ height: 380, borderRadius: 24 }} />
        <span className="sk" style={{ height: 320, borderRadius: 24 }} />
      </div>
    </div>
  );
}

/**
 * 设置页：AI 翻译（嵌入 AISettingsPanel）、英语阅读（单词透镜 / 英语水平）、阅读与统计偏好（每日目标 / 空闲暂停 / 数据管理）、关于 Read I.N.G。
 */
export default function SettingsPage() {
  const {
    ready,
    settings,
    sessions,
    books,
    updateSettings,
    resetStats,
    exportData,
    exportBackup,
    prepareBackupImport,
    applyBackupImport,
  } = useApp();
  const toast = useToast();

  // 偏好草稿（null 表示跟随已保存设置）
  const [goalDraft, setGoalDraft] = useState<string | null>(null);
  const [idleDraft, setIdleDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [backupExporting, setBackupExporting] = useState(false);
  const [backupPreparing, setBackupPreparing] = useState(false);
  const [backupApplying, setBackupApplying] = useState(false);
  const [backupPrepared, setBackupPrepared] = useState<PreparedBackup | null>(null);
  const [backupMode, setBackupMode] = useState<'merge' | 'replace'>('merge');
  const [backupReplaceConfirm, setBackupReplaceConfirm] = useState(false);
  const [lastImportSummary, setLastImportSummary] = useState<BackupCommitSummary | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const aiReady = useMemo(() => {
    try {
      return isAIConfigured(settings.ai);
    } catch {
      return false;
    }
  }, [settings.ai]);

  const hasStats = sessions.length > 0;

  const [levelPending, setLevelPending] = useState<EnglishLevel | null>(null);
  const [lensPending, setLensPending] = useState<boolean | null>(null);
  const savedLevel = (settings.englishLevel ?? 'b1') as EnglishLevel;
  const savedLens = settings.wordLensEnabled ?? true;
  const levelValue: EnglishLevel = levelPending ?? savedLevel;
  const lensOn = lensPending ?? savedLens;
  const levelSaving = levelPending !== null;
  const lensSaving = lensPending !== null;
  const levelLabel = getEnglishLevelLabel(levelValue);

  const goalStr = goalDraft ?? String(settings.dailyGoalMinutes);
  const idleStr = idleDraft ?? String(settings.idleTimeoutSeconds);
  const goalParsed = parseClamped(goalStr, GOAL_MIN, GOAL_MAX, settings.dailyGoalMinutes);
  const idleParsed = parseClamped(idleStr, IDLE_MIN, IDLE_MAX, settings.idleTimeoutSeconds);

  const dirty =
    goalParsed.value !== settings.dailyGoalMinutes || idleParsed.value !== settings.idleTimeoutSeconds;
  const atDefaults =
    goalParsed.value === GOAL_DEFAULT && idleParsed.value === IDLE_DEFAULT && goalDraft === null && idleDraft === null;

  const monthlyHours = (goalParsed.value * 30) / 60;
  const monthlyText = Number.isInteger(monthlyHours) ? String(monthlyHours) : monthlyHours.toFixed(1);
  const idleMinutes = Math.floor(idleParsed.value / 60);
  const idleRemainder = idleParsed.value % 60;
  const idlePretty = idleRemainder === 0 ? `${idleMinutes} 分钟` : `${idleMinutes} 分 ${idleRemainder} 秒`;

  const handleGoalText = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value.replace(/[^\d]/g, '').slice(0, 3);
    setGoalDraft(next);
  };

  const handleIdleText = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value.replace(/[^\d]/g, '').slice(0, 3);
    setIdleDraft(next);
  };

  const handleGoalSlider = (event: ChangeEvent<HTMLInputElement>) => {
    setGoalDraft(event.target.value);
  };

  const handleIdleSlider = (event: ChangeEvent<HTMLInputElement>) => {
    setIdleDraft(event.target.value);
  };

  const normalizeGoal = () => {
    setGoalDraft(String(goalParsed.value));
  };

  const normalizeIdle = () => {
    setIdleDraft(String(idleParsed.value));
  };

  const resetDraftsToDefaults = () => {
    setGoalDraft(String(GOAL_DEFAULT));
    setIdleDraft(String(IDLE_DEFAULT));
  };

  const discardDrafts = () => {
    setGoalDraft(null);
    setIdleDraft(null);
  };

  const handleSave = useCallback(async () => {
    if (saving) return;
    const nextGoal = goalParsed.value;
    const nextIdle = idleParsed.value;
    if (nextGoal === settings.dailyGoalMinutes && nextIdle === settings.idleTimeoutSeconds) {
      setGoalDraft(String(nextGoal));
      setIdleDraft(String(nextIdle));
      return;
    }
    setSaving(true);
    try {
      await updateSettings({ dailyGoalMinutes: nextGoal, idleTimeoutSeconds: nextIdle });
      setGoalDraft(String(nextGoal));
      setIdleDraft(String(nextIdle));
      setSavedAt(Date.now());
      toast.success(`每日目标 ${nextGoal} 分钟 · 空闲暂停 ${nextIdle} 秒`, { title: '偏好已保存' });
    } catch (err) {
      toast.error(errorMessage(err), { title: '保存失败' });
    } finally {
      setSaving(false);
    }
  }, [goalParsed.value, idleParsed.value, saving, settings.dailyGoalMinutes, settings.idleTimeoutSeconds, toast, updateSettings]);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await exportData();
      const filename = `read-ing-data-${formatDateStamp(new Date())}.json`;
      const result = await downloadBlob(blob, filename);
      if (result === 'shared') {
        toast.success(`已打开系统分享面板，可保存或分享导出文件（${filename}）。`, { title: '数据已导出' });
      } else if (result === 'cancelled') {
        toast.info(`已取消导出，未生成 ${filename}。`, { title: '已取消导出' });
      } else {
        toast.success(`已开始下载 ${filename}，不含 API Key、书籍正文与译文。`, { title: '数据已导出' });
      }
    } catch (err) {
      toast.error(errorMessage(err), { title: '导出失败' });
    } finally {
      setExporting(false);
    }
  }, [exportData, exporting, toast]);

  const handleExportBackup = useCallback(async () => {
    if (backupExporting) return;
    setBackupExporting(true);
    try {
      const blob = await exportBackup();
      const filename = `read-ing-backup-${formatDateStamp(new Date())}.zip`;
      const result = await downloadBlob(blob, filename);
      if (result === 'shared') {
        toast.success(`已通过系统分享导出完整备份 ${filename}（不含 API Key / token / 凭据）。`, { title: '完整备份已导出' });
      } else if (result === 'cancelled') {
        toast.info(`已取消导出 ${filename}。`, { title: '导出已取消' });
      } else {
        toast.success(`已开始下载完整备份 ${filename}；书籍原始字节、PDF、进度、会话、新旧标注已打包，凭据已排除。`, { title: '完整备份已导出' });
      }
    } catch (err) {
      toast.error(errorMessage(err), { title: '完整备份导出失败' });
    } finally {
      setBackupExporting(false);
    }
  }, [backupExporting, exportBackup, toast]);

  const handleBackupFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || backupPreparing) return;
      setBackupPreparing(true);
      setLastImportSummary(null);
      try {
        const prepared = await prepareBackupImport(file);
        setBackupPrepared(prepared);
        setBackupMode('merge');
        setBackupReplaceConfirm(false);
      } catch (err) {
        toast.error(errorMessage(err), { title: '备份校验失败，未修改任何数据' });
      } finally {
        setBackupPreparing(false);
      }
    },
    [backupPreparing, prepareBackupImport, toast],
  );

  const runBackupImport = useCallback(
    async (mode: 'merge' | 'replace') => {
      if (!backupPrepared || backupApplying) return;
      setBackupApplying(true);
      setBackupReplaceConfirm(false);
      try {
        const summary = await applyBackupImport(backupPrepared, mode);
        setLastImportSummary(summary);
        setBackupPrepared(null);
        setBackupMode('merge');
        const annotationTotal = summary.annotationsAdded + summary.selectionAnnotationsAdded;
        const action = mode === 'replace' ? '已按备份还原' : '已合并导入';
        toast.success(
          `${action}：新增 ${summary.booksAdded} 本书${summary.booksSkipped ? `（跳过已存在 ${summary.booksSkipped} 本）` : ''}，进度 +${summary.progressAdded}，会话 +${summary.sessionsAdded}，标注 +${annotationTotal}（选区 +${summary.selectionAnnotationsAdded}），译文 +${summary.translationsAdded}。${mode === 'merge' ? '现有书籍、进度、标注与设置保持不变。' : '备份不含 AI Key；同服务商本机 Key 已保留。'}`,
          { title: '备份导入完成' },
        );
      } catch (err) {
        toast.error(errorMessage(err), { title: mode === 'replace' ? '还原失败，原数据未更改' : '合并失败，原数据未更改' });
      } finally {
        setBackupApplying(false);
      }
    },
    [applyBackupImport, backupApplying, backupPrepared, toast],
  );

  const handleStartBackupImport = useCallback(() => {
    if (!backupPrepared || backupApplying) return;
    if (backupMode === 'replace') {
      if (!backupPrepared.preview.canReplace) return;
      setBackupReplaceConfirm(true);
      return;
    }
    void runBackupImport('merge');
  }, [backupApplying, backupMode, backupPrepared, runBackupImport]);

  const handleReset = useCallback(async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await resetStats();
      setResetOpen(false);
      toast.success('阅读会话与速度统计已清空；书库、阅读进度、笔记与译文均已保留。', {
        title: '统计已重置',
      });
    } catch (err) {
      toast.error(errorMessage(err), { title: '重置失败' });
    } finally {
      setResetting(false);
    }
  }, [resetStats, resetting, toast]);

  const handleLevelChange = useCallback(
    async (next: EnglishLevel) => {
      if (levelPending !== null || next === savedLevel) return;
      setLevelPending(next);
      try {
        await updateSettings({ englishLevel: next });
        setLevelPending(null);
        toast.success(`英语水平已切换为「${getEnglishLevelLabel(next)}」，英文书单词透镜随即生效。`, { title: '已保存' });
      } catch (err) {
        setLevelPending(null);
        toast.error(errorMessage(err), { title: '英语水平保存失败' });
      }
    },
    [levelPending, savedLevel, toast, updateSettings],
  );

  const handleLevelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (delta === 0 || levelPending !== null) return;
    event.preventDefault();
    const index = ENGLISH_LEVEL_OPTIONS.findIndex((option) => option.id === levelValue);
    const next = ENGLISH_LEVEL_OPTIONS[(index + delta + ENGLISH_LEVEL_OPTIONS.length) % ENGLISH_LEVEL_OPTIONS.length];
    if (!next) return;
    void handleLevelChange(next.id as EnglishLevel);
    const group = event.currentTarget;
    window.setTimeout(() => {
      group.querySelector<HTMLElement>(`[data-english-level-option="${next.id}"]`)?.focus();
    }, 0);
  };

  const handleLensToggle = useCallback(async () => {
    if (lensPending !== null) return;
    const next = !savedLens;
    setLensPending(next);
    try {
      await updateSettings({ wordLensEnabled: next });
      setLensPending(null);
      toast.success(next ? '英文书正文将显示单词释义标注。' : '英文书正文不再显示单词释义标注。', {
        title: next ? '单词透镜已开启' : '单词透镜已关闭',
      });
    } catch (err) {
      setLensPending(null);
      toast.error(errorMessage(err), { title: '单词透镜保存失败' });
    }
  }, [lensPending, savedLens, toast, updateSettings]);

  if (!ready) return <SettingsSkeleton />;

  let statusText: string;
  if (saving) statusText = '正在保存偏好…';
  else if (dirty) statusText = '有未保存的更改';
  else if (savedAt) statusText = '已保存，偏好已同步到本机';
  else statusText = '当前偏好已保存';

  return (
    <div className="ui-page settings-page">
      <header className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">PREFERENCES</p>
          <h1 className="page-title">设置</h1>
          <p className="page-sub">调整 AI 翻译、英语阅读、阅读目标与统计偏好。所有设置只保存在这台设备上。</p>
        </div>
        <div className="page-head-actions">
          <span className="set-local-pill">
            <ShieldCheck aria-hidden="true" />
            本地保存 · 无需账号
          </span>
        </div>
      </header>

      <div className="settings-stack">
        {/* AI 翻译 */}
        <section className="panel set-card set-ai" aria-labelledby="set-ai-title">
          <header className="set-card-head">
            <span className="set-card-icon set-card-icon--accent" aria-hidden="true">
              <Sparkles />
            </span>
            <div className="set-card-head-text">
              <div className="set-card-title-row">
                <h2 id="set-ai-title" className="set-card-title">
                  AI 翻译
                </h2>
                <span className={clsx('badge', aiReady ? 'badge-sage' : 'badge-neutral')}>
                  <span className="dot" aria-hidden="true" />
                  {aiReady ? '已配置' : '未配置'}
                </span>
              </div>
              <p className="set-card-sub">
                配置任意 OpenAI 兼容接口，在阅读器里逐段或整章翻译，译文内联显示在原文下方，形成双语对照。
              </p>
            </div>
          </header>

          <div className="set-ai-slot">
            <AISettingsPanel />
          </div>

          <footer className="set-ai-foot">
            <p className="set-ai-privacy">
              <ShieldCheck aria-hidden="true" />
              API Key 仅保存在此浏览器的 IndexedDB 中；翻译时只会把原文发送到你配置的接口，Read I.N.G 不经过任何中转服务器，也不会上传你的书。
            </p>
            <p className="set-ai-providers">
              <strong>支持的接口</strong>
              DeepSeek、OpenAI、通义千问、Kimi、智谱 GLM、硅基流动、OpenRouter、Ollama（本地）以及任意 OpenAI 兼容 Chat Completions 接口。
            </p>
          </footer>
        </section>

        {/* 英语阅读 */}
        <section className="panel set-card set-english" aria-labelledby="set-english-title">
          <header className="set-card-head">
            <span className="set-card-icon set-card-icon--navy" aria-hidden="true">
              <Languages />
            </span>
            <div className="set-card-head-text">
              <div className="set-card-title-row">
                <h2 id="set-english-title" className="set-card-title">
                  英语阅读
                </h2>
                <span className="badge badge-navy">
                  <span className="dot" aria-hidden="true" />
                  {levelLabel} · 单词透镜{lensOn ? '已开启' : '已关闭'}
                </span>
              </div>
              <p className="set-card-sub">
                内置离线 CEFR 词表（CEFR-J / Octanove，约 8,800 词，含音标、中文释义与例句）。单词透镜会在英文书单词上方显示小号中文释义，点击单词可查看悬浮词典；不调用 AI 或网络。
              </p>
            </div>
          </header>

          <div className="set-english-field">
            <div className="set-english-head">
              <span className="set-field-label" id="set-level-label">
                英语水平
              </span>
              <p className="set-field-desc">按 CEFR 欧洲语言共同参考框架（A1–C2）选择当前英语水平，点击后立即保存。</p>
            </div>
            <div
              className="set-levels"
              role="radiogroup"
              aria-labelledby="set-level-label"
              aria-busy={levelSaving || undefined}
              onKeyDown={handleLevelKeyDown}
            >
              {ENGLISH_LEVEL_OPTIONS.map((option) => {
                const active = option.id === levelValue;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    data-english-level-option={option.id}
                    className={clsx('set-level', active && 'is-active')}
                    onClick={() => void handleLevelChange(option.id as EnglishLevel)}
                  >
                    <span className="set-level-top">
                      <span className="set-level-label">{option.label}</span>
                      <span className="set-level-check" aria-hidden="true">
                        <Check />
                      </span>
                    </span>
                    <span className="set-level-hint">{option.hint}</span>
                  </button>
                );
              })}
            </div>
            <p className="set-level-note">
              单词透镜按<strong>当前等级及以上</strong>标注：选 B1 会标注 B1–C2 词汇（包括较生僻的进阶词），等级越低标注越密，C2 只标 C2。
            </p>
          </div>

          <div className="set-lens-row">
            <div className="set-lens-text">
              <p className="set-lens-label" id="set-lens-label">
                显示单词透镜
              </p>
              <p className="set-lens-desc">关闭后英文书正文不显示单词释义标注。</p>
            </div>
            <div className="set-switch-wrap">
              <span className="set-switch-state" aria-hidden="true">
                {lensOn ? '已开启' : '已关闭'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={lensOn}
                aria-labelledby="set-lens-label"
                aria-busy={lensSaving || undefined}
                data-word-lens-toggle
                className="set-switch"
                onClick={() => void handleLensToggle()}
              >
                <span className="set-switch-thumb" />
              </button>
            </div>
          </div>

          <p className="set-english-foot">
            <ShieldCheck aria-hidden="true" />
            词表数据来源：CEFR-J / Octanove / WordMaster（详见 THIRD_PARTY_NOTICES.md）；离线运行，不调用 AI 或网络。
          </p>
        </section>

        {/* 阅读与统计 */}
        <section className="panel set-card set-reading" aria-labelledby="set-reading-title">
          <header className="set-card-head">
            <span className="set-card-icon set-card-icon--sage" aria-hidden="true">
              <Timer />
            </span>
            <div className="set-card-head-text">
              <h2 id="set-reading-title" className="set-card-title">
                阅读与统计
              </h2>
              <p className="set-card-sub">
                设定每日目标与空闲暂停阈值。Read I.N.G 据此计算目标完成度，并保证统计里的每一分钟都来自真实阅读。
              </p>
            </div>
          </header>

          <div className="set-fields">
            {/* 每日目标 */}
            <div className="set-field">
              <div className="set-field-head">
                <div className="set-field-text">
                  <label htmlFor="set-goal" className="set-field-label">
                    每日阅读目标
                  </label>
                  <p className="set-field-desc" id="set-goal-desc">
                    用于书库「今日脉搏」与阅读报告的今日目标环。范围 {GOAL_MIN}–{GOAL_MAX} 分钟。
                  </p>
                </div>
                <div className="set-number">
                  <input
                    id="set-goal"
                    type="number"
                    inputMode="numeric"
                    className="input set-number-input"
                    min={GOAL_MIN}
                    max={GOAL_MAX}
                    step={5}
                    value={goalStr}
                    onChange={handleGoalText}
                    onBlur={normalizeGoal}
                    aria-describedby="set-goal-desc"
                  />
                  <span className="set-number-unit">分钟</span>
                </div>
              </div>
              <div className="set-slider-row">
                <span className="set-slider-bound" aria-hidden="true">
                  {GOAL_MIN}
                </span>
                <input
                  type="range"
                  className="range"
                  min={GOAL_MIN}
                  max={GOAL_MAX}
                  step={5}
                  value={goalParsed.value}
                  onChange={handleGoalSlider}
                  aria-label={`每日阅读目标滑杆，当前 ${goalParsed.value} 分钟`}
                  style={{ '--range-pct': rangePct(goalParsed.value, GOAL_MIN, GOAL_MAX) } as CSSProperties}
                />
                <span className="set-slider-bound" aria-hidden="true">
                  {GOAL_MAX}
                </span>
              </div>
              <p className="set-field-hint">
                按当前设置：每天 <strong>{goalParsed.value} 分钟</strong>，相当于每月约 {monthlyText} 小时。
              </p>
            </div>

            <hr className="divider" />

            {/* 空闲自动暂停 */}
            <div className="set-field">
              <div className="set-field-head">
                <div className="set-field-text">
                  <label htmlFor="set-idle" className="set-field-label">
                    空闲自动暂停阈值
                  </label>
                  <p className="set-field-desc" id="set-idle-desc">
                    超过这段时间没有滚动、点击或按键时，阅读器会自动暂停计时，避免挂机产生虚假时长。范围 {IDLE_MIN}–{IDLE_MAX} 秒。
                  </p>
                </div>
                <div className="set-number">
                  <input
                    id="set-idle"
                    type="number"
                    inputMode="numeric"
                    className="input set-number-input"
                    min={IDLE_MIN}
                    max={IDLE_MAX}
                    step={10}
                    value={idleStr}
                    onChange={handleIdleText}
                    onBlur={normalizeIdle}
                    aria-describedby="set-idle-desc"
                  />
                  <span className="set-number-unit">秒</span>
                </div>
              </div>
              <div className="set-slider-row">
                <span className="set-slider-bound" aria-hidden="true">
                  {IDLE_MIN}
                </span>
                <input
                  type="range"
                  className="range"
                  min={IDLE_MIN}
                  max={IDLE_MAX}
                  step={10}
                  value={idleParsed.value}
                  onChange={handleIdleSlider}
                  aria-label={`空闲自动暂停阈值滑杆，当前 ${idleParsed.value} 秒`}
                  style={{ '--range-pct': rangePct(idleParsed.value, IDLE_MIN, IDLE_MAX) } as CSSProperties}
                />
                <span className="set-slider-bound" aria-hidden="true">
                  {IDLE_MAX}
                </span>
              </div>
              <p className="set-field-hint">
                按当前设置：约 <strong>{idlePretty}</strong> 无操作后自动暂停计时；再次滚动或按键即自动恢复。
              </p>
            </div>
          </div>

          <footer className="set-save-bar">
            <div
              className={clsx('set-status', dirty ? 'is-dirty' : 'is-saved')}
              role="status"
              aria-live="polite"
            >
              {saving ? (
                <Loader2 className="spin" aria-hidden="true" />
              ) : dirty ? (
                <span className="set-status-dot" aria-hidden="true" />
              ) : (
                <Check aria-hidden="true" />
              )}
              <span>{statusText}</span>
            </div>
            <div className="set-save-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={resetDraftsToDefaults}
                disabled={saving || atDefaults}
              >
                恢复默认值
              </button>
              {dirty ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={discardDrafts} disabled={saving}>
                  放弃更改
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={!dirty || saving}
                aria-busy={saving || undefined}
              >
                {saving ? <Loader2 className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                {saving ? '正在保存…' : '保存偏好'}
              </button>
            </div>
          </footer>

          <div className="set-data">
            <div className="set-data-head">
              <h3 className="set-data-title">数据管理</h3>
              <p className="set-data-sub">导出备份，或只清空阅读统计。书库、进度、笔记与译文始终保留，除非你主动删除书籍。</p>
            </div>
            <div className="set-data-rows">
              <div className="set-data-row set-data-row--backup">
                <span className="set-data-icon set-data-icon--backup" aria-hidden="true">
                  <Archive />
                </span>
                <div className="set-data-text">
                  <strong>完整本地备份（ZIP）</strong>
                  <p>
                    打包全部书籍原始文件（EPUB / TXT / MD / HTML / FB2 / CBZ / DOCX / RTF 字节与 PDF 字节）、书籍记录、阅读进度、脱敏设置、阅读会话、整段标注、选区标注、书签、译文与生词本；不含 API Key / token / 凭据。
                    导入前先完整校验路径、重复条目、大小、SHA-256 与引用完整性，再以事务写入；合并导入不会覆盖现有书籍或数据。
                  </p>
                  {lastImportSummary ? (
                    <p className="backup-last-summary" data-testid="backup-last-summary">
                      上次导入：新增 {lastImportSummary.booksAdded} 本书、{lastImportSummary.bookFilesAdded + lastImportSummary.pdfFilesAdded} 个原始文件、{lastImportSummary.sessionsAdded} 条会话、{lastImportSummary.annotationsAdded + lastImportSummary.selectionAnnotationsAdded} 条标注。
                    </p>
                  ) : null}
                </div>
                <div className="set-data-actions backup-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleExportBackup()}
                    disabled={backupExporting || backupPreparing || backupApplying}
                    aria-busy={backupExporting || undefined}
                    data-testid="backup-export"
                  >
                    {backupExporting ? <Loader2 className="spin" aria-hidden="true" /> : <Archive aria-hidden="true" />}
                    {backupExporting ? '正在打包…' : '导出完整备份'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => backupInputRef.current?.click()}
                    disabled={backupExporting || backupPreparing || backupApplying}
                    aria-busy={backupPreparing || undefined}
                    data-testid="backup-import"
                  >
                    {backupPreparing ? <Loader2 className="spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                    {backupPreparing ? '正在校验…' : '导入备份'}
                  </button>
                  <input
                    ref={backupInputRef}
                    type="file"
                    accept=".zip,.json,application/zip,application/json"
                    className="sr-only"
                    onChange={(event) => void handleBackupFile(event)}
                    data-testid="backup-import-input"
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                </div>
              </div>
              <div className="set-data-row">
                <span className="set-data-icon" aria-hidden="true">
                  <Download />
                </span>
                <div className="set-data-text">
                  <strong>导出全部数据</strong>
                  <p>下载旧版 JSON（书库元数据、阅读进度、标注、统计与脱敏设置），不含 API Key、书籍正文、PDF 字节与译文。可用于兼容旧版或只迁移标注/统计；完整还原请使用上方 ZIP 备份。</p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExport}
                  disabled={exporting}
                  aria-busy={exporting || undefined}
                >
                  {exporting ? <Loader2 className="spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
                  {exporting ? '正在导出…' : '导出数据'}
                </button>
              </div>
              <div className="set-data-row">
                <span className="set-data-icon set-data-icon--danger" aria-hidden="true">
                  <RotateCcw />
                </span>
                <div className="set-data-text">
                  <strong>重置阅读统计</strong>
                  <p>只清空阅读会话与速度统计（时长、趋势、时段、连续天数、书籍明细）；书库、进度、笔记与译文都会保留。</p>
                </div>
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={() => setResetOpen(true)}
                  disabled={!hasStats || resetting}
                  title={hasStats ? '清空阅读会话与速度统计' : '暂无统计数据可重置'}
                >
                  <RotateCcw aria-hidden="true" />
                  重置统计
                </button>
              </div>
            </div>
          </div>

          <Modal
            open={!!backupPrepared}
            title="导入本地备份"
            description={
              backupPrepared
                ? `${backupPrepared.fileName} · ${backupPrepared.preview.kind === 'zip' ? '完整 ZIP 备份' : '旧版 JSON 备份'} · 导出于 ${new Date(backupPrepared.preview.exportedAt).toLocaleString('zh-CN')}`
                : undefined
            }
            size="lg"
            className="backup-import-modal"
            onClose={backupApplying ? undefined : () => setBackupPrepared(null)}
            footer={
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setBackupPrepared(null)}
                  disabled={backupApplying}
                >
                  取消
                </button>
                <button
                  type="button"
                  className={clsx('btn', backupMode === 'replace' ? 'btn-danger' : 'btn-primary')}
                  onClick={handleStartBackupImport}
                  disabled={backupApplying || (backupMode === 'replace' && !backupPrepared?.preview.canReplace)}
                  aria-busy={backupApplying || undefined}
                  data-testid="backup-import-confirm"
                >
                  {backupApplying ? <Loader2 className="spin" aria-hidden="true" /> : backupMode === 'replace' ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />}
                  {backupApplying ? '正在导入…' : backupMode === 'replace' ? '清空并还原…' : '合并导入'}
                </button>
              </>
            }
          >
            {backupPrepared ? (
              <div className="backup-preview" data-testid="backup-preview">
                <div className="backup-privacy-note">
                  <ShieldCheck size={16} strokeWidth={2} aria-hidden="true" />
                  <span>凭据已排除：备份不包含 API Key、token 或 credentials；导入不会覆盖本机已保存的 AI Key。</span>
                </div>

                {backupPrepared.preview.kind === 'legacy-json' ? (
                  <div className="backup-warning" data-testid="backup-legacy-warning">
                    <strong>旧版 JSON 备份仅含元数据</strong>
                    <p>
                      其中 {backupPrepared.preview.metadataBookCount} 本书籍只有书名/格式元数据，没有正文与原始字节，无法恢复书籍。
                      导入仅会把匹配当前书库的进度、标注、书签、会话与生词合并进来；不会修改现有书籍、进度或设置，也不会删除任何数据。
                    </p>
                  </div>
                ) : (
                  <div className="backup-stats">
                    <div>
                      <span>书籍</span>
                      <strong>{backupPrepared.preview.bookCount}</strong>
                      <small>
                        {backupPrepared.preview.conflicts.books > 0
                          ? `冲突 ${backupPrepared.preview.conflicts.books} 本将跳过 · 可新增 ${backupPrepared.preview.willAdd.books} 本`
                          : `无冲突 · 可新增 ${backupPrepared.preview.willAdd.books} 本`}
                      </small>
                    </div>
                    <div>
                      <span>原始文件</span>
                      <strong>{backupPrepared.preview.originalFileCount}</strong>
                      <small>{backupPrepared.preview.missingOriginalCount > 0 ? `${backupPrepared.preview.missingOriginalCount} 本无原始文件（旧版/示例书）` : '全部含原始字节'}</small>
                    </div>
                    <div>
                      <span>阅读进度</span>
                      <strong>{backupPrepared.preview.progressCount}</strong>
                      <small>可新增 {backupPrepared.preview.willAdd.progress}</small>
                    </div>
                    <div>
                      <span>阅读会话</span>
                      <strong>{backupPrepared.preview.sessionCount}</strong>
                      <small>可新增 {backupPrepared.preview.willAdd.sessions}</small>
                    </div>
                    <div>
                      <span>整段标注 / 书签</span>
                      <strong>
                        {backupPrepared.preview.annotationCount}
                        {backupPrepared.preview.bookmarkCount > 0 ? ` / ${backupPrepared.preview.bookmarkCount}` : ''}
                      </strong>
                      <small>可新增 {backupPrepared.preview.willAdd.annotations}</small>
                    </div>
                    <div>
                      <span>选区标注</span>
                      <strong>{backupPrepared.preview.selectionCount}</strong>
                      <small>可新增 {backupPrepared.preview.willAdd.selectionAnnotations}</small>
                    </div>
                    <div>
                      <span>译文</span>
                      <strong>{backupPrepared.preview.translationCount}</strong>
                      <small>可新增 {backupPrepared.preview.willAdd.translations}</small>
                    </div>
                    <div>
                      <span>生词本</span>
                      <strong>{backupPrepared.preview.vocabularyCount}</strong>
                      <small>可新增 {backupPrepared.preview.willAdd.vocabulary}</small>
                    </div>
                    <div>
                      <span>解压数据量</span>
                      <strong>{(backupPrepared.preview.totalUncompressedBytes / 1024 / 1024).toFixed(2)} MB</strong>
                      <small>已通过结构与 SHA-256 校验</small>
                    </div>
                  </div>
                )}

                <div className="backup-mode-section">
                  <span className="backup-mode-title">导入方式</span>
                  <div className="backup-mode-options" role="radiogroup" aria-label="导入方式">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={backupMode === 'merge'}
                      className={clsx('backup-mode-card', backupMode === 'merge' && 'is-active')}
                      onClick={() => setBackupMode('merge')}
                      data-backup-mode="merge"
                    >
                      <span className="backup-mode-radio" aria-hidden="true" />
                      <span>
                        <strong>合并到现有书库（推荐）</strong>
                        <small>
                          绝不覆盖或删除当前书库、进度、标注、会话与设置；相同 ID 的书籍/记录跳过，仅新增不冲突部分。
                          {backupPrepared.preview.kind === 'zip' ? ' 合并模式不会更改现有设置与 AI Key。' : ''}
                        </small>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={backupMode === 'replace'}
                      className={clsx('backup-mode-card', backupMode === 'replace' && 'is-danger is-active')}
                      onClick={() => setBackupMode('replace')}
                      disabled={!backupPrepared.preview.canReplace}
                      data-backup-mode="replace"
                    >
                      <span className="backup-mode-radio" aria-hidden="true" />
                      <span>
                        <strong>清空现有书库并按备份还原{backupPrepared.preview.canReplace ? '' : '（旧版 JSON 不可用）'}</strong>
                        <small>
                          {backupPrepared.preview.canReplace
                            ? `会先删除当前 ${books.length} 本书及本地进度、标注、会话、译文与原始文件，再恢复为备份中的完整状态（含设置）。需再次确认；AI Key 仅在备份与本机服务商/地址一致时保留。`
                            : '旧版 JSON 备份不含书籍正文与原始字节，不能用于清空还原；请使用“合并到现有书库”。'}
                        </small>
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </Modal>

          <ConfirmDialog
            open={backupReplaceConfirm}
            title="清空现有书库并还原？"
            description={
              backupPrepared ? (
                <>
                  将删除当前 {books.length} 本书、进度、整段标注、选区标注、书签、会话、译文与原始文件，然后还原
                  {backupPrepared.fileName} 中的 {backupPrepared.preview.bookCount} 本书与全部记录。此操作不可撤销，建议先导出当前书库备份。
                </>
              ) : undefined
            }
            confirmLabel="确认清空并还原"
            loading={backupApplying}
            tone="danger"
            onConfirm={() => void runBackupImport('replace')}
            onCancel={() => {
              if (!backupApplying) setBackupReplaceConfirm(false);
            }}
          />
        </section>

        {/* 关于 Read I.N.G */}
        <section className="panel set-card set-about" aria-labelledby="set-about-title">
          <p className="eyebrow set-about-eyebrow">关于 Read I.N.G</p>
          <header className="set-about-head">
            <BrandMark size={60} title="Read I.N.G" />
            <div className="set-about-head-text">
              <div className="set-about-title-row">
                <h2 id="set-about-title" className="set-card-title set-about-name">
                  Read I.N.G
                </h2>
                <span className="badge badge-accent">v{APP_VERSION}</span>
              </div>
              <p className="set-about-tag">读懂每一页 · 本地优先的 AI 双语精读与阅读科学工作台</p>
            </div>
          </header>

          <div className="set-features">
            <div className="set-feature">
              <span className="set-feature-icon set-feature-icon--sage" aria-hidden="true">
                <ShieldCheck />
              </span>
              <div>
                <h3>本地优先</h3>
                <p>书籍、阅读进度、笔记、书签与统计只保存在这台设备的 IndexedDB 中。不需要账号，不上传云端，断网也能读。</p>
              </div>
            </div>
            <div className="set-feature">
              <span className="set-feature-icon set-feature-icon--accent" aria-hidden="true">
                <Lock />
              </span>
              <div>
                <h3>AI 隐私承诺</h3>
                <p>API Key 只存本地，导出数据时自动剔除；翻译请求只把你的原文发送到所配置的接口，不经过任何 Read I.N.G 中转服务器。</p>
              </div>
            </div>
            <div className="set-feature">
              <span className="set-feature-icon set-feature-icon--gold" aria-hidden="true">
                <FileText />
              </span>
              <div>
                <h3>支持格式</h3>
                <p>EPUB（无 DRM 重排）、TXT（UTF-8 / UTF-16 / GBK·GB18030）、Markdown、HTML、FB2、CBZ 漫画、PDF（原样页面渲染，含扫描版；不支持密码保护与表单脚本）、DOCX（正文段落/标题/列表/基础格式/表格，暂不导入图片）、RTF（正文/基础格式/标题/列表，暂不导入图片与表格）；也可在书库直接粘贴文本。MOBI/AZW3 等格式将在后续版本支持。</p>
              </div>
            </div>
          </div>

          <div className="set-about-grid">
            <div className="set-about-block">
              <h3 className="set-block-title">
                <span className="set-block-icon" aria-hidden="true">
                  <Gauge />
                </span>
                阅读速度口径
              </h3>
              <p>
                阅读速度 = 新读完字词 ÷ 活跃阅读分钟；翻回重读不重复计。活跃时间只在阅读器可见、未暂停且持续交互时累计，空闲超过阈值会自动暂停计时。约当页数按 300 字/页估算，适合自我量化，而非神经科学测量。
              </p>
            </div>

            <div className="set-about-block">
              <h3 className="set-block-title">
                <span className="set-block-icon" aria-hidden="true">
                  <Keyboard />
                </span>
                阅读器快捷键
              </h3>
              <ul className="kbd-list">
                <li>
                  <span className="kbd-keys">
                    <kbd>音量下</kbd>
                    <span className="kbd-or">/</span>
                    <kbd>音量上</kbd>
                  </span>
                  <span className="kbd-desc">下一页 / 上一页（Android App 阅读器内）</span>
                </li>
                <li>
                  <span className="kbd-keys">
                    <kbd>←</kbd>
                    <kbd>→</kbd>
                    <span className="kbd-or">或</span>
                    <kbd>[</kbd>
                    <kbd>]</kbd>
                  </span>
                  <span className="kbd-desc">上一章 / 下一章</span>
                </li>
                <li>
                  <span className="kbd-keys">
                    <kbd>Space</kbd>
                    <kbd>Shift</kbd>
                    <span className="kbd-plus">+</span>
                    <kbd>Space</kbd>
                  </span>
                  <span className="kbd-desc">向下 / 向上滚动一屏</span>
                </li>
                <li>
                  <span className="kbd-keys">
                    <kbd>B</kbd>
                  </span>
                  <span className="kbd-desc">为当前位置添加书签</span>
                </li>
                <li>
                  <span className="kbd-keys">
                    <kbd>T</kbd>
                  </span>
                  <span className="kbd-desc">翻译当前段落 / 打开 AI 翻译</span>
                </li>
                <li>
                  <span className="kbd-keys">
                    <kbd>Esc</kbd>
                  </span>
                  <span className="kbd-desc">关闭抽屉、弹层或取消当前操作</span>
                </li>
              </ul>
            </div>
          </div>

          <footer className="set-about-foot">
            <span>{APP_VERSION_LABEL}</span>
            <span aria-hidden="true">·</span>
            <span>离线可用，数据属于你</span>
            <span aria-hidden="true">·</span>
            <span>读懂每一页</span>
          </footer>
        </section>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title="重置全部阅读统计？"
        description={'将清空所有阅读会话记录：阅读时长、速度、每日趋势、时段分布、连续天数与书籍明细都会归零。\n书库藏书、阅读进度、笔记、书签与译文缓存都会保留；此操作无法撤销。'}
        confirmLabel={resetting ? '正在重置…' : '确认重置统计'}
        cancelLabel="取消"
        tone="danger"
        loading={resetting}
        onConfirm={handleReset}
        onCancel={() => {
          if (!resetting) setResetOpen(false);
        }}
      />
    </div>
  );
}
