import { useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type { AIConfig, AIConnectionTestResult, AIProvider } from '../types';
import {
  AI_PROVIDERS,
  TARGET_LANGUAGES,
  getProvider,
  isAIConfigured,
  isLocalBaseUrl,
  testAIConnection,
} from '../lib/ai';
import { normalizeAIConfig, READER_LIMITS } from '../lib/defaults';
import { useApp } from '../store/AppContext';
import { useToast } from './ToastProvider';

export interface AISettingsPanelProps {
  compact?: boolean;
  onSaved?: (ai: AIConfig) => void;
}

const PROVIDER_COLORS: Record<string, string> = {
  deepseek: '#4D6BFE',
  openai: '#10A37F',
  qwen: '#615CED',
  kimi: '#3B82F6',
  zhipu: '#2F6BFF',
  siliconflow: '#8B5CF6',
  openrouter: '#6B7280',
  ollama: '#5E7464',
  commandcode: '#D97706',
  custom: '#C35A3A',
};

function sanitizeAIConfig(ai: AIConfig): AIConfig {
  const tempRaw = typeof ai.temperature === 'number' && Number.isFinite(ai.temperature) ? ai.temperature : 0.2;
  const temperature = Math.min(
    READER_LIMITS.temperature.max,
    Math.max(READER_LIMITS.temperature.min, Math.round(tempRaw * 100) / 100),
  );
  return normalizeAIConfig(
    {
      ...ai,
      baseUrl: (ai.baseUrl || '').trim(),
      apiKey: (ai.apiKey || '').trim(),
      model: (ai.model || '').trim(),
      targetLanguage: (ai.targetLanguage || '简体中文').trim() || '简体中文',
      customPrompt: (ai.customPrompt || '').trim(),
      temperature,
    },
    ai,
  );
}

/**
 * AI 翻译配置面板（设置页与阅读器弹层复用）：
 * - 服务商预设、Base URL、API Key（password + 眼睛切换）、模型（输入 + 推荐 chips + datalist）、
 *   目标语言、额外翻译要求、温度、流式输出、启用开关；
 * - 校验、测试连接（延迟 + 模型 / 可读失败原因）、保存（写入 store + toast + onSaved）；
 * - 样式自包含（ai-panel-* 前缀，浅色纸感，不依赖页面 CSS 变量）。
 */
export default function AISettingsPanel({ compact = false, onSaved }: AISettingsPanelProps) {
  const { settings, saveAIConfig } = useApp();
  const toast = useToast();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [form, setForm] = useState<AIConfig>(() => ({ ...settings.ai }));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AIConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const mountedRef = useRef(true);
  const dirtyRef = useRef(false);
  const testRunRef = useRef(0);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  // 仅在用户未编辑时跟随 store 同步，避免其它设置保存后覆盖未保存的输入
  useEffect(() => {
    if (!dirtyRef.current) setForm({ ...settings.ai });
  }, [settings.ai]);

  const update = (patch: Partial<AIConfig>) => {
    dirtyRef.current = true;
    setForm((prev) => ({ ...prev, ...patch }));
    setTestResult(null);
    setSavedFlash(false);
  };

  const selectProvider = (provider: AIProvider) => {
    dirtyRef.current = true;
    setTestResult(null);
    setSavedFlash(false);
    setForm((prev) => ({
      ...prev,
      provider: provider.id,
      baseUrl: provider.baseUrl,
      model: provider.id === 'custom' ? '' : provider.models[0] ?? prev.model,
    }));
  };

  const trimmedBase = form.baseUrl.trim();
  const trimmedModel = form.model.trim();
  const trimmedKey = form.apiKey.trim();
  const baseOk = /^https?:\/\//i.test(trimmedBase);
  const local = isLocalBaseUrl(trimmedBase);

  const errors: string[] = [];
  if (!trimmedBase) errors.push('请填写 Base URL（例如 https://api.deepseek.com/v1）');
  else if (!baseOk) errors.push('Base URL 需以 http:// 或 https:// 开头');
  if (!trimmedModel) errors.push('请选择或填写模型名称');
  if (trimmedBase && baseOk && !local && !trimmedKey) errors.push('请填写 API Key（本地服务可留空）');
  const configurable = errors.length === 0;
  const configured = isAIConfigured(form);
  const provider = getProvider(form.provider);
  const providerModels = provider?.models ?? [];

  const handleTest = async () => {
    if (!configurable || testing) return;
    const run = ++testRunRef.current;
    setTesting(true);
    setTestResult(null);
    const result = await testAIConnection(sanitizeAIConfig(form));
    if (!mountedRef.current || run !== testRunRef.current) return;
    setTesting(false);
    setTestResult(result);
  };

  const handleSave = async () => {
    if (!configurable || saving) return;
    setSaving(true);
    const cfg = sanitizeAIConfig(form);
    try {
      await saveAIConfig(cfg);
      if (!mountedRef.current) return;
      dirtyRef.current = false;
      setForm({ ...cfg });
      setSavedFlash(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSavedFlash(false);
      }, 2600);
      toast.success('AI 翻译设置已保存');
      onSaved?.(cfg);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : '未知错误';
      toast.error(`保存 AI 设置失败：${message}`);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const badgeClass = configured ? 'is-ok' : configurable && !form.enabled ? 'is-idle' : 'is-off';
  const badgeText = configured ? '已配置' : configurable && !form.enabled ? '未启用' : '未配置';

  return (
    <section
      className={clsx('ai-panel', compact && 'ai-panel--compact')}
      aria-label="AI 翻译设置"
      data-ai-panel
    >
      <div className="ai-panel-top">
        <span className={clsx('ai-panel-badge', badgeClass)} data-ai-status-badge>
          <i aria-hidden="true" />
          {badgeText}
        </span>
        <span className="ai-panel-top-hint">OpenAI 兼容接口 · 数据仅保存在本机</span>
      </div>

      {/* 服务商 */}
      <div className="ai-panel-field">
        <span className="ai-panel-label" id={`${uid}-provider-label`}>
          服务商
        </span>
        <div
          className="ai-panel-providers"
          role="radiogroup"
          aria-labelledby={`${uid}-provider-label`}
        >
          {AI_PROVIDERS.map((item) => {
            const active = form.provider === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={clsx('ai-panel-provider', active && 'is-active')}
                onClick={() => selectProvider(item)}
                title={item.hint || item.name}
                data-provider={item.id}
              >
                <span
                  className="ai-panel-provider-dot"
                  style={{ background: PROVIDER_COLORS[item.id] ?? '#B9552F' }}
                  aria-hidden="true"
                />
                {item.name}
              </button>
            );
          })}
        </div>
        {provider?.hint ? (
          <p className="ai-panel-hint">
            {provider.hint}
            {provider.local ? ' · 无需 API Key' : ''}
          </p>
        ) : null}
      </div>

      <div className="ai-panel-grid">
        {/* Base URL */}
        <div className="ai-panel-field ai-panel-field--wide">
          <label className="ai-panel-label" htmlFor={`${uid}-baseurl`}>
            Base URL
          </label>
          <input
            id={`${uid}-baseurl`}
            className={clsx('ai-panel-input', trimmedBase !== '' && !baseOk && 'is-invalid')}
            type="url"
            inputMode="url"
            value={form.baseUrl}
            onChange={(event) => update({ baseUrl: event.target.value })}
            placeholder="https://api.deepseek.com/v1"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={trimmedBase !== '' && !baseOk}
            data-ai-baseurl
          />
          <p className="ai-panel-hint">
            填写 OpenAI 兼容地址（通常以 /v1 结尾）；本机地址（localhost / 127.0.0.1）可留空 Key。
          </p>
        </div>

        {/* API Key */}
        <div className="ai-panel-field ai-panel-field--wide">
          <label className="ai-panel-label" htmlFor={`${uid}-apikey`}>
            API Key
          </label>
          <div className="ai-panel-input-wrap">
            <input
              id={`${uid}-apikey`}
              className="ai-panel-input ai-panel-input--key"
              type={showKey ? 'text' : 'password'}
              value={form.apiKey}
              onChange={(event) => update({ apiKey: event.target.value })}
              placeholder="sk-…（仅保存在此浏览器）"
              autoComplete="new-password"
              spellCheck={false}
              data-ai-apikey
            />
            <button
              type="button"
              className="ai-panel-eye"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
              aria-pressed={showKey}
              title={showKey ? '隐藏 API Key' : '显示 API Key'}
              data-ai-key-toggle
            >
              {showKey ? (
                <EyeOff size={16} strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* 模型 */}
        <div className="ai-panel-field">
          <label className="ai-panel-label" htmlFor={`${uid}-model`}>
            模型
          </label>
          <input
            id={`${uid}-model`}
            className="ai-panel-input"
            list={`${uid}-models`}
            value={form.model}
            onChange={(event) => update({ model: event.target.value })}
            placeholder="例如 deepseek-chat"
            autoComplete="off"
            spellCheck={false}
            data-ai-model
          />
          <datalist id={`${uid}-models`}>
            {providerModels.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
          {providerModels.length > 0 ? (
            <div className="ai-panel-chips" aria-label="推荐模型">
              {providerModels.map((model) => (
                <button
                  key={model}
                  type="button"
                  className={clsx('ai-panel-chip', trimmedModel === model && 'is-active')}
                  onClick={() => update({ model })}
                  data-model-chip={model}
                >
                  {model}
                </button>
              ))}
            </div>
          ) : (
            <p className="ai-panel-hint">自定义服务请填写该接口支持的模型名称。</p>
          )}
        </div>

        {/* 目标语言 */}
        <div className="ai-panel-field">
          <label className="ai-panel-label" htmlFor={`${uid}-target`}>
            目标语言
          </label>
          <select
            id={`${uid}-target`}
            className="ai-panel-select"
            value={form.targetLanguage}
            onChange={(event) => update({ targetLanguage: event.target.value })}
            data-ai-target
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
          <p className="ai-panel-hint">译文会翻译为该语言，并按语言分别缓存。</p>
        </div>

        {/* 额外翻译要求 */}
        <div className="ai-panel-field ai-panel-field--wide">
          <label className="ai-panel-label" htmlFor={`${uid}-prompt`}>
            额外翻译要求 <span className="ai-panel-optional">可选</span>
          </label>
          <textarea
            id={`${uid}-prompt`}
            className="ai-panel-textarea"
            rows={2}
            value={form.customPrompt}
            onChange={(event) => update({ customPrompt: event.target.value })}
            placeholder="例如：保留术语原文，语气克制，人名前后一致"
            spellCheck={false}
            data-ai-prompt
          />
        </div>

        {/* 温度 */}
        <div className="ai-panel-field ai-panel-field--wide">
          <div className="ai-panel-range-head">
            <label className="ai-panel-label" htmlFor={`${uid}-temp`}>
              采样温度
            </label>
            <output className="ai-panel-range-value" htmlFor={`${uid}-temp`}>
              {form.temperature.toFixed(2)}
            </output>
          </div>
          <input
            id={`${uid}-temp`}
            type="range"
            className="ai-panel-range"
            min={READER_LIMITS.temperature.min}
            max={READER_LIMITS.temperature.max}
            step={0.05}
            value={form.temperature}
            onChange={(event) => update({ temperature: Number(event.target.value) })}
            aria-label="采样温度"
            data-ai-temperature
          />
          <div className="ai-panel-range-extremes" aria-hidden="true">
            <span>0.0 稳定克制</span>
            <span>1.0 灵活多变</span>
          </div>
        </div>
      </div>

      {/* 开关 */}
      <div className="ai-panel-switches">
        <div className="ai-panel-switch-row">
          <div className="ai-panel-switch-copy">
            <span className="ai-panel-switch-title">流式输出</span>
            <span className="ai-panel-switch-desc">逐字返回译文，阅读时实时出现</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.stream}
            aria-label="流式输出"
            className={clsx('ai-panel-switch', form.stream && 'is-on')}
            onClick={() => update({ stream: !form.stream })}
            data-ai-switch="stream"
          >
            <span aria-hidden="true" />
          </button>
        </div>
        <div className="ai-panel-switch-row">
          <div className="ai-panel-switch-copy">
            <span className="ai-panel-switch-title">启用 AI 翻译</span>
            <span className="ai-panel-switch-desc">关闭后阅读器不会发起翻译请求</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            aria-label="启用 AI 翻译"
            className={clsx('ai-panel-switch', form.enabled && 'is-on')}
            onClick={() => update({ enabled: !form.enabled })}
            data-ai-switch="enabled"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 校验提示 */}
      {!configurable ? (
        <ul className="ai-panel-errors" aria-label="配置校验提示" data-ai-errors>
          {errors.map((message) => (
            <li key={message}>
              <AlertCircle size={13} strokeWidth={2} aria-hidden="true" />
              {message}
            </li>
          ))}
        </ul>
      ) : null}

      {/* 连接测试结果 */}
      {testResult ? (
        <div
          className={clsx('ai-panel-result', testResult.ok ? 'is-ok' : 'is-error')}
          role="status"
          data-ai-test-result={testResult.ok ? 'ok' : 'error'}
        >
          {testResult.ok ? (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <AlertCircle size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <div className="ai-panel-result-copy">
            <strong>{testResult.ok ? '连接成功' : '连接失败'}</strong>
            <span>
              {testResult.ok
                ? `${testResult.latencyMs} ms${testResult.model ? ` · 模型 ${testResult.model}` : ''}`
                : testResult.message}
            </span>
          </div>
        </div>
      ) : null}

      {/* 操作 */}
      <div className="ai-panel-actions">
        <button
          type="button"
          className="ai-panel-btn ai-panel-btn--secondary"
          onClick={() => void handleTest()}
          disabled={!configurable || testing}
          title={configurable ? '发送一条极短请求测试连接' : '请先补全 Base URL、模型与 API Key'}
          data-ai-test
        >
          {testing ? (
            <Loader2 size={15} strokeWidth={2} className="ai-panel-spin" aria-hidden="true" />
          ) : (
            <PlugZap size={15} strokeWidth={1.9} aria-hidden="true" />
          )}
          {testing ? '正在测试连接…' : '测试连接'}
        </button>
        <button
          type="button"
          className="ai-panel-btn ai-panel-btn--primary"
          onClick={() => void handleSave()}
          disabled={!configurable || saving}
          title={configurable ? '保存 AI 翻译配置' : '请先补全 Base URL、模型与 API Key'}
          data-ai-save
        >
          {saving ? (
            <Loader2 size={15} strokeWidth={2} className="ai-panel-spin" aria-hidden="true" />
          ) : savedFlash ? (
            <Check size={16} strokeWidth={2.4} aria-hidden="true" />
          ) : (
            <Save size={15} strokeWidth={1.9} aria-hidden="true" />
          )}
          {saving ? '正在保存…' : savedFlash ? '已保存' : '保存设置'}
        </button>
      </div>
      <p className="ai-panel-saved-note" aria-live="polite">
        {savedFlash ? '设置已保存到本机，可立即在阅读器中使用。' : '\u00a0'}
      </p>

      <div className="ai-panel-security">
        <ShieldCheck size={16} strokeWidth={1.8} aria-hidden="true" />
        <p>
          安全说明：API Key 仅保存在此浏览器的 IndexedDB 中，不会上传到任何第三方；翻译时原文会发送到你配置的接口。
        </p>
      </div>
    </section>
  );
}
