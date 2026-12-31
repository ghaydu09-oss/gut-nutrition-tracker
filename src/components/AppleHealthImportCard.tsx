import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileJson,
  FileUp,
  Globe,
  Loader2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { getLocalDateStr } from '../utils/dateUtils';
import {
  APPLE_HEALTH_SYNC_EVENT,
  formatDaySummary,
  getLastAppleHealthSyncLog,
  getSyncAppleHealthWater,
  importAppleHealthText,
  parseAppleHealthXmlFile,
  recordAppleHealthSyncLog,
  setSyncAppleHealthWater,
  upsertAppleHealthDays,
  type AppleHealthSyncLog,
  type XmlParseProgress,
  type XmlParseResult,
} from '../services/appleHealth';

interface AppleHealthImportCardProps {
  onNotify: (msg: string) => void;
}

type MethodTab = 'setup' | 'xml';

function buildSampleJson(dateStr: string): string {
  return JSON.stringify(
    {
      date: dateStr,
      steps: 7420,
      workoutType: 'HIIT',
      workoutMinutes: 45,
      workoutCalories: 380,
      waterOz: 64,
      sleepHours: 7.2,
      weightLbs: 145.5,
    },
    null,
    2,
  );
}

const SAMPLE_CHECKLIST = [
  { label: 'Steps', key: 'steps', note: 'Daily count' },
  { label: 'Active Energy', key: 'workoutCalories', note: 'kcal (workout)' },
  { label: 'Water', key: 'waterOz', note: 'oz total' },
  { label: 'Weight', key: 'weightLbs', note: 'lbs' },
  { label: 'Sleep (Optional)', key: 'sleepHours', note: 'hours asleep' },
  { label: 'Workout (Optional)', key: 'workoutMinutes / workoutType', note: 'min + name' },
];

export function AppleHealthImportCard({ onNotify }: AppleHealthImportCardProps) {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const xmlInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<MethodTab>('setup');
  const [syncMethod, setSyncMethod] = useState<'pwa' | 'safari'>('pwa');
  const [syncWater, setSyncWater] = useState<boolean>(() => getSyncAppleHealthWater());
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSample, setCopiedSample] = useState(false);
  const [busy, setBusy] = useState(false);

  const [lastLog, setLastLog] = useState<AppleHealthSyncLog | null>(() =>
    getLastAppleHealthSyncLog(),
  );

  const [rangeDays, setRangeDays] = useState<30 | 60 | 90>(30);
  const [xmlProgress, setXmlProgress] = useState<XmlParseProgress | null>(null);
  const [xmlResult, setXmlResult] = useState<XmlParseResult | null>(null);
  const [xmlSavedMsg, setXmlSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onSyncEvent = () => setLastLog(getLastAppleHealthSyncLog());
    window.addEventListener(APPLE_HEALTH_SYNC_EVENT, onSyncEvent);
    return () => window.removeEventListener(APPLE_HEALTH_SYNC_EVENT, onSyncEvent);
  }, []);

  const shortcutBaseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}#health-import=`
      : 'https://health.littlebithoney.com/#health-import=';

  const sampleJsonText = buildSampleJson(getLocalDateStr());

  const handleToggleSyncWater = (next: boolean) => {
    setSyncWater(next);
    setSyncAppleHealthWater(next);
    onNotify(
      next
        ? 'Apple Health water will sync into your Daily Water Goal'
        : 'Apple Health water will be stored without updating Daily Water Goal',
    );
  };

  const handleCopyBaseUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortcutBaseUrl);
      setCopiedUrl(true);
      onNotify('Copied Shortcut Base URL');
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      onNotify('Could not copy URL — select and copy it manually.');
    }
  };

  const handleCopySampleJson = async () => {
    try {
      await navigator.clipboard.writeText(sampleJsonText);
      setCopiedSample(true);
      onNotify('Copied Sample JSON to clipboard');
      window.setTimeout(() => setCopiedSample(false), 2000);
    } catch {
      onNotify('Could not copy automatically — select the JSON below.');
    }
  };

  const handleRunTestSync = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await importAppleHealthText(sampleJsonText, 'Test Sync', {
        syncWater,
      });
      setLastLog(getLastAppleHealthSyncLog());
      onNotify(res.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Test sync failed.');
      setLastLog(getLastAppleHealthSyncLog());
    } finally {
      setBusy(false);
    }
  };

  const handleJsonFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const text = await file.text();
      const res = await importAppleHealthText(text, 'JSON File', { syncWater });
      setLastLog(getLastAppleHealthSyncLog());
      onNotify(res.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse JSON file.');
      setLastLog(getLastAppleHealthSyncLog());
    } finally {
      setBusy(false);
    }
  };

  const handleXmlFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.zip')) {
      setErrorMsg(
        'Please unzip export.zip on your phone or computer first, then select export.xml inside the apple_health_export folder.',
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setXmlResult(null);
    setXmlSavedMsg(null);
    setXmlProgress({
      percent: 0,
      matchedRecords: 0,
      bytesRead: 0,
      totalBytes: file.size || 1,
    });

    try {
      const parsed = await parseAppleHealthXmlFile(file, rangeDays, (p) => {
        setXmlProgress(p);
      });
      setXmlResult(parsed);
      if (parsed.daysFound === 0) {
        setErrorMsg(
          `No Steps, Workouts, Water, Sleep, or Weight records found in the last ${rangeDays} days.`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse export.xml.';
      setErrorMsg(msg);
      recordAppleHealthSyncLog({
        timestamp: Date.now(),
        channel: 'XML',
        ok: false,
        error: msg,
      });
      setLastLog(getLastAppleHealthSyncLog());
    } finally {
      setBusy(false);
    }
  };

  const handleSaveXmlResult = async () => {
    if (!xmlResult || xmlResult.days.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await upsertAppleHealthDays(xmlResult.days, 'xml_export', {
        syncWater,
      });
      recordAppleHealthSyncLog({
        timestamp: Date.now(),
        channel: 'XML',
        ok: true,
        parsedSummary: res.latestDay
          ? `${res.daysImported} days (latest: ${formatDaySummary(res.latestDay)})`
          : res.summaryText,
        parsedDay: res.latestDay ?? undefined,
      });
      setLastLog(getLastAppleHealthSyncLog());
      setXmlSavedMsg(res.summaryText);
      onNotify(res.summaryText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save imported days.';
      setErrorMsg(msg);
      recordAppleHealthSyncLog({
        timestamp: Date.now(),
        channel: 'XML',
        ok: false,
        error: msg,
      });
      setLastLog(getLastAppleHealthSyncLog());
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-rose-600 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Apple Health &amp; Watch Sync
            </h3>
            <p className="text-[11px] text-slate-500">
              100% on-device — Steps, Workouts, Water, Sleep &amp; Weight
            </p>
          </div>
        </div>
      </div>

      {/* Water Sync Toggle */}
      <label className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
        <span className="text-xs font-medium text-slate-700 leading-snug">
          Sync Apple Health Water into Daily Water Goal
          <span className="block text-[10px] text-slate-500 font-normal">
            Adds only the difference above manual logs so re-syncing never double-counts.
          </span>
        </span>
        <input
          type="checkbox"
          checked={syncWater}
          onChange={(e) => handleToggleSyncWater(e.target.checked)}
          className="w-4 h-4 accent-teal-700 shrink-0"
        />
      </label>

      {/* Primary Tabs */}
      <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
        <button
          type="button"
          onClick={() => {
            setTab('setup');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'setup'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-800'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          3-Step Setup
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('xml');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'xml'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-800'
          }`}
        >
          <FileUp className="w-3.5 h-3.5" />
          export.xml Upload
        </button>
      </div>

      {tab === 'setup' ? (
        <div className="space-y-3">
          {/* STEP 1 */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-teal-700 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                1
              </span>
              Choose Your Sync Method
            </p>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setSyncMethod('pwa')}
                className={`p-2 rounded-xl border text-left transition-colors ${
                  syncMethod === 'pwa'
                    ? 'bg-teal-50 border-teal-400 text-teal-950'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <p className="text-[11px] font-bold flex items-center gap-1">
                  <ClipboardCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  Home Screen App
                </p>
                <p className="text-[10px] text-teal-700 font-semibold">
                  Recommended (iPhone)
                </p>
              </button>
              <button
                type="button"
                onClick={() => setSyncMethod('safari')}
                className={`p-2 rounded-xl border text-left transition-colors ${
                  syncMethod === 'safari'
                    ? 'bg-teal-50 border-teal-400 text-teal-950'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                <p className="text-[11px] font-bold flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  Safari Browser
                </p>
                <p className="text-[10px] text-slate-500">Direct URL hash</p>
              </button>
            </div>

            {syncMethod === 'pwa' ? (
              <p className="text-[11px] text-slate-600 leading-relaxed">
                On iPhone, Shortcut <strong>&ldquo;Open URL&rdquo;</strong> opens Safari
                instead of your installed Home Screen app. Instead, end your Shortcut
                with <strong>Copy to Clipboard</strong>, open this app from your Home
                Screen, and tap <strong>Sync Now</strong> on the Today tab.
              </p>
            ) : (
              <div className="space-y-1.5">
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  If you only use this tracker in Safari, append URL-encoded or Base64
                  JSON after this base URL:
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={shortcutBaseUrl}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyBaseUrl()}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 shrink-0"
                    aria-label="Copy Shortcut Base URL"
                  >
                    {copiedUrl ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 2 */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-teal-700 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                  2
                </span>
                Copy Exact Shortcut Settings
              </p>
              <button
                type="button"
                onClick={() => void handleCopySampleJson()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-slate-300 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
              >
                {copiedSample ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copy Sample JSON
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1">
              {SAMPLE_CHECKLIST.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-2 py-1 rounded-lg bg-white border border-slate-100 text-[11px]"
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    {item.label}
                  </span>
                  <code className="font-mono text-[10px] text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                    {item.key}
                  </code>
                </div>
              ))}
            </div>

            <pre className="p-2 rounded-lg bg-slate-900 text-slate-100 overflow-x-auto text-[10px] leading-relaxed">
              {sampleJsonText}
            </pre>
          </div>

          {/* STEP 3 */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-teal-700 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                3
              </span>
              Verify Sync (Built-In Diagnostics)
            </p>

            <input
              ref={jsonInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleJsonFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunTestSync()}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Run Test Sync
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => jsonInputRef.current?.click()}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold disabled:opacity-50"
              >
                <FileJson className="w-3.5 h-3.5" />
                Import JSON File
              </button>
            </div>

            {/* Last Sync Status & Debug Log */}
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 space-y-1 text-[11px]">
              <p className="font-bold text-slate-700">Last Sync Status &amp; Debug Log</p>
              {lastLog ? (
                <div className="space-y-0.5 text-slate-600">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        lastLog.ok ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {lastLog.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {lastLog.ok ? 'Success' : 'Failed'} · {lastLog.channel}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {new Date(lastLog.timestamp).toLocaleString()}
                    </span>
                  </div>
                  {lastLog.ok && lastLog.parsedSummary && (
                    <p className="text-[11px] text-slate-700">
                      <strong>Parsed:</strong> {lastLog.parsedSummary}
                    </p>
                  )}
                  {!lastLog.ok && lastLog.error && (
                    <p className="text-[11px] text-red-600 break-words">
                      <strong>Error:</strong> {lastLog.error}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  No sync attempts recorded yet. Tap &ldquo;Run Test Sync&rdquo; or use
                  &ldquo;Sync Now&rdquo; on Today.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            In iPhone <strong>Health</strong>, tap your profile &rarr;{' '}
            <strong>Export All Health Data</strong>. Unzip{' '}
            <code className="font-mono text-[11px]">export.zip</code> and select{' '}
            <code className="font-mono text-[11px]">export.xml</code>. Streams in 2 MB
            slices to import Steps, Workouts, Water, Sleep &amp; Weight safely.
          </p>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              History Window
            </span>
            <div className="flex bg-slate-100 rounded-lg p-0.5">
              {([30, 60, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRangeDays(d);
                    setXmlResult(null);
                    setXmlProgress(null);
                    setXmlSavedMsg(null);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    rangeDays === d
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <input
            ref={xmlInputRef}
            type="file"
            accept=".xml,text/xml,application/xml,.zip"
            className="hidden"
            onChange={(e) => {
              void handleXmlFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => xmlInputRef.current?.click()}
            className="w-full py-2.5 px-3 rounded-xl border border-dashed border-teal-400 bg-teal-50/50 hover:bg-teal-50 text-teal-800 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy && xmlProgress ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileUp className="w-4 h-4" />
            )}
            Choose export.xml (Last {rangeDays} Days)
          </button>

          {xmlProgress && (
            <div className="space-y-1">
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all duration-150"
                  style={{ width: `${xmlProgress.percent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 flex justify-between">
                <span>{xmlProgress.percent}% read</span>
                <span>{xmlProgress.matchedRecords.toLocaleString()} records matched</span>
              </p>
            </div>
          )}

          {xmlResult && xmlResult.daysFound > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                <div>
                  <span className="text-slate-500">Days found:</span>{' '}
                  <strong>{xmlResult.daysFound}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Workout days:</span>{' '}
                  <strong>{xmlResult.workoutDays}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Avg steps:</span>{' '}
                  <strong>
                    {xmlResult.avgSteps !== null
                      ? xmlResult.avgSteps.toLocaleString()
                      : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Avg sleep:</span>{' '}
                  <strong>
                    {xmlResult.avgSleepHours !== null
                      ? `${xmlResult.avgSleepHours}h`
                      : '—'}
                  </strong>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">Water / Weight days:</span>{' '}
                  <strong>
                    {xmlResult.waterDays} / {xmlResult.weightDays}
                  </strong>
                </div>
              </div>

              {xmlSavedMsg ? (
                <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{xmlSavedMsg}</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveXmlResult()}
                  className="w-full py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  Save {xmlResult.daysFound} Imported Days
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
          {errorMsg}
        </div>
      )}
    </section>
  );
}
