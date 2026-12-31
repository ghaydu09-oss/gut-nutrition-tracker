import { useRef, useState } from 'react';
import {
  Apple,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  importWeightRecords,
  parseAppleHealthXmlStream,
  parseRenphoCsv,
  parseShortcutWeightText,
} from '../services/weightImport';

type ImportMode = 'renpho' | 'apple_health' | 'shortcut';

interface WeightImportModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function WeightImportModal({
  open,
  onClose,
  onNotify,
}: WeightImportModalProps) {
  const [mode, setMode] = useState<ImportMode>('renpho');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [shortcutText, setShortcutText] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const csvRef = useRef<HTMLInputElement>(null);
  const xmlRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const appOrigin =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname.replace(/\/$/, '')}`
      : 'https://ghaydu09-oss.github.io/gut-nutrition-tracker';

  const handleRenphoFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const text = await file.text();
      const parsed = parseRenphoCsv(text);
      const { added, skipped } = await importWeightRecords(parsed);
      const msg = `Imported ${added} Renpho weight record(s)${skipped ? ` (${skipped} duplicates skipped)` : ''}.`;
      setStatus({ ok: true, msg });
      onNotify(msg);
    } catch (err) {
      setStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to parse Renpho CSV.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAppleHealthXml = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setProgress(0);
    setStatus(null);
    try {
      const parsed = await parseAppleHealthXmlStream(file, setProgress);
      const { added, skipped } = await importWeightRecords(parsed);
      const msg = `Imported ${added} Apple Health weight record(s)${skipped ? ` (${skipped} duplicates skipped)` : ''}.`;
      setStatus({ ok: true, msg });
      onNotify(msg);
    } catch (err) {
      setStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to parse Apple Health XML.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleShortcutImport = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const parsed = parseShortcutWeightText(shortcutText);
      const { added, skipped } = await importWeightRecords(parsed);
      const msg = `Imported ${added} weight entry(ies)${skipped ? ` (${skipped} duplicates skipped)` : ''}.`;
      setStatus({ ok: true, msg });
      setShortcutText('');
      onNotify(msg);
    } catch (err) {
      setStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Could not parse weight text.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Import Weight</h2>
            <p className="text-xs text-slate-500">
              100% on-device · duplicates automatically skipped
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close weight import"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('renpho');
                setStatus(null);
              }}
              className={`py-2 px-1 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 ${
                mode === 'renpho'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Renpho CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('apple_health');
                setStatus(null);
              }}
              className={`py-2 px-1 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 ${
                mode === 'apple_health'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Apple className="w-3.5 h-3.5" />
              Apple Health
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('shortcut');
                setStatus(null);
              }}
              className={`py-2 px-1 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 ${
                mode === 'shortcut'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              1-Tap Shortcut
            </button>
          </div>

          {mode === 'renpho' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <p className="text-sm font-bold text-slate-900">
                Import from Renpho Scale App (Fastest Bulk Import)
              </p>
              <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-1 leading-relaxed">
                <li>Open the <strong>Renpho</strong> app on your iPhone.</li>
                <li>Go to <strong>Trends</strong> / History → tap the export/share icon → <strong>Export Data (CSV)</strong>.</li>
                <li>Save the CSV to Files, then upload it below.</li>
              </ol>
              <input
                ref={csvRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  void handleRenphoFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => csvRef.current?.click()}
                className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                Choose Renpho CSV File
              </button>
              <p className="text-[11px] text-slate-500">
                Supports both lb and kg exports and automatically imports body fat % if present.
              </p>
            </div>
          )}

          {mode === 'apple_health' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <p className="text-sm font-bold text-slate-900">
                Import from Apple Health (`export.xml`)
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                iOS web apps/PWAs aren&apos;t allowed by Apple to read HealthKit directly in the
                background. This tool streams your <code>export.xml</code> file in small 2 MB
                chunks strictly on-device so even huge exports work smoothly.
              </p>
              <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-1 leading-relaxed">
                <li>Open <strong>Apple Health</strong> → tap your profile picture.</li>
                <li>Tap <strong>Export All Health Data</strong> → save to Files.</li>
                <li>Tap the <code>.zip</code> file in Files to unzip, then pick <code>export.xml</code> below.</li>
              </ol>
              <input
                ref={xmlRef}
                type="file"
                accept=".xml,text/xml"
                className="hidden"
                onChange={(e) => {
                  void handleAppleHealthXml(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {busy ? (
                <div className="space-y-1.5 p-3 rounded-xl bg-teal-50 border border-teal-100">
                  <div className="flex items-center gap-2 text-xs font-semibold text-teal-900">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Scanning Apple Health XML locally... {progress}%
                  </div>
                  <div className="w-full h-2 rounded-full bg-teal-200 overflow-hidden">
                    <div
                      className="h-full bg-teal-700 transition-all"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => xmlRef.current?.click()}
                  className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  Select Apple Health export.xml
                </button>
              )}
            </div>
          )}

          {mode === 'shortcut' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <p className="text-sm font-bold text-slate-900">
                1-Tap Daily Sync via Apple Shortcuts
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Since Renpho already writes to Apple Health, create a tiny 3-step Shortcut
                on your iPhone to send today&apos;s (or recent) weights straight into this app:
              </p>
              <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-1 leading-relaxed">
                <li>In <strong>Shortcuts</strong>, add <strong>Find Health Samples</strong> (Type: Weight, Sort: Start Date newest first, Limit: 7).</li>
                <li>Format each item as <code>YYYY-MM-DD:145.2</code> (or copy the value).</li>
                <li>
                  Add <strong>Open URLs</strong> with{' '}
                  <code className="break-all bg-slate-100 px-1 rounded">
                    {appOrigin}/?weights=2026-12-31:145.2
                  </code>{' '}
                  to auto-log on open, or paste lines below:
                </li>
              </ol>

              <textarea
                rows={4}
                value={shortcutText}
                onChange={(e) => setShortcutText(e.target.value)}
                placeholder={'2026-12-30, 150.8\n2026-12-31, 150.5\n(or just: 150.5 lb)'}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                disabled={busy || !shortcutText.trim()}
                onClick={() => void handleShortcutImport()}
                className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-50"
              >
                Import Pasted Weights
              </button>
            </div>
          )}

          {status && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                status.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {status.ok && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{status.msg}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
