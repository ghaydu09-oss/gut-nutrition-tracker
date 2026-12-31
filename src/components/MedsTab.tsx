import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Pencil,
  Pill,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { db } from '../db/database';
import type { Medication, MedScheduleType } from '../db/types';
import { MedImportModal } from './MedImportModal';
import {
  formatDateTimeShort,
  getDateRangeStrings,
  getLocalDateStr,
  timestampForDateStr,
} from '../utils/dateUtils';

interface MedsTabProps {
  selectedDateStr: string;
  onNotify: (msg: string) => void;
}

export function MedsTab({ selectedDateStr, onNotify }: MedsTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('');
  const [scheduleType, setScheduleType] = useState<MedScheduleType>('daily');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [showInactive, setShowInactive] = useState(false);

  const meds = useLiveQuery(() => db.medications.toArray(), []) ?? [];
  const logs =
    useLiveQuery(
      () => db.medLogs.orderBy('timestamp').reverse().limit(50).toArray(),
      [],
    ) ?? [];

  const activeDaily = meds.filter((m) => m.active && m.scheduleType === 'daily');
  const activePrn = meds.filter((m) => m.active && m.scheduleType === 'as_needed');
  const inactive = meds.filter((m) => !m.active);

  const last7Dates = getDateRangeStrings(7, getLocalDateStr());
  const last7Set = new Set(last7Dates);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDosage('');
    setScheduleType('daily');
    setActive(true);
    setNotes('');
    setShowForm(false);
  };

  const openEdit = (med: Medication) => {
    setEditingId(med.id ?? null);
    setName(med.name);
    setDosage(med.dosage);
    setScheduleType(med.scheduleType);
    setActive(med.active);
    setNotes(med.notes ?? '');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveMed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const record: Medication = {
      ...(editingId ? { id: editingId } : {}),
      name: name.trim(),
      dosage: dosage.trim(),
      scheduleType,
      active,
      notes: notes.trim() || undefined,
    };
    if (editingId) {
      await db.medications.put(record);
      onNotify(`Updated ${record.name}`);
    } else {
      await db.medications.add(record);
      onNotify(`Added ${record.name}`);
    }
    resetForm();
  };

  const logDose = async (med: Medication) => {
    if (!med.id) return;
    const now = new Date();
    const ts =
      selectedDateStr === getLocalDateStr()
        ? Date.now()
        : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
    await db.medLogs.add({
      medId: med.id,
      medName: med.name,
      dosage: med.dosage,
      timestamp: ts,
      dateStr: selectedDateStr,
    });
    onNotify(`Logged ${med.name}`);
  };

  const toggleActive = async (med: Medication) => {
    if (!med.id) return;
    await db.medications.update(med.id, { active: !med.active });
    onNotify(med.active ? `Paused ${med.name}` : `Reactivated ${med.name}`);
  };

  const adherenceDays = (medId?: number) => {
    if (!medId) return 0;
    const days = new Set<string>();
    for (const l of logs) {
      if (l.medId === medId && last7Set.has(l.dateStr)) {
        days.add(l.dateStr);
      }
    }
    return days.size;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Pills &amp; Supplements</h2>
          <p className="text-xs text-slate-500">
            Prescriptions, vitamins, fiber, and gut remedies
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-teal-700" />
            Import
          </button>
          <button
            type="button"
            onClick={() => {
              if (showForm) resetForm();
              else setShowForm(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Close' : 'Add'}
          </button>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={(e) => void saveMed(e)}
          className="bg-white rounded-2xl border border-teal-200 shadow-sm p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900">
            {editingId ? 'Edit Item' : 'Add Medication or Supplement'}
          </h3>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Magnesium, Miralax"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Dosage
              </label>
              <input
                type="text"
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="400mg"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setScheduleType('daily')}
              className={`py-2.5 rounded-xl text-xs font-bold border ${
                scheduleType === 'daily'
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setScheduleType('as_needed')}
              className={`py-2.5 rounded-xl text-xs font-bold border ${
                scheduleType === 'as_needed'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              As Needed
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Take with food, evening, etc."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 rounded text-teal-700"
            />
            Active (show on Today checklist)
          </label>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              {editingId ? 'Save Changes' : 'Save Item'}
            </button>
          </div>
        </form>
      )}

      {/* Active Daily */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Daily ({activeDaily.length})
          </h3>
          <span className="text-[11px] text-slate-500">7-day adherence</span>
        </div>
        {activeDaily.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No daily items configured.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activeDaily.map((med) => {
              const days7 = adherenceDays(med.id);
              const pct = Math.round((days7 / 7) * 100);
              return (
                <li key={med.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {med.name}{' '}
                        {med.dosage && (
                          <span className="font-normal text-slate-500">
                            · {med.dosage}
                          </span>
                        )}
                      </p>
                      {med.notes && (
                        <p className="text-xs text-slate-500">{med.notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void logDose(med)}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-semibold flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Log
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(med)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="Edit"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                      {days7}/7 days ({pct}%)
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Active As Needed */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">
            As Needed ({activePrn.length})
          </h3>
        </div>
        {activePrn.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">
            No as-needed remedies configured (e.g., Miralax, stool softener).
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activePrn.map((med) => {
              const lastTaken = logs.find((l) => l.medId === med.id);
              return (
                <li key={med.id} className="p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {med.name}{' '}
                      {med.dosage && (
                        <span className="font-normal text-slate-500">
                          · {med.dosage}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500">
                      {lastTaken
                        ? `Last taken: ${formatDateTimeShort(lastTaken.timestamp)}`
                        : 'Not logged yet'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void logDose(med)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log Dose
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(med)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                      aria-label="Edit"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Inactive collapsible */}
      {inactive.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={() => setShowInactive((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-left"
          >
            <span className="text-sm font-semibold text-slate-600">
              Inactive / Paused ({inactive.length})
            </span>
            {showInactive ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>
          {showInactive && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {inactive.map((med) => (
                <li
                  key={med.id}
                  className="p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-600 truncate">
                      {med.name} {med.dosage && `· ${med.dosage}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void toggleActive(med)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                    >
                      Reactivate
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (med.id) {
                          void db.medications.delete(med.id);
                          onNotify(`Deleted ${med.name}`);
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      aria-label="Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* History */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <History className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Dose History ({logs.length})
          </h3>
        </div>
        {logs.length === 0 ? (
          <p className="p-5 text-center text-xs text-slate-500">
            No doses logged yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {logs.map((l) => (
              <li key={l.id} className="px-4 py-2.5 flex items-center gap-3">
                <Pill className="w-4 h-4 text-teal-600 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">
                    {l.medName}{' '}
                    {l.dosage && (
                      <span className="font-normal text-slate-500">· {l.dosage}</span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatDateTimeShort(l.timestamp)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (l.id) {
                      void db.medLogs.delete(l.id);
                      onNotify('Dose log removed');
                    }
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                  aria-label="Delete dose log"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <MedImportModal
        open={importOpen}
        existingMeds={meds}
        onClose={() => setImportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
