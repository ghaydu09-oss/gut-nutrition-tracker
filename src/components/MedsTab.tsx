import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Barcode,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Pencil,
  Pill,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import type {
  DraftFoodReview,
  Medication,
  MedScheduleType,
  SupplementNutrition,
} from '../db/types';
import {
  buildMedLogEntry,
  formatNutritionBadge,
  hasSupplementNutrition,
  MICRONUTRIENT_PRESETS,
  safeNum,
} from '../utils/supplementNutrition';
import {
  formatDateTimeShort,
  getDateRangeStrings,
  getLocalDateStr,
  timestampForDateStr,
} from '../utils/dateUtils';
import { MedImportModal } from './MedImportModal';
import { BarcodeScanner } from './BarcodeScanner';
import { LabelOcrScanner } from './LabelOcrScanner';
import { AiPhotoLogger } from './AiPhotoLogger';

type PillScanMode = 'none' | 'barcode' | 'ocr' | 'ai_photo';

interface MedsTabProps {
  selectedDateStr: string;
  onNotify: (msg: string) => void;
  onOpenSettings?: () => void;
}

export function MedsTab({
  selectedDateStr,
  onNotify,
  onOpenSettings,
}: MedsTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('');
  const [scheduleType, setScheduleType] = useState<MedScheduleType>('daily');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');

  // Optional supplement nutrition & micronutrients
  const [showNutrition, setShowNutrition] = useState(false);
  const [fiber, setFiber] = useState('');
  const [sugar, setSugar] = useState('');
  const [carbs, setCarbs] = useState('');
  const [calories, setCalories] = useState('');

  const [showMicros, setShowMicros] = useState(false);
  const [isMultivitamin, setIsMultivitamin] = useState(false);
  const [micronutrients, setMicronutrients] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState('');

  const [scanMode, setScanMode] = useState<PillScanMode>('none');
  const [showInactive, setShowInactive] = useState(false);
  const [qtyMap, setQtyMap] = useState<Record<number, number>>({});

  const meds = useLiveQuery(() => db.medications.toArray(), []) ?? [];
  const dayLogs =
    useLiveQuery(
      () => db.medLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const logs =
    useLiveQuery(
      () => db.medLogs.orderBy('timestamp').reverse().limit(50).toArray(),
      [],
    ) ?? [];

  const activeDaily = meds.filter((m) => m.active && m.scheduleType === 'daily');
  const activePrn = meds.filter((m) => m.active && m.scheduleType === 'as_needed');
  const inactive = meds.filter((m) => !m.active);
  const remainingDaily = activeDaily.filter(
    (m) => m.id && !dayLogs.some((l) => l.medId === m.id),
  );
  const takenDailyCount = activeDaily.length - remainingDaily.length;

  const last7Dates = getDateRangeStrings(7, getLocalDateStr());
  const last7Set = new Set(last7Dates);

  const getQty = (medId?: number): number =>
    medId && qtyMap[medId] ? qtyMap[medId] : 1;

  const stepQty = (medId: number, delta: number) => {
    setQtyMap((prev) => ({
      ...prev,
      [medId]: Math.max(1, Math.min(20, (prev[medId] ?? 1) + delta)),
    }));
  };

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDosage('');
    setScheduleType('daily');
    setActive(true);
    setNotes('');
    setFiber('');
    setSugar('');
    setCarbs('');
    setCalories('');
    setIsMultivitamin(false);
    setMicronutrients([]);
    setCustomTag('');
    setShowNutrition(false);
    setShowMicros(false);
    setScanMode('none');
    setShowForm(false);
  };

  const openEdit = (med: Medication) => {
    setEditingId(med.id ?? null);
    setName(med.name);
    setDosage(med.dosage);
    setScheduleType(med.scheduleType);
    setActive(med.active);
    setNotes(med.notes ?? '');
    const n = med.nutritionPerDose;
    const hasN = hasSupplementNutrition(n);
    setFiber(n && n.fiber > 0 ? String(n.fiber) : '');
    setSugar(n && n.sugar > 0 ? String(n.sugar) : '');
    setCarbs(n && n.carbs > 0 ? String(n.carbs) : '');
    setCalories(n && n.calories > 0 ? String(n.calories) : '');
    setShowNutrition(hasN);
    const hasM =
      Boolean(med.isMultivitamin) ||
      Boolean(med.micronutrients && med.micronutrients.length > 0);
    setIsMultivitamin(Boolean(med.isMultivitamin));
    setMicronutrients(Array.isArray(med.micronutrients) ? [...med.micronutrients] : []);
    setShowMicros(hasM);
    setScanMode('none');
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const applyScanResult = (draft: DraftFoodReview) => {
    setScanMode('none');
    if (draft.name && draft.name !== 'Scanned Label Food') {
      setName(draft.name);
    }
    if (draft.servingLabel && !dosage.trim()) {
      setDosage(draft.servingLabel);
    }
    setFiber(draft.baseMacros.fiber > 0 ? String(draft.baseMacros.fiber) : '');
    setSugar(draft.baseMacros.sugar > 0 ? String(draft.baseMacros.sugar) : '');
    setCarbs(draft.baseMacros.carbs > 0 ? String(draft.baseMacros.carbs) : '');
    setCalories(
      draft.baseMacros.calories > 0 ? String(Math.round(draft.baseMacros.calories)) : '',
    );
    setShowNutrition(true);
    onNotify('Supplement facts pre-filled — verify and save');
  };

  const togglePresetTag = (preset: string) => {
    setMicronutrients((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === preset.toLowerCase());
      return exists
        ? prev.filter((t) => t.toLowerCase() !== preset.toLowerCase())
        : [...prev, preset];
    });
  };

  const addCustomTag = () => {
    const clean = customTag.trim();
    if (!clean) return;
    setMicronutrients((prev) =>
      prev.some((t) => t.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean],
    );
    setCustomTag('');
  };

  const saveMed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const nutritionCandidate: SupplementNutrition = {
      fiber: safeNum(fiber),
      sugar: safeNum(sugar),
      carbs: safeNum(carbs),
      calories: Math.round(safeNum(calories)),
    };

    const record: Medication = {
      ...(editingId ? { id: editingId } : {}),
      name: name.trim(),
      dosage: dosage.trim(),
      scheduleType,
      active,
      notes: notes.trim() || undefined,
      ...(hasSupplementNutrition(nutritionCandidate)
        ? { nutritionPerDose: nutritionCandidate }
        : {}),
      ...(isMultivitamin ? { isMultivitamin: true } : {}),
      ...(micronutrients.length > 0 ? { micronutrients } : {}),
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

  const makeTs = () => {
    const now = new Date();
    return selectedDateStr === getLocalDateStr()
      ? Date.now()
      : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
  };

  const logDose = async (med: Medication, explicitQty?: number) => {
    if (!med.id) return;
    const qty = explicitQty ?? getQty(med.id);
    const entry = buildMedLogEntry(med as Medication & { id: number }, {
      timestamp: makeTs(),
      dateStr: selectedDateStr,
      quantity: qty,
    });
    await db.medLogs.add(entry);
    onNotify(qty > 1 ? `Logged ${med.name} × ${qty}` : `Logged ${med.name}`);
  };

  const toggleDailyMed = async (med: Medication) => {
    if (!med.id) return;
    const existing = dayLogs.filter((l) => l.medId === med.id);
    if (existing.length > 0) {
      await Promise.all(
        existing.map((l) => (l.id ? db.medLogs.delete(l.id) : Promise.resolve())),
      );
      onNotify(`Unchecked ${med.name}`);
    } else {
      await logDose(med);
    }
  };

  const takeAllDaily = async () => {
    if (remainingDaily.length === 0) return;
    const ts = makeTs();
    await db.medLogs.bulkAdd(
      remainingDaily
        .filter((m): m is Medication & { id: number } => typeof m.id === 'number')
        .map((m) =>
          buildMedLogEntry(m, {
            timestamp: ts,
            dateStr: selectedDateStr,
            quantity: getQty(m.id),
          }),
        ),
    );
    onNotify(
      `Logged ${remainingDaily.length} daily medication${remainingDaily.length === 1 ? '' : 's'}`,
    );
  };

  const undoAllDaily = async () => {
    const dailyIds = new Set(activeDaily.map((m) => m.id));
    const toDelete = dayLogs
      .filter((l) => dailyIds.has(l.medId) && typeof l.id === 'number')
      .map((l) => l.id as number);
    if (toDelete.length === 0) return;
    await db.medLogs.bulkDelete(toDelete);
    onNotify('Cleared daily meds for selected day');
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
      <div className="flex items-center justify-between gap-2">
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
        <div className="space-y-3">
          <form
            onSubmit={(e) => void saveMed(e)}
            className="bg-white rounded-2xl border border-teal-200 shadow-sm p-4 space-y-3.5"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit Item' : 'Add Medication or Supplement'}
            </h3>

            {/* Scan Supplement Facts / Barcode Row */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">
                Scan bottle to auto-fill Name &amp; Supplement Facts (optional)
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setScanMode(scanMode === 'barcode' ? 'none' : 'barcode')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 ${
                    scanMode === 'barcode'
                      ? 'bg-teal-50 border-teal-500 text-teal-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Barcode className="w-3.5 h-3.5" />
                  Barcode
                </button>
                <button
                  type="button"
                  onClick={() => setScanMode(scanMode === 'ocr' ? 'none' : 'ocr')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 ${
                    scanMode === 'ocr'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <ScanText className="w-3.5 h-3.5" />
                  Label OCR
                </button>
                <button
                  type="button"
                  onClick={() => setScanMode(scanMode === 'ai_photo' ? 'none' : 'ai_photo')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1 ${
                    scanMode === 'ai_photo'
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Photo
                </button>
              </div>
            </div>

            {scanMode === 'barcode' && (
              <BarcodeScanner
                selectedDateStr={selectedDateStr}
                onResult={applyScanResult}
                onClose={() => setScanMode('none')}
              />
            )}
            {scanMode === 'ocr' && (
              <LabelOcrScanner
                selectedDateStr={selectedDateStr}
                onResult={applyScanResult}
                onClose={() => setScanMode('none')}
              />
            )}
            {scanMode === 'ai_photo' && (
              <AiPhotoLogger
                selectedDateStr={selectedDateStr}
                onResult={applyScanResult}
                onOpenSettings={() => onOpenSettings?.()}
                onClose={() => setScanMode('none')}
              />
            )}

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
                  placeholder="e.g., Psyllium Husk, Magnesium"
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

            {/* Collapsible Nutrition per Dose */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowNutrition((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs font-bold text-slate-800"
              >
                <span>Nutrition per Dose (Optional)</span>
                {showNutrition ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>
              {showNutrition && (
                <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-200">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Use this for fiber capsules, gummies, powders, or anything that
                    counts toward daily fiber, sugar, or carbs.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-emerald-700 mb-0.5">
                        Fiber (g)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={fiber}
                        onChange={(e) => {
                          if (e.target.value === '' || /^\d*\.?\d*$/.test(e.target.value))
                            setFiber(e.target.value);
                        }}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-lg border border-emerald-200 bg-white text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-amber-700 mb-0.5">
                        Sugar (g)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={sugar}
                        onChange={(e) => {
                          if (e.target.value === '' || /^\d*\.?\d*$/.test(e.target.value))
                            setSugar(e.target.value);
                        }}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-lg border border-amber-200 bg-white text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-sky-700 mb-0.5">
                        Carbs (g)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={carbs}
                        onChange={(e) => {
                          if (e.target.value === '' || /^\d*\.?\d*$/.test(e.target.value))
                            setCarbs(e.target.value);
                        }}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-lg border border-sky-200 bg-white text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        Calories
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={calories}
                        onChange={(e) => {
                          if (e.target.value === '' || /^\d*$/.test(e.target.value))
                            setCalories(e.target.value);
                        }}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Micronutrients & Gut-Relevant Tags */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMicros((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs font-bold text-slate-800"
              >
                <span>
                  Micronutrients &amp; Gut-Relevant Tags (Optional)
                  {(isMultivitamin || micronutrients.length > 0) && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-teal-100 text-teal-800">
                      {(isMultivitamin ? 1 : 0) + micronutrients.length}
                    </span>
                  )}
                </span>
                {showMicros ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>
              {showMicros && (
                <div className="px-3 pb-3 pt-2 space-y-2.5 border-t border-slate-200">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isMultivitamin}
                      onChange={(e) => setIsMultivitamin(e.target.checked)}
                      className="w-4 h-4 rounded text-teal-700"
                    />
                    Counts as Daily Multivitamin
                  </label>

                  <div className="flex flex-wrap gap-1.5">
                    {MICRONUTRIENT_PRESETS.map((preset) => {
                      const activeChip = micronutrients.some(
                        (t) => t.toLowerCase() === preset.toLowerCase(),
                      );
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => togglePresetTag(preset)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            activeChip
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-teal-300'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customTag}
                      onChange={(e) => setCustomTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTag();
                        }
                      }}
                      placeholder="Custom tag (e.g., Iron 18mg)"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="button"
                      onClick={addCustomTag}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
                    >
                      Add
                    </button>
                  </div>

                  {micronutrients.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {micronutrients.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-[11px] font-semibold"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() =>
                              setMicronutrients((prev) => prev.filter((t) => t !== tag))
                            }
                            aria-label={`Remove ${tag}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
        </div>
      )}

      {/* Active Daily */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daily ({activeDaily.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                {takenDailyCount > 0
                  ? 'Tap Taken to uncheck any pill you skipped'
                  : '7-day adherence shown below each pill'}
              </p>
            </div>
            {activeDaily.length > 0 && (
              <div className="flex items-center gap-1.5">
                {remainingDaily.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => void takeAllDaily()}
                    className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1 shadow-sm"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {takenDailyCount === 0
                      ? `Take All Daily (${remainingDaily.length})`
                      : `Take Remaining (${remainingDaily.length})`}
                  </button>
                ) : (
                  <>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      All Taken
                    </span>
                    <button
                      type="button"
                      onClick={() => void undoAllDaily()}
                      className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold"
                    >
                      Undo All
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        {activeDaily.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No daily items configured.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {activeDaily.map((med) => {
              const days7 = adherenceDays(med.id);
              const pct = Math.round((days7 / 7) * 100);
              const isTakenToday = dayLogs.some((l) => l.medId === med.id);
              const nutrBadge = formatNutritionBadge(med.nutritionPerDose);
              const qty = getQty(med.id);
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
                      {(nutrBadge || med.isMultivitamin || (med.micronutrients?.length ?? 0) > 0) && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {med.isMultivitamin && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                              Multivitamin
                            </span>
                          )}
                          {nutrBadge && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                              {nutrBadge}/dose
                            </span>
                          )}
                          {med.micronutrients?.map((t) => (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 text-[10px] font-semibold"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      {med.notes && (
                        <p className="text-xs text-slate-500 mt-0.5">{med.notes}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!isTakenToday && med.id && (
                        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden text-xs font-bold">
                          <button
                            type="button"
                            onClick={() => stepQty(med.id!, -1)}
                            className="px-1.5 py-1 text-slate-600 hover:bg-slate-200"
                            aria-label="Decrease quantity"
                          >
                            −
                          </button>
                          <span className="px-1 text-slate-900 min-w-[18px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => stepQty(med.id!, 1)}
                            className="px-1.5 py-1 text-slate-600 hover:bg-slate-200"
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => void toggleDailyMed(med)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border transition-colors ${
                          isTakenToday
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                            : 'bg-teal-700 border-teal-700 text-white hover:bg-teal-800'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {isTakenToday ? 'Taken' : 'Take'}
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
              const qty = getQty(med.id);
              const nutrBadge = formatNutritionBadge(med.nutritionPerDose);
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
                    {nutrBadge && (
                      <p className="text-[10px] font-semibold text-emerald-700 mt-0.5">
                        {nutrBadge}/dose
                      </p>
                    )}
                    <p className="text-xs text-slate-500">
                      {lastTaken
                        ? `Last taken: ${formatDateTimeShort(lastTaken.timestamp)}`
                        : 'Not logged yet'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {med.id && (
                      <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => stepQty(med.id!, -1)}
                          className="px-1.5 py-1 text-slate-600 hover:bg-slate-200"
                          aria-label="Decrease quantity"
                        >
                          −
                        </button>
                        <span className="px-1 text-slate-900 min-w-[18px] text-center">
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => stepQty(med.id!, 1)}
                          className="px-1.5 py-1 text-slate-600 hover:bg-slate-200"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => void logDose(med)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Log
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
            {logs.map((l) => {
              const qty = safeNum(l.quantity) || 1;
              const badge = formatNutritionBadge(l.nutritionSnapshot);
              return (
                <li key={l.id} className="px-4 py-2.5 flex items-center gap-3">
                  <Pill className="w-4 h-4 text-teal-600 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 truncate">
                      {l.medName}
                      {qty > 1 && (
                        <span className="ml-1 text-teal-700 font-extrabold">
                          × {qty}
                        </span>
                      )}{' '}
                      {l.dosage && (
                        <span className="font-normal text-slate-500">· {l.dosage}</span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatDateTimeShort(l.timestamp)}
                      {badge && (
                        <span className="ml-1.5 text-emerald-700 font-semibold">
                          · {badge}
                        </span>
                      )}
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
              );
            })}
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
