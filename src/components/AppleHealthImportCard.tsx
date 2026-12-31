import { useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  FileJson,
  FileUp,
  Info,
  Loader2,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { getLocalDateStr } from '../utils/dateUtils';
import {
  getSyncAppleHealthWater,
  parseAppleHealthPayload,
  parseAppleHealthXmlFile,
  setSyncAppleHealthWater,
  upsertAppleHealthDays,
  type XmlParseProgress,
  type XmlParseResult,
} from '../services/appleHealth';

interface AppleHealthImportCardProps {
  onNotify: (msg: string) => void;
}

type MethodTab = 'shortcut' | 'xml';

const SAMPLE_SHORTCUT_JSON = (dateStr: string) =>
  JSON.stringify({
    date: dateStr,
    waterOz: 64,
    steps: 7420,
    sleepHours: 7.2,
    weightLbs: 145.5,
  });

export function AppleHealthImportCard({ onNotify }: AppleHealthImportCardProps) {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const xmlInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<MethodTab>('shortcut');
  const [syncWater, setSyncWater] = useState<boolean>(() => getSyncAppleHealthWater());
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showExample, setShowExample] = useState(false);
  const [busy, setBusy] = useState(false);

  const [rangeDays, setRangeDays] = useState<30 | 60 | 90>(30);
  const [xmlProgress, setXmlProgress] = useState<XmlParseProgress | null>(null);
  const [xmlResult, setXmlResult] = useState<XmlParseResult | null>(null);
  const [xmlSavedMsg, setXmlSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const handleTestShortcut = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const samplePayload = SAMPLE_SHORTCUT_JSON(getLocalDateStr());
      const days = parseAppleHealthPayload(encodeURIComponent(samplePayload));
      const res = await upsertAppleHealthDays(days, 'shortcut', { syncWater });
      onNotify(res.summaryText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test import failed.';
      setErrorMsg(msg);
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
      const days = parseAppleHealthPayload(text);
      const res = await upsertAppleHealthDays(days, 'shortcut', { syncWater });
      onNotify(res.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse JSON file.');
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
          `No Steps, Water, Sleep, or Weight records found in the last ${rangeDays} days.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse export.xml.');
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
      setXmlSavedMsg(res.summaryText);
      onNotify(res.summaryText);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save imported days.');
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
              Apple Health Import (Optional)
            </h3>
            <p className="text-[11px] text-slate-500">
              100% on-device — sync Water, Steps, Sleep &amp; Weight locally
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

      {/* Method Tabs */}
      <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
        <button
          type="button"
          onClick={() => {
            setTab('shortcut');
            setErrorMsg(null);
          }}
          className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
            tab === 'shortcut'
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

      {tab === 'shortcut' ? (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            An iPhone Shortcut can read today&apos;s Apple Health totals and open this
            URL hash directly on your device — nothing is sent to any server.
          </p>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Shortcut Base URL
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={shortcutBaseUrl}
                className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700"
              />
              <button
                type="button"
                onClick={() => void handleCopyBaseUrl()}
                className="p-2 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0"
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
              onClick={() => void handleTestShortcut()}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              Test Shortcut Import
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => jsonInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold disabled:opacity-50"
            >
              <FileJson className="w-3.5 h-3.5" />
              JSON File Import
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowExample((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
          >
            <Info className="w-3.5 h-3.5" />
            {showExample ? 'Hide' : 'Show'} Shortcut JSON format
          </button>

          {showExample && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1.5">
              <p>
                Append URL-encoded JSON or Base64 JSON after{' '}
                <code className="font-mono text-slate-800">#health-import=</code>.
                Supports a single day or{' '}
                <code className="font-mono text-slate-800">{'{"days":[...]}'}</code>:
              </p>
              <pre className="p-2 rounded-lg bg-slate-900 text-slate-100 overflow-x-auto text-[10px] leading-relaxed">
{`{
  "date": "${getLocalDateStr()}",
  "waterOz": 64,
  "steps": 7420,
  "sleepHours": 7.2,
  "weightLbs": 145.5
}`}
              </pre>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            In iPhone <strong>Health</strong>, tap your profile &rarr;{' '}
            <strong>Export All Health Data</strong>. Unzip{' '}
            <code className="font-mono text-[11px]">export.zip</code> and select{' '}
            <code className="font-mono text-[11px]">export.xml</code>. Files are
            streamed in 2 MB slices so even large exports stay safe on mobile Safari.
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
                <div>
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
