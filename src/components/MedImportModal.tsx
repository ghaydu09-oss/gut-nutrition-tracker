import { useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Medication } from '../db/types';
import {
  extractTextFromFile,
  importSelectedMedications,
  parseMedicationListText,
  type ParsedMedicationDraft,
} from '../services/medImport';

type ImportTab = 'paste' | 'file';

interface MedImportModalProps {
  open: boolean;
  existingMeds: Medication[];
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function MedImportModal({
  open,
  existingMeds,
  onClose,
  onNotify,
}: MedImportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<ImportTab>('paste');
  const [pastedText, setPastedText] = useState('');
  const [drafts, setDrafts] = useState<ParsedMedicationDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const selectedCount = (drafts ?? []).filter(
    (d) => d.selected && d.name.trim(),
  ).length;

  const handleClose = () => {
    setError('');
    setDrafts(null);
    setPastedText('');
    onClose();
  };

  const handleParseText = () => {
    setError('');
    const parsed = parseMedicationListText(pastedText, existingMeds);
    if (parsed.length === 0) {
      setError('Could not find any medication lines. Put one pill or supplement per line.');
      return;
    }
    setDrafts(parsed);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const text = await extractTextFromFile(file);
      const parsed = parseMedicationListText(text, existingMeds);
      if (parsed.length === 0) {
        setError(
          `Extracted text from "${file.name}", but could not detect medication lines. Try copying the list into the Paste Text tab.`,
        );
        return;
      }
      setDrafts(parsed);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to read the uploaded file.',
      );
    } finally {
      setBusy(false);
    }
  };

  const updateDraft = (
    id: string,
    patch: Partial<ParsedMedicationDraft>,
  ) => {
    setDrafts((prev) =>
      prev ? prev.map((d) => (d.id === id ? { ...d, ...patch } : d)) : null,
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => (prev ? prev.filter((d) => d.id !== id) : null));
  };

  const addBlankRow = () => {
    setDrafts((prev) => [
      ...(prev ?? []),
      {
        id: `med-manual-${Date.now()}`,
        name: '',
        dosage: '',
        scheduleType: 'daily',
        notes: '',
        selected: true,
        isDuplicate: false,
      },
    ]);
  };

  const toggleAll = () => {
    if (!drafts) return;
    const allSelected = drafts.every((d) => d.selected);
    setDrafts(drafts.map((d) => ({ ...d, selected: !allSelected })));
  };

  const handleImport = async () => {
    if (!drafts || selectedCount === 0) return;
    setSaving(true);
    setError('');
    try {
      const added = await importSelectedMedications(drafts);
      onNotify(`Imported ${added} medication${added === 1 ? '' : 's'}`);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-lg bg-slate-50 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Import Pills &amp; Supplements
            </h2>
            <p className="text-xs text-slate-500">
              Paste a list or upload a Word (.docx) or PDF file
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close import modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {!drafts ? (
            <>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setTab('paste');
                    setError('');
                  }}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
                    tab === 'paste'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste Text
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('file');
                    setError('');
                  }}
                  className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
                    tab === 'file'
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Upload Word / PDF
                </button>
              </div>

              {tab === 'paste' && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Paste your medication list (one per line)
                  </label>
                  <textarea
                    rows={7}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder={`Magnesium Glycinate 400mg - daily at bedtime\nPsyllium Husk 5g daily with water\nMiralax 17g as needed for constipation\nVitamin D3 2000 IU`}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <button
                    type="button"
                    disabled={!pastedText.trim()}
                    onClick={handleParseText}
                    className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold disabled:opacity-40"
                  >
                    Parse List &amp; Review
                  </button>
                </div>
              )}

              {tab === 'file' && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Upload a medication list from your doctor or portal as a{' '}
                    <strong>PDF (.pdf)</strong>, <strong>Word (.docx)</strong>, or{' '}
                    <strong>text (.txt / .csv)</strong> file. You&apos;ll review and edit
                    every detected pill before importing.
                  </p>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      void handleFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                    className="w-full py-6 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 hover:bg-teal-50 text-teal-900 text-sm font-bold flex flex-col items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
                        Reading file locally...
                      </>
                    ) : (
                      <>
                        <Upload className="w-6 h-6 text-teal-700" />
                        Choose PDF, Word (.docx), or TXT
                      </>
                    )}
                  </button>
                  <p className="text-[11px] text-slate-500">
                    Note: Legacy binary <code>.doc</code> files aren&apos;t supported — save
                    as <code>.docx</code> or copy/paste into the Paste Text tab.
                  </p>
                </div>
              )}

              <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-start gap-2 text-xs text-slate-600 leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <p>
                  Parsed <strong>100% locally on your device</strong> — your medication
                  list never leaves your phone or computer.
                </p>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDrafts(null)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Back
                  </button>
                  <span className="text-xs font-bold text-slate-800">
                    Found {drafts.length} item{drafts.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    {drafts.every((d) => d.selected) ? 'Deselect all' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    onClick={addBlankRow}
                    className="px-2 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Row
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className={`rounded-2xl border p-3 space-y-2 transition-colors ${
                      d.selected
                        ? 'bg-white border-teal-300 shadow-sm'
                        : 'bg-slate-100/70 border-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={d.selected}
                        onChange={(e) =>
                          updateDraft(d.id, { selected: e.target.checked })
                        }
                        className="w-4 h-4 rounded text-teal-700 shrink-0"
                        aria-label={`Select ${d.name}`}
                      />
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) =>
                          updateDraft(d.id, { name: e.target.value })
                        }
                        placeholder="Medication name"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => removeDraft(d.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                        aria-label="Remove row"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {d.isDuplicate && (
                      <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                        Already in your Pills list (unchecked by default)
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={d.dosage}
                        onChange={(e) =>
                          updateDraft(d.id, { dosage: e.target.value })
                        }
                        placeholder="Dosage (e.g., 400mg)"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(d.id, {
                            scheduleType:
                              d.scheduleType === 'daily' ? 'as_needed' : 'daily',
                          })
                        }
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold border ${
                          d.scheduleType === 'daily'
                            ? 'bg-teal-50 border-teal-300 text-teal-800'
                            : 'bg-amber-50 border-amber-300 text-amber-800'
                        }`}
                      >
                        {d.scheduleType === 'daily' ? 'Daily' : 'As Needed'}
                      </button>
                    </div>

                    <input
                      type="text"
                      value={d.notes}
                      onChange={(e) =>
                        updateDraft(d.id, { notes: e.target.value })
                      }
                      placeholder="Notes / instructions (optional)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}
        </div>

        {/* Footer Import Button */}
        {drafts && (
          <div className="p-4 bg-white border-t border-slate-200">
            <button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={() => void handleImport()}
              className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              Import {selectedCount} Medication{selectedCount === 1 ? '' : 's'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
