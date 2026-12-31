import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
  FileUp,
  Loader2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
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

const SIMPLE_TEMPLATE = `steps: 
calories: 
water: 
weight: `;

const SIMPLE_TEST_PAYLOAD = `steps: 7,420
workout: HIIT
minutes: 45
calories: 380 kcal
water: 64 fl oz
sleep: 7.2
weight: 145.5 lb`;

export function AppleHealthImportCard({ onNotify }: AppleHealthImportCardProps) {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const xmlInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<MethodTab>('setup');
  const [syncWater, setSyncWater] = useState<boolean>(() => getSyncAppleHealthWater());
  const [copiedTemplate, setCopiedTemplate] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [showAutomateTip, setShowAutomateTip] = useState(false);
  const [busy, setBusy] = useState(false);

  const [lastLog, setLastLog] = useState<AppleHealthSyncLog | null>(() =>
    getLastAppleHealthSyncLog(),
  );

  const [rangeDays, setRangeDays] = useState<30 | 60 | 90 | 180 | 365>(30);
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

  const handleToggleSyncWater = (next: boolean) => {
    setSyncWater(next);
    setSyncAppleHealthWater(next);
    onNotify(
      next
        ? 'Apple Health water will sync into your Daily Water Goal'
        : 'Apple Health water will be stored without updating Daily Water Goal',
    );
  };

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(SIMPLE_TEMPLATE);
      setCopiedTemplate(true);
      onNotify('Copied simple template to clipboard');
      window.setTimeout(() => setCopiedTemplate(false), 2000);
    } catch {
      onNotify('Could not copy automatically — select the template lines below.');
    }
  };

  const handleCopyBaseUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortcutBaseUrl);
      setCopiedUrl(true);
      onNotify('Copied Safari URL');
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      onNotify('Could not copy URL — select and copy it manually.');
    }
  };

  const handleRunTestSync = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await importAppleHealthText(SIMPLE_TEST_PAYLOAD, 'Test Sync', {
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
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse file.');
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
              100% on-device — no coding or JSON required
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
          iPhone Shortcut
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
          {/* 1-TAP INSTALL CARD */}
          <div className="p-3.5 rounded-xl border border-teal-300 bg-teal-50/70 space-y-2.5">
            <div>
              <p className="text-xs font-extrabold text-teal-950">
                Ready-Made Apple-Signed Shortcut
              </p>
              <p className="text-[11px] text-teal-800 leading-snug mt-0.5">
                Reads today&apos;s Steps, Active Energy, Water &amp; latest Weight, then
                copies them straight to your clipboard.
              </p>
            </div>

            <a
              href={`${import.meta.env.BASE_URL}Sync-Health.shortcut`}
              download="Sync-Health.shortcut"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              Install iPhone Shortcut (1-Tap)
            </a>

            <ol className="space-y-1 text-[11px] text-teal-950 list-decimal list-inside leading-snug">
              <li>
                Tap <strong>Install iPhone Shortcut (1-Tap)</strong> on your iPhone
                &rarr; tap <strong>Add Shortcut</strong>.
              </li>
              <li>
                Run <strong>Sync Health</strong> once and tap <strong>Allow</strong> for
                Apple Health.
              </li>
              <li>
                Open this app and tap <strong>Sync Now</strong> on the{' '}
                <strong>Today</strong> tab.
              </li>
            </ol>
          </div>

          {/* Collapsible Automate Daily Tip */}
          <button
            type="button"
            onClick={() => setShowAutomateTip((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/70"
          >
            <span>How to automate Sync-Health daily (30 sec)</span>
            {showAutomateTip ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>
          {showAutomateTip && (
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 text-[11px] text-slate-700 space-y-1.5 leading-relaxed">
              <ol className="list-decimal list-inside space-y-1">
                <li>
                  Open <strong>Shortcuts</strong> &rarr; tap the{' '}
                  <strong>Automation</strong> tab &rarr; tap <strong>+</strong>.
                </li>
                <li>
                  Pick <strong>Time of Day</strong> (e.g., 8:30 PM) or{' '}
                  <strong>Apple Watch Workout Ends</strong>.
                </li>
                <li>
                  Choose <strong>Run Immediately</strong> &rarr; add action{' '}
                  <strong>Run Shortcut</strong> &rarr; pick <strong>Sync-Health</strong>.
                </li>
              </ol>
              <p className="text-[10px] text-amber-900 pt-0.5">
                <strong>Note:</strong> <code>Sync-Health</code> pulls{' '}
                <strong>today&apos;s</strong> totals. To backfill any missed days or past
                months (up to 1 year), use the <strong>export.xml Upload</strong> tab.
              </p>
            </div>
          )}

          {/* Collapsible manual fallback */}
          <button
            type="button"
            onClick={() => setShowManualSteps((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span>Or build it manually in Shortcuts (6 steps)</span>
            {showManualSteps ? (
              <ChevronUp className="w-4 h-4 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" />
            )}
          </button>

          {showManualSteps && (
            <div className="space-y-3">
              {/* STEP 1: Tap-by-Tap */}
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-teal-700 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                    1
                  </span>
                  Build the Shortcut on iPhone (2 Minutes)
                </p>
                <ol className="space-y-1.5 text-[11px] text-slate-700 list-decimal list-inside leading-relaxed">
                  <li>
                    Open Apple&apos;s <strong>Shortcuts</strong> app &rarr; tap{' '}
                    <strong>+</strong> &rarr; name it <strong>Sync Health</strong>.
                  </li>
                  <li>
                    Tap <strong>Add Action</strong> &rarr; search{' '}
                    <strong>Find Health Samples</strong> &rarr; set Type to{' '}
                    <strong>Steps</strong> &rarr; tap <strong>Add Filter</strong> &rarr;{' '}
                    <strong>Start Date</strong> <strong>is today</strong>.
                  </li>
                  <li>
                    Add action <strong>Calculate Statistics</strong> &rarr; set to{' '}
                    <strong>Sum</strong> of <strong>Health Samples</strong>.
                  </li>
                  <li>
                    <em>Optional:</em> Repeat steps 2&ndash;3 for{' '}
                    <strong>Active Energy</strong> (Sum), <strong>Water</strong> (Sum),
                    or <strong>Weight</strong> (Sort: Start Date, Latest First, Limit 1).
                  </li>
                  <li>
                    Add action <strong>Text</strong> &rarr; paste the 4-line template
                    from Step 2 below, then tap right after each colon (<code>:</code>)
                    and pick its matching result variable.
                  </li>
                  <li>
                    Add action <strong>Copy to Clipboard</strong> (set to copy{' '}
                    <strong>Text</strong>).
                  </li>
                </ol>
                <p className="text-[10px] text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-2 leading-snug">
                  <strong>No stress on formatting:</strong> Today&apos;s date is added
                  automatically, blank lines are ignored, and units like{' '}
                  <code>kcal</code>, <code>mL</code>, <code>fl oz</code>, or{' '}
                  <code>kg</code> convert automatically.
                </p>
              </div>

              {/* STEP 2: Simple 4-Line Template */}
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-teal-700 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
                      2
                    </span>
                    Copy the Simple Template
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCopyTemplate()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[10px] font-bold"
                  >
                    {copiedTemplate ? (
                      <>
                        <Check className="w-3 h-3" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy Simple Template
                      </>
                    )}
                  </button>
                </div>

                <pre className="p-2.5 rounded-lg bg-slate-900 text-emerald-200 overflow-x-auto text-xs leading-relaxed font-mono">
{`steps: 
calories: 
water: 
weight: `}
                </pre>
                <p className="text-[10px] text-slate-500">
                  You can also add optional lines like <code>sleep: 7.2</code>,{' '}
                  <code>workout: CrossFit</code>, or <code>minutes: 45</code>.
                </p>

                {/* Advanced collapsible */}
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 pt-0.5"
                >
                  {showAdvanced ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  Advanced: Safari #health-import= URL &amp; JSON keys
                </button>
                {showAdvanced && (
                  <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2 text-[10px] text-slate-600">
                    <p>
                      Only needed if you use Safari instead of the Home Screen app.
                      Append URL-encoded JSON or Base64 after this URL:
                    </p>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={shortcutBaseUrl}
                        className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[10px] text-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyBaseUrl()}
                        className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 shrink-0"
                        aria-label="Copy Safari URL"
                      >
                        {copiedUrl ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <p>
                      JSON keys:{' '}
                      <code>
                        date, steps, workoutCalories, workoutMinutes, workoutType,
                        waterOz, sleepHours, weightLbs
                      </code>
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: Test & Daily Routine */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
            <p className="text-xs font-bold text-slate-900">
              Test &amp; Sync Diagnostics
            </p>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Every day: run <strong>Sync Health</strong> on iPhone &rarr; open this app
              &rarr; tap <strong>Sync Now</strong> at the top of <strong>Today</strong>.
            </p>

            <input
              ref={jsonInputRef}
              type="file"
              accept="application/json,.json,.txt"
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
                Import File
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              History Window
            </span>
            <div className="flex bg-slate-100 rounded-lg p-0.5">
              {([30, 60, 90, 180, 365] as const).map((d) => (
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
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    rangeDays === d
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {d === 365 ? '1y' : `${d}d`}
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
            Choose export.xml ({rangeDays === 365 ? 'Last 1 Year' : `Last ${rangeDays} Days`})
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
