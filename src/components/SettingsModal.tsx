import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  Dumbbell,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
  Upload,
  UserCheck,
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
import type { BackupPayload, GoalMode, WeightUnit } from '../db/types';
import {
  AI_PROVIDER_LIST,
  AI_PROVIDERS,
  getAiConfig,
  saveAiConfig,
  testAiConnection,
  type AiConfig,
  type AiProviderId,
} from '../services/aiVision';
import {
  checkSyncServer,
  clearSyncConfig,
  deleteCloudVault,
  generateSyncCode,
  getSyncConfig,
  saveSyncConfig,
  syncNow,
  type CloudSyncConfig,
} from '../services/cloudSync';
import {
  getAuthSession,
  logoutAccount,
  syncAccountNow,
  type AuthSession,
} from '../services/authService';
import { AppleHealthImportCard } from './AppleHealthImportCard';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onOpenAuth?: () => void;
  onSignedOut?: () => void;
  focusSection?: 'apple_health' | null;
}

export function SettingsModal({
  open,
  onClose,
  onNotify,
  onOpenAuth,
  onSignedOut,
  focusSection,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appleHealthRef = useRef<HTMLDivElement>(null);
  const [fiberGoal, setFiberGoal] = useState(DEFAULT_GOALS.fiberGoal);
  const [sugarLimit, setSugarLimit] = useState(DEFAULT_GOALS.sugarLimit);
  const [carbsGoal, setCarbsGoal] = useState(DEFAULT_GOALS.carbsGoal);
  const [waterGoal, setWaterGoal] = useState(DEFAULT_GOALS.waterGoal);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('lb');
  const [goalMode, setGoalMode] = useState<GoalMode>('gut_maintain');
  const [baseCalories, setBaseCalories] = useState(DEFAULT_GOALS.baseCalories ?? 1800);
  const [dailySurplusKcal, setDailySurplusKcal] = useState(DEFAULT_GOALS.dailySurplusKcal ?? 250);
  const [proteinGoal, setProteinGoal] = useState(DEFAULT_GOALS.proteinGoal ?? 115);
  const [fatGoal, setFatGoal] = useState(DEFAULT_GOALS.fatGoal ?? 55);
  const [baseCarbs, setBaseCarbs] = useState(DEFAULT_GOALS.baseCarbs ?? 200);
  const [workoutEatBackPct, setWorkoutEatBackPct] = useState(
    DEFAULT_GOALS.workoutEatBackPct ?? 100,
  );

  const [aiConfig, setAiConfig] = useState<AiConfig>(() => getAiConfig());
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(
    null,
  );
  const [busyData, setBusyData] = useState(false);

  const [syncConfig, setSyncConfig] = useState<CloudSyncConfig>(() => getSyncConfig());
  const [showSyncCode, setShowSyncCode] = useState(false);
  const [showSyncServer, setShowSyncServer] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [authSession, setAuthSession] = useState<AuthSession | null>(() =>
    getAuthSession(),
  );
  const [clearLocalOnLogout, setClearLocalOnLogout] = useState(true);
  const [accountBusy, setAccountBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAiConfig(getAiConfig());
    setAuthSession(getAuthSession());
    const loadedSync = getSyncConfig();
    setSyncConfig(loadedSync);
    setTestResult(null);
    setSyncStatus(null);
    void checkSyncServer(loadedSync.serverUrl).then((r) =>
      setServerReady(r.reachable && r.syncConfigured),
    );
    void db.userGoals.get('default').then((g) => {
      if (g) {
        setFiberGoal(g.fiberGoal);
        setSugarLimit(g.sugarLimit);
        setCarbsGoal(g.carbsGoal);
        setWaterGoal(g.waterGoal);
        setWeightUnit(g.weightUnit ?? 'lb');
        setGoalMode(g.goalMode === 'muscle_gain' ? 'muscle_gain' : 'gut_maintain');
        setBaseCalories(g.baseCalories ?? DEFAULT_GOALS.baseCalories ?? 1800);
        setDailySurplusKcal(g.dailySurplusKcal ?? DEFAULT_GOALS.dailySurplusKcal ?? 250);
        setProteinGoal(g.proteinGoal ?? DEFAULT_GOALS.proteinGoal ?? 115);
        setFatGoal(g.fatGoal ?? DEFAULT_GOALS.fatGoal ?? 55);
        setBaseCarbs(g.baseCarbs ?? DEFAULT_GOALS.baseCarbs ?? 200);
        setWorkoutEatBackPct(
          g.workoutEatBackPct ?? DEFAULT_GOALS.workoutEatBackPct ?? 100,
        );
      }
    });
    if (focusSection === 'apple_health') {
      window.setTimeout(() => {
        appleHealthRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
  }, [open, focusSection]);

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

  const buildGoalsRecord = (overrideMode?: GoalMode) => ({
    key: 'default',
    fiberGoal: Math.max(1, Number(fiberGoal) || DEFAULT_GOALS.fiberGoal),
    sugarLimit: Math.max(1, Number(sugarLimit) || DEFAULT_GOALS.sugarLimit),
    carbsGoal: Math.max(1, Number(carbsGoal) || DEFAULT_GOALS.carbsGoal),
    waterGoal: Math.max(8, Number(waterGoal) || DEFAULT_GOALS.waterGoal),
    weightUnit,
    goalMode: overrideMode ?? goalMode,
    baseCalories: Math.max(800, Number(baseCalories) || 1800),
    dailySurplusKcal: Math.max(0, Number(dailySurplusKcal) || 0),
    proteinGoal: Math.max(20, Number(proteinGoal) || 115),
    fatGoal: Math.max(15, Number(fatGoal) || 55),
    baseCarbs: Math.max(20, Number(baseCarbs) || 200),
    workoutEatBackPct: Math.min(100, Math.max(50, Number(workoutEatBackPct) || 100)),
  });

  const handleSwitchGoalMode = async (nextMode: GoalMode) => {
    setGoalMode(nextMode);
    await db.userGoals.put(buildGoalsRecord(nextMode));
    onNotify(
      nextMode === 'muscle_gain'
        ? 'Switched to Build Muscle (Fuel Mode)'
        : 'Switched to Gut & Maintain Mode',
    );
  };

  const handleSaveGoals = async () => {
    await db.userGoals.put(buildGoalsRecord());
    onNotify('Goals & training settings saved');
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

  const handleGenerateSyncCode = () => {
    const code = generateSyncCode();
    setSyncConfig((prev) => ({ ...prev, syncCode: code }));
    setShowSyncCode(true);
    setSyncStatus(null);
  };

  const handleCopySyncCode = async () => {
    if (!syncConfig.syncCode.trim()) return;
    try {
      await navigator.clipboard.writeText(syncConfig.syncCode.trim());
      onNotify('Sync Code copied to clipboard');
    } catch {
      onNotify('Could not copy automatically — reveal and copy manually.');
    }
  };

  const handleSyncNow = async () => {
    setSyncBusy(true);
    setSyncStatus(null);
    try {
      const res = await syncNow({
        syncCode: syncConfig.syncCode,
        serverUrl: syncConfig.serverUrl,
      });
      const updated = getSyncConfig();
      setSyncConfig(updated);
      setServerReady(true);
      const msg = res.mergedRemote
        ? 'Synced & merged with cloud vault'
        : 'Encrypted backup uploaded to cloud vault';
      setSyncStatus({ ok: true, msg });
      onNotify(msg);
    } catch (err) {
      setSyncStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Sync failed.',
      });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleDisconnectSync = () => {
    clearSyncConfig();
    setSyncConfig(getSyncConfig());
    setSyncStatus({ ok: true, msg: 'Disconnected from this device (local logs kept).' });
  };

  const handleDeleteCloudVault = async () => {
    if (
      !window.confirm(
        'Delete the encrypted copy stored on Cloudflare? Your local device logs will stay intact.',
      )
    ) {
      return;
    }
    setSyncBusy(true);
    setSyncStatus(null);
    try {
      await deleteCloudVault();
      saveSyncConfig({ ...syncConfig, enabled: false, lastSyncedAt: null });
      setSyncConfig(getSyncConfig());
      setSyncStatus({ ok: true, msg: 'Cloud vault deleted.' });
      onNotify('Encrypted cloud copy deleted');
    } catch (err) {
      setSyncStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Could not delete cloud copy.',
      });
    } finally {
      setSyncBusy(false);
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
          {/* Account & Automatic Sync */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Account &amp; Automatic Sync
              </h3>
            </div>

            {authSession ? (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 space-y-0.5">
                  <p className="text-sm font-bold text-teal-950">
                    {authSession.user.name}
                  </p>
                  <p className="text-xs text-teal-800">{authSession.user.email}</p>
                  <p className="text-[11px] text-teal-700 pt-0.5">
                    {authSession.lastSyncedAt
                      ? `Last synced: ${new Date(authSession.lastSyncedAt).toLocaleString()}`
                      : 'Auto-syncs whenever you log food, pills, water, or BMs'}
                  </p>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearLocalOnLogout}
                    onChange={(e) => setClearLocalOnLogout(e.target.checked)}
                    className="w-4 h-4 rounded text-teal-700"
                  />
                  Clear this device&apos;s local cache on sign out (recommended on shared computers)
                </label>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={accountBusy}
                    onClick={async () => {
                      setAccountBusy(true);
                      try {
                        await syncAccountNow();
                        setAuthSession(getAuthSession());
                        onNotify('Account synced across devices');
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'Sync failed');
                      } finally {
                        setAccountBusy(false);
                      }
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {accountBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Sync Now
                  </button>
                  <button
                    type="button"
                    disabled={accountBusy}
                    onClick={async () => {
                      setAccountBusy(true);
                      try {
                        await logoutAccount(clearLocalOnLogout);
                        setAuthSession(null);
                        onNotify('Signed out');
                        onSignedOut?.();
                      } finally {
                        setAccountBusy(false);
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 leading-relaxed">
                  You&apos;re currently using <strong>Offline / Guest mode</strong> on this
                  device. Sign in or create a free account so your data follows you
                  automatically across your phone and computer.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.()}
                  className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <LogIn className="w-4 h-4" />
                  Sign In / Create Account
                </button>
              </div>
            )}
          </section>

          {/* Goal & Training Mode */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Dumbbell className="w-4 h-4 text-teal-700" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Goal &amp; Training Mode
                </h3>
                <p className="text-[11px] text-slate-500">
                  Switch instantly without losing any logs
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => void handleSwitchGoalMode('gut_maintain')}
                className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors ${
                  goalMode === 'gut_maintain'
                    ? 'bg-white text-teal-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Gut &amp; Maintain
              </button>
              <button
                type="button"
                onClick={() => void handleSwitchGoalMode('muscle_gain')}
                className={`py-2 px-2 rounded-lg text-xs font-bold transition-colors ${
                  goalMode === 'muscle_gain'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Build Muscle (Fuel)
              </button>
            </div>

            {goalMode === 'muscle_gain' ? (
              <div className="space-y-3 pt-1">
                <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 leading-relaxed">
                  Flips Calories, Protein, Carbs &amp; Fat into <strong>&ldquo;hit at least&rdquo; fuel gauges</strong> that reward meeting targets instead of warning when slightly over. Fiber &amp; Water stay minimums; Sugar stays a soft limit.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Base Maintenance (kcal)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={baseCalories}
                      onChange={(e) => setBaseCalories(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Daily Lean Surplus (+kcal)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={dailySurplusKcal}
                      onChange={(e) => setDailySurplusKcal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Protein Floor (g)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={proteinGoal}
                      onChange={(e) => setProteinGoal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Fat Minimum (g)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={fatGoal}
                      onChange={(e) => setFatGoal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Base Carbs (g) — workout kcal adds carbs automatically
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={baseCarbs}
                      onChange={(e) => setBaseCarbs(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                    />
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      Workout Eat-Back %
                    </span>
                    <span className="font-extrabold text-teal-800">
                      {workoutEatBackPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    step={5}
                    value={workoutEatBackPct}
                    onChange={(e) => setWorkoutEatBackPct(Number(e.target.value))}
                    className="w-full accent-teal-700"
                  />
                  <p className="text-[10px] text-slate-500">
                    Adds {workoutEatBackPct}% of Apple Watch workout active calories to
                    that day&apos;s Calorie &amp; Carb fuel targets (keeping protein steady).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveGoals()}
                  className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
                >
                  Save Fuel Targets
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Standard gut &amp; macro tracking mode. Switch to{' '}
                <strong>Build Muscle (Fuel)</strong> for dynamic workout fueling targets.
              </p>
            )}
          </section>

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

          {/* Cloud Sync (Phone <-> Desktop, E2E Encrypted) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Cloud Sync (Phone ↔ Desktop)
                </h3>
              </div>
              {syncConfig.enabled && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Active
                </span>
              )}
            </div>

            {serverReady === false && !syncConfig.serverUrl.trim() && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">
                This host doesn&apos;t have the Cloudflare sync API active yet. Deploy to
                your Cloudflare domain (or enter your Worker URL below) to link phone and
                desktop automatically.
              </p>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Sync Code / Passphrase (same on phone &amp; computer)
              </label>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showSyncCode ? 'text' : 'password'}
                    value={syncConfig.syncCode}
                    onChange={(e) =>
                      setSyncConfig((prev) => ({ ...prev, syncCode: e.target.value }))
                    }
                    placeholder="gut-xxxx-xxxx-xxxx"
                    className="w-full pl-3 pr-9 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSyncCode((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showSyncCode ? 'Hide sync code' : 'Show sync code'}
                  >
                    {showSyncCode ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateSyncCode}
                  className="px-2.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold shrink-0"
                >
                  New
                </button>
                <button
                  type="button"
                  disabled={!syncConfig.syncCode.trim()}
                  onClick={() => void handleCopySyncCode()}
                  className="p-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 disabled:opacity-40 shrink-0"
                  aria-label="Copy sync code"
                >
                  <Copy className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowSyncServer((v) => !v)}
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                {showSyncServer ? 'Hide' : 'Custom'} Sync Server URL (optional)
              </button>
              {showSyncServer && (
                <input
                  type="url"
                  value={syncConfig.serverUrl}
                  onChange={(e) =>
                    setSyncConfig((prev) => ({ ...prev, serverUrl: e.target.value }))
                  }
                  placeholder="Blank = same Cloudflare domain"
                  className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              )}
            </div>

            {syncConfig.lastSyncedAt && (
              <p className="text-[11px] text-slate-500">
                Last synced: {new Date(syncConfig.lastSyncedAt).toLocaleString()}
              </p>
            )}

            {syncStatus && (
              <div
                className={`p-2.5 rounded-xl text-xs font-medium flex items-start gap-2 ${
                  syncStatus.ok
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {syncStatus.ok && (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{syncStatus.msg}</span>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={syncBusy || syncConfig.syncCode.trim().length < 8}
                onClick={() => void handleSyncNow()}
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {syncBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                {syncConfig.enabled ? 'Sync Now' : 'Enable & Sync Now'}
              </button>
              {syncConfig.enabled && (
                <button
                  type="button"
                  onClick={handleDisconnectSync}
                  className="px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Disconnect
                </button>
              )}
            </div>

            {syncConfig.enabled && (
              <button
                type="button"
                disabled={syncBusy}
                onClick={() => void handleDeleteCloudVault()}
                className="text-[11px] font-semibold text-red-600 hover:underline"
              >
                Delete encrypted cloud copy
              </button>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2 text-xs text-slate-600 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <p>
                Your health data is encrypted with <strong>AES-GCM</strong> in your
                browser before leaving your device. Cloudflare only stores encrypted
                ciphertext and cannot read your logs.
              </p>
            </div>
          </section>

          {/* Apple Health Import */}
          <div ref={appleHealthRef}>
            <AppleHealthImportCard onNotify={onNotify} />
          </div>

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
