import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Target,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import {
  clearAllData,
  DEFAULT_GOALS,
  exportBackupJson,
  importBackupJson,
  loadSampleData,
} from '../db/helpers';
import type { BackupPayload, WeightUnit } from '../db/types';
import {
  AI_PROVIDER_LIST,
  AI_PROVIDERS,
  getAiConfig,
  saveAiConfig,
  testAiConnection,
  type AiConfig,
  type AiProviderId,
} from '../services/aiVision';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function SettingsModal({ open, onClose, onNotify }: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fiberGoal, setFiberGoal] = useState(DEFAULT_GOALS.fiberGoal);
  const [sugarLimit, setSugarLimit] = useState(DEFAULT_GOALS.sugarLimit);
  const [carbsGoal, setCarbsGoal] = useState(DEFAULT_GOALS.carbsGoal);
  const [waterGoal, setWaterGoal] = useState(DEFAULT_GOALS.waterGoal);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('lb');

  const [aiConfig, setAiConfig] = useState<AiConfig>(() => getAiConfig());
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(
    null,
  );
  const [busyData, setBusyData] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAiConfig(getAiConfig());
    setTestResult(null);
    void db.userGoals.get('default').then((g) => {
      if (g) {
        setFiberGoal(g.fiberGoal);
        setSugarLimit(g.sugarLimit);
        setCarbsGoal(g.carbsGoal);
        setWaterGoal(g.waterGoal);
        setWeightUnit(g.weightUnit ?? 'lb');
      }
    });
  }, [open]);

  if (!open) return null;

  const activeProviderId = aiConfig.activeProvider;
  const activeMeta = AI_PROVIDERS[activeProviderId];
  const activeSettings = aiConfig.providers[activeProviderId];

  const handleProviderChange = (nextId: AiProviderId) => {
    setTestResult(null);
    setAiConfig((prev) => {
      const current = prev.providers[nextId];
      return {
        ...prev,
        activeProvider: nextId,
        providers: {
          ...prev.providers,
          [nextId]: {
            ...current,
            model: current.model?.trim() || AI_PROVIDERS[nextId].defaultModel,
          },
        },
      };
    });
  };

  const updateActiveProviderField = (
    field: 'apiKey' | 'model' | 'baseUrl',
    value: string,
  ) => {
    setTestResult(null);
    setAiConfig((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [prev.activeProvider]: {
          ...prev.providers[prev.activeProvider],
          [field]: value,
        },
      },
    }));
  };

  const handleSaveGoals = async () => {
    await db.userGoals.put({
      key: 'default',
      fiberGoal: Math.max(1, Number(fiberGoal) || DEFAULT_GOALS.fiberGoal),
      sugarLimit: Math.max(1, Number(sugarLimit) || DEFAULT_GOALS.sugarLimit),
      carbsGoal: Math.max(1, Number(carbsGoal) || DEFAULT_GOALS.carbsGoal),
      waterGoal: Math.max(8, Number(waterGoal) || DEFAULT_GOALS.waterGoal),
      weightUnit,
    });
    onNotify('Daily goals & units saved');
  };

  const handleSaveAi = () => {
    saveAiConfig(aiConfig);
    onNotify(`Saved ${activeMeta.label} settings locally`);
  };

  const handleTestConnection = async () => {
    setTestingKey(true);
    setTestResult(null);
    try {
      const msg = await testAiConnection(
        activeProviderId,
        activeSettings.apiKey,
        activeSettings.model,
        activeSettings.baseUrl,
      );
      saveAiConfig(aiConfig);
      setTestResult({ ok: true, msg });
    } catch (err) {
      setTestResult({
        ok: false,
        msg: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingKey(false);
    }
  };

  const handleExportJson = async () => {
    setBusyData(true);
    try {
      const payload = await exportBackupJson();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gut-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onNotify('Backup JSON downloaded');
    } finally {
      setBusyData(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    if (
      !window.confirm(
        'Restore this backup? This will replace all current on-device logs and medications.',
      )
    ) {
      return;
    }
    setBusyData(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      await importBackupJson(parsed);
      onNotify('Backup restored successfully');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import backup.');
    } finally {
      setBusyData(false);
    }
  };

  const handleLoadSample = async () => {
    if (
      !window.confirm(
        'Load 14 days of realistic sample data (including weights)? This replaces any existing logs on this device.',
      )
    ) {
      return;
    }
    setBusyData(true);
    try {
      await loadSampleData();
      onNotify('Loaded 14 days of sample data');
      onClose();
    } finally {
      setBusyData(false);
    }
  };

  const handleClearAll = async () => {
    if (
      !window.confirm(
        'Permanently delete ALL food, water, weight, bowel, medication, and meal data from this device?',
      )
    ) {
      return;
    }
    setBusyData(true);
    try {
      await clearAllData();
      onNotify('All on-device data cleared');
    } finally {
      setBusyData(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Settings &amp; Privacy
            </h2>
            <p className="text-xs text-slate-500">100% local IndexedDB · $0 to run</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Daily Goals & Units */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Daily Goals &amp; Units
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Fiber Goal (g)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={fiberGoal}
                  onChange={(e) => setFiberGoal(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Sugar Limit (g)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={sugarLimit}
                  onChange={(e) => setSugarLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Carbs Goal (g)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={carbsGoal}
                  onChange={(e) => setCarbsGoal(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Water Goal (oz)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={waterGoal}
                  onChange={(e) => setWaterGoal(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-semibold text-slate-600">Weight Unit</span>
              <div className="flex bg-slate-100 rounded-xl p-0.5 border border-slate-200">
                {(['lb', 'kg'] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setWeightUnit(u)}
                    className={`px-3.5 py-1 rounded-lg text-xs font-bold ${
                      weightUnit === u
                        ? 'bg-white text-teal-800 shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveGoals()}
              className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              Save Goals
            </button>
          </section>

          {/* AI Photo Estimation (Optional BYOK) - Multi-Provider */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">
                AI Photo Estimation (Optional BYOK)
              </h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                AI Provider
              </label>
              <select
                value={activeProviderId}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {AI_PROVIDER_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">{activeMeta.hint}</p>
            </div>

            {activeProviderId === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Base URL (Chat Completions Endpoint)
                </label>
                <input
                  type="url"
                  value={activeSettings.baseUrl ?? ''}
                  onChange={(e) => updateActiveProviderField('baseUrl', e.target.value)}
                  placeholder="https://api.example.com/v1/chat/completions"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Model Name (editable)
              </label>
              <input
                type="text"
                value={activeSettings.model}
                onChange={(e) => updateActiveProviderField('model', e.target.value)}
                placeholder={activeMeta.defaultModel}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                API Key for {activeMeta.label}
                {!activeMeta.requiresKey ? ' (optional)' : ' (localStorage only)'}
              </label>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={activeSettings.apiKey}
                  onChange={(e) => updateActiveProviderField('apiKey', e.target.value)}
                  placeholder={
                    activeProviderId === 'gemini'
                      ? 'AIza...'
                      : activeProviderId === 'openrouter'
                        ? 'sk-or-v1-...'
                        : activeProviderId === 'groq'
                          ? 'gsk_...'
                          : 'Optional Bearer token'
                  }
                  className="w-full pl-3 pr-10 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                >
                  {showKey ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {testResult && (
              <div
                className={`p-2.5 rounded-xl text-xs font-medium flex items-start gap-2 ${
                  testResult.ok
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {testResult.ok && (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{testResult.msg}</span>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveAi}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
              >
                Save AI Settings
              </button>
              <button
                type="button"
                disabled={
                  testingKey ||
                  (activeMeta.requiresKey && !activeSettings.apiKey.trim())
                }
                onClick={() => void handleTestConnection()}
                className="px-4 py-2.5 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-800 text-sm font-semibold disabled:opacity-50 flex items-center gap-1.5"
              >
                {testingKey && <Loader2 className="w-4 h-4 animate-spin" />}
                Test Connection
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2 text-xs text-slate-600 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <p>
                Your bowel logs, medications, weight, and food history never leave
                your device. If you enable AI Photo Estimation, only the compressed
                meal photo and optional note are sent directly to your chosen
                provider using your own key.
              </p>
            </div>
          </section>

          {/* Backup & Restore */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Backup, Restore &amp; Test Data
              </h3>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleImportFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyData}
                onClick={() => void handleExportJson()}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                Export JSON
              </button>
              <button
                type="button"
                disabled={busyData}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                Import JSON
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
              <button
                type="button"
                disabled={busyData}
                onClick={() => void handleLoadSample()}
                className="py-2.5 px-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold disabled:opacity-50"
              >
                Load Sample Data
              </button>
              <button
                type="button"
                disabled={busyData}
                onClick={() => void handleClearAll()}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear All Data
              </button>
            </div>
          </section>

          {/* Disclaimer */}
          <p className="text-[11px] text-slate-500 text-center px-2 pb-2">
            For personal tracking and informational purposes only. Not medical advice.
          </p>
        </div>
      </div>
    </div>
  );
}
