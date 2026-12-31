import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Footprints,
  Moon,
  Pencil,
  Pill,
  Plus,
  Scale,
  Trash2,
  Undo2,
  Upload,
  Utensils,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import { formatWeight, toLbs } from '../services/weightImport';
import {
  buildMedLogEntry,
  extractLoggedMicronutrients,
  formatNutritionBadge,
  safeNum,
  scaleSupplementNutrition,
  sumMedLogNutrition,
} from '../utils/supplementNutrition';
import { WeightImportModal } from './WeightImportModal';
import type {
  BowelLog,
  BristolType,
  DraftFoodReview,
  FoodLog,
  Medication,
  MedLog,
} from '../db/types';
import {
  formatDisplayDate,
  formatTime,
  fromDateTimeLocalValue,
  getLocalDateStr,
  shiftDateStr,
  timestampForDateStr,
  toDateTimeLocalValue,
} from '../utils/dateUtils';
import { BRISTOL_SCALE, BristolSvg, getBristolInfo, SYMPTOM_TAGS } from './BristolIcons';
import { FoodReviewCard } from './FoodReviewCard';

interface RingCardProps {
  label: string;
  value: number;
  goal: number;
  unit: string;
  stroke: string;
  track: string;
  isLimit?: boolean;
  subBreakdown?: string;
}

function ProgressRingCard({
  label,
  value,
  goal,
  unit,
  stroke,
  track,
  isLimit = false,
  subBreakdown,
}: RingCardProps) {
  const safeGoal = Math.max(1, goal);
  const pct = Math.min(100, Math.round((value / safeGoal) * 100));
  const over = isLimit && value > goal;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;
  const roundedVal = Math.round(value * 10) / 10;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex items-center gap-3">
      <div className="relative w-16 h-16 shrink-0">
        <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={over ? '#fecaca' : track}
            strokeWidth="7"
          />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke={over ? '#dc2626' : stroke}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-300"
          />
        </svg>
        <span
          className={`absolute inset-0 flex items-center justify-center text-xs font-bold ${
            over ? 'text-red-700' : 'text-slate-800'
          }`}
        >
          {pct}%
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <p className="text-lg font-extrabold text-slate-900 leading-tight">
          {roundedVal}
          <span className="text-xs font-semibold text-slate-500 ml-0.5">{unit}</span>
        </p>
        <p className={`text-[11px] font-medium ${over ? 'text-red-600' : 'text-slate-500'}`}>
          {isLimit ? (over ? `Over ${goal}${unit} limit` : `Limit ${goal}${unit}`) : `Goal ${goal}${unit}`}
        </p>
        {subBreakdown && (
          <p className="text-[10px] font-medium text-teal-700 leading-tight mt-0.5 truncate">
            {subBreakdown}
          </p>
        )}
      </div>
    </div>
  );
}

type TimelineItem =
  | { kind: 'food'; ts: number; data: FoodLog }
  | { kind: 'bowel'; ts: number; data: BowelLog }
  | { kind: 'med'; ts: number; data: MedLog };

interface TodayTabProps {
  selectedDateStr: string;
  onDateChange: (dateStr: string) => void;
  onNotify: (msg: string) => void;
  onGoToLogFood: () => void;
  onGoToGutLog: () => void;
}

export function TodayTab({
  selectedDateStr,
  onDateChange,
  onNotify,
  onGoToLogFood,
  onGoToGutLog,
}: TodayTabProps) {
  const [editingFood, setEditingFood] = useState<DraftFoodReview | null>(null);
  const [editingBowel, setEditingBowel] = useState<BowelLog | null>(null);
  const [editingMedLog, setEditingMedLog] = useState<MedLog | null>(null);
  const [editingMedQty, setEditingMedQty] = useState(1);
  const [medQtyMap, setMedQtyMap] = useState<Record<number, number>>({});
  const [showWeightForm, setShowWeightForm] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [weightImportOpen, setWeightImportOpen] = useState(false);

  const goals =
    useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const weightUnit = goals.weightUnit ?? 'lb';
  const latestWeights =
    useLiveQuery(
      () => db.weightLogs.orderBy('timestamp').reverse().limit(1).toArray(),
      [],
    ) ?? [];
  const todayWeights =
    useLiveQuery(
      () => db.weightLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const displayedWeight =
    todayWeights.length > 0
      ? [...todayWeights].sort((a, b) => b.timestamp - a.timestamp)[0]
      : latestWeights[0];
  const foods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const bowels =
    useLiveQuery(
      () => db.bowelLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const waters =
    useLiveQuery(
      () => db.waterLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const meds = useLiveQuery(() => db.medications.toArray(), []) ?? [];
  const medLogs =
    useLiveQuery(
      () => db.medLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const dayHealthMetric = useLiveQuery(
    () => db.healthMetrics.where('dateStr').equals(selectedDateStr).first(),
    [selectedDateStr],
  );

  const foodTotals = foods.reduce(
    (acc, f) => ({
      fiber: acc.fiber + safeNum(f.fiber),
      sugar: acc.sugar + safeNum(f.sugar),
      carbs: acc.carbs + safeNum(f.carbs),
      calories: acc.calories + safeNum(f.calories),
      protein: acc.protein + safeNum(f.protein),
      fat: acc.fat + safeNum(f.fat),
    }),
    { fiber: 0, sugar: 0, carbs: 0, calories: 0, protein: 0, fat: 0 },
  );
  const suppTotals = sumMedLogNutrition(medLogs);
  const totals = {
    fiber: Math.round((foodTotals.fiber + suppTotals.fiber) * 10) / 10,
    sugar: Math.round((foodTotals.sugar + suppTotals.sugar) * 10) / 10,
    carbs: Math.round((foodTotals.carbs + suppTotals.carbs) * 10) / 10,
    calories: Math.round(foodTotals.calories + suppTotals.calories),
    protein: Math.round(foodTotals.protein * 10) / 10,
    fat: Math.round(foodTotals.fat * 10) / 10,
  };
  const loggedMicros = extractLoggedMicronutrients(medLogs);
  const waterTotal = Math.round(waters.reduce((s, w) => s + w.ounces, 0) * 10) / 10;

  const getMedQty = (id?: number) => (id && medQtyMap[id] ? medQtyMap[id] : 1);
  const stepMedQty = (id: number, delta: number) =>
    setMedQtyMap((prev) => ({
      ...prev,
      [id]: Math.max(1, Math.min(20, (prev[id] ?? 1) + delta)),
    }));

  const activeDailyMeds = meds.filter((m) => m.active && m.scheduleType === 'daily');
  const activePrnMeds = meds.filter((m) => m.active && m.scheduleType === 'as_needed');
  const remainingDailyMeds = activeDailyMeds.filter(
    (m) => m.id && !medLogs.some((l) => l.medId === m.id),
  );
  const takenDailyCount = activeDailyMeds.length - remainingDailyMeds.length;

  const todayStr = getLocalDateStr();
  const makeTimestamp = () => {
    const now = new Date();
    return selectedDateStr === todayStr
      ? Date.now()
      : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
  };

  const addWater = async (oz: number) => {
    const ts = makeTimestamp();
    await db.waterLogs.add({
      ounces: oz,
      timestamp: ts,
      dateStr: selectedDateStr,
    });
    onNotify(`+${oz} oz water logged`);
  };

  const saveQuickWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(weightInput);
    if (!Number.isFinite(val) || val < 20 || val > 1000) {
      onNotify('Enter a valid weight.');
      return;
    }
    await db.weightLogs.add({
      dateStr: selectedDateStr,
      timestamp: makeTimestamp(),
      weightLbs: toLbs(val, weightUnit),
      source: 'manual',
    });
    setWeightInput('');
    setShowWeightForm(false);
    onNotify(`Logged weight: ${val} ${weightUnit}`);
  };

  const undoLastWater = async () => {
    if (waters.length === 0) return;
    const latest = [...waters].sort((a, b) => b.timestamp - a.timestamp)[0];
    if (latest?.id) {
      await db.waterLogs.delete(latest.id);
      onNotify(`Removed ${latest.ounces} oz water`);
    }
  };

  const toggleDailyMed = async (med: Medication) => {
    if (!med.id) return;
    const existing = medLogs.filter((l) => l.medId === med.id);
    if (existing.length > 0) {
      await Promise.all(
        existing.map((l) => (l.id ? db.medLogs.delete(l.id) : Promise.resolve())),
      );
      onNotify(`Unchecked ${med.name}`);
    } else {
      const qty = getMedQty(med.id);
      const entry = buildMedLogEntry(med as Medication & { id: number }, {
        timestamp: makeTimestamp(),
        dateStr: selectedDateStr,
        quantity: qty,
      });
      await db.medLogs.add(entry);
      onNotify(qty > 1 ? `Logged ${med.name} × ${qty}` : `Logged ${med.name}`);
    }
  };

  const takeAllDailyMeds = async () => {
    if (remainingDailyMeds.length === 0) return;
    const ts = makeTimestamp();
    await db.medLogs.bulkAdd(
      remainingDailyMeds
        .filter((m): m is Medication & { id: number } => typeof m.id === 'number')
        .map((m) =>
          buildMedLogEntry(m, {
            timestamp: ts,
            dateStr: selectedDateStr,
            quantity: getMedQty(m.id),
          }),
        ),
    );
    onNotify(
      `Logged ${remainingDailyMeds.length} daily medication${remainingDailyMeds.length === 1 ? '' : 's'}`,
    );
  };

  const undoAllDailyMeds = async () => {
    const dailyIds = new Set(activeDailyMeds.map((m) => m.id));
    const toDelete = medLogs
      .filter((l) => dailyIds.has(l.medId) && typeof l.id === 'number')
      .map((l) => l.id as number);
    if (toDelete.length === 0) return;
    await db.medLogs.bulkDelete(toDelete);
    onNotify(`Cleared daily meds for ${formatDisplayDate(selectedDateStr)}`);
  };

  const logPrnMed = async (med: Medication) => {
    if (!med.id) return;
    const qty = getMedQty(med.id);
    const entry = buildMedLogEntry(med as Medication & { id: number }, {
      timestamp: makeTimestamp(),
      dateStr: selectedDateStr,
      quantity: qty,
    });
    await db.medLogs.add(entry);
    onNotify(
      qty > 1
        ? `Logged ${med.name} × ${qty}`
        : `Logged ${med.name} (${med.dosage || 'as needed'})`,
    );
  };

  const saveMedLogEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMedLog?.id) return;
    const newQty = Math.max(1, Math.min(20, Math.round(editingMedQty)));
    const sourceMed = meds.find((m) => m.id === editingMedLog.medId);
    const prevQty = safeNum(editingMedLog.quantity) || 1;
    const perDose = sourceMed?.nutritionPerDose
      ? sourceMed.nutritionPerDose
      : editingMedLog.nutritionSnapshot
        ? {
            fiber: safeNum(editingMedLog.nutritionSnapshot.fiber) / prevQty,
            sugar: safeNum(editingMedLog.nutritionSnapshot.sugar) / prevQty,
            carbs: safeNum(editingMedLog.nutritionSnapshot.carbs) / prevQty,
            calories: safeNum(editingMedLog.nutritionSnapshot.calories) / prevQty,
          }
        : undefined;
    const nextSnap = scaleSupplementNutrition(perDose, newQty);
    await db.medLogs.put({
      ...editingMedLog,
      quantity: newQty,
      nutritionSnapshot: nextSnap,
    });
    setEditingMedLog(null);
    onNotify(`Updated ${editingMedLog.medName} × ${newQty}`);
  };

  const timeline: TimelineItem[] = [
    ...foods.map((f): TimelineItem => ({ kind: 'food', ts: f.timestamp, data: f })),
    ...bowels.map((b): TimelineItem => ({ kind: 'bowel', ts: b.timestamp, data: b })),
    ...medLogs.map((m): TimelineItem => ({ kind: 'med', ts: m.timestamp, data: m })),
  ].sort((a, b) => b.ts - a.ts);

  const openFoodEdit = (f: FoodLog) => {
    setEditingFood({
      existingId: f.id,
      name: f.name,
      mealType: f.mealType,
      source: f.source,
      timestamp: f.timestamp,
      baseMacros: {
        calories: f.calories,
        carbs: f.carbs,
        fiber: f.fiber,
        sugar: f.sugar,
        protein: f.protein,
        fat: f.fat,
      },
      servings: 1,
      photoThumb: f.photoThumb,
      notes: f.notes ?? '',
    });
  };

  const saveBowelEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBowel?.id) return;
    await db.bowelLogs.put({
      ...editingBowel,
      dateStr: getLocalDateStr(editingBowel.timestamp),
    });
    setEditingBowel(null);
    onNotify('Bowel log updated');
  };

  if (editingFood) {
    return (
      <FoodReviewCard
        draft={editingFood}
        onCancel={() => setEditingFood(null)}
        onSaved={(msg) => {
          setEditingFood(null);
          onNotify(msg);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Date Switcher */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-200 shadow-sm px-2 py-2">
        <button
          type="button"
          onClick={() => onDateChange(shiftDateStr(selectedDateStr, -1))}
          className="p-2.5 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200"
          aria-label="Previous day"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="text-center">
          <p className="text-base font-bold text-slate-900">
            {formatDisplayDate(selectedDateStr)}
          </p>
          <p className="text-[11px] font-medium text-slate-500">{selectedDateStr}</p>
        </div>
        <div className="flex items-center gap-1">
          {selectedDateStr !== todayStr && (
            <button
              type="button"
              onClick={() => onDateChange(todayStr)}
              className="px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-700 text-xs font-semibold"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={() => onDateChange(shiftDateStr(selectedDateStr, 1))}
            className="p-2.5 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200"
            aria-label="Next day"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 2x2 Summary Rings */}
      <div className="grid grid-cols-2 gap-2.5">
        <ProgressRingCard
          label="Fiber"
          value={totals.fiber}
          goal={goals.fiberGoal}
          unit="g"
          stroke="#059669"
          track="#d1fae5"
          subBreakdown={
            suppTotals.fiber > 0
              ? `${Math.round(foodTotals.fiber * 10) / 10}g food + ${suppTotals.fiber}g supps`
              : undefined
          }
        />
        <ProgressRingCard
          label="Sugar"
          value={totals.sugar}
          goal={goals.sugarLimit}
          unit="g"
          stroke="#d97706"
          track="#fef3c7"
          isLimit
          subBreakdown={
            suppTotals.sugar > 0
              ? `${Math.round(foodTotals.sugar * 10) / 10}g food + ${suppTotals.sugar}g supps`
              : undefined
          }
        />
        <ProgressRingCard
          label="Carbs"
          value={totals.carbs}
          goal={goals.carbsGoal}
          unit="g"
          stroke="#0284c7"
          track="#e0f2fe"
          subBreakdown={
            suppTotals.carbs > 0
              ? `${Math.round(foodTotals.carbs * 10) / 10}g food + ${suppTotals.carbs}g supps`
              : undefined
          }
        />
        <ProgressRingCard
          label="Water"
          value={waterTotal}
          goal={goals.waterGoal}
          unit="oz"
          stroke="#0891b2"
          track="#cffafe"
        />
      </div>

      {/* Secondary Macro Summary */}
      <div className="grid grid-cols-3 gap-2 bg-white rounded-2xl border border-slate-200 px-3 py-2.5 text-center shadow-sm">
        <div>
          <p className="text-[11px] font-medium text-slate-500">Calories</p>
          <p className="text-sm font-bold text-slate-900">
            {Math.round(totals.calories)} kcal
          </p>
          {suppTotals.calories > 0 && (
            <p className="text-[10px] text-teal-700 font-medium">
              +{suppTotals.calories} supps
            </p>
          )}
        </div>
        <div className="border-x border-slate-100">
          <p className="text-[11px] font-medium text-slate-500">Protein</p>
          <p className="text-sm font-bold text-slate-900">
            {Math.round(totals.protein * 10) / 10} g
          </p>
        </div>
        <div>
          <p className="text-[11px] font-medium text-slate-500">Fat</p>
          <p className="text-sm font-bold text-slate-900">
            {Math.round(totals.fat * 10) / 10} g
          </p>
        </div>
      </div>

      {/* Subtle Apple Health Activity & Sleep Badges */}
      {(dayHealthMetric?.steps !== undefined ||
        dayHealthMetric?.sleepHours !== undefined) && (
        <div className="flex flex-wrap items-center gap-2">
          {dayHealthMetric?.steps !== undefined && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200/80 text-rose-800 text-[11px] font-semibold">
              <Footprints className="w-3.5 h-3.5" />
              {dayHealthMetric.steps.toLocaleString()} steps
            </span>
          )}
          {dayHealthMetric?.sleepHours !== undefined && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-800 text-[11px] font-semibold">
              <Moon className="w-3.5 h-3.5" />
              {dayHealthMetric.sleepHours}h sleep
            </span>
          )}
        </div>
      )}

      {/* Micros & Supplements Strip (hidden when nothing logged) */}
      {(loggedMicros.hasMultivitamin || loggedMicros.tags.length > 0) && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {loggedMicros.hasMultivitamin && (
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold shrink-0 flex items-center gap-1">
              <Check className="w-3 h-3" />
              Multivitamin
            </span>
          )}
          {loggedMicros.tags.map((tag) => (
            <span
              key={tag}
              className="px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-[11px] font-semibold shrink-0"
            >
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Quick-Add Water */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Droplets className="w-4 h-4 text-cyan-600" />
            <h3 className="text-sm font-bold text-slate-900">Quick Water</h3>
          </div>
          <span className="text-xs font-semibold text-cyan-700">
            {waterTotal} / {goals.waterGoal} oz
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[8, 12, 16].map((oz) => (
            <button
              key={oz}
              type="button"
              onClick={() => void addWater(oz)}
              className="py-2.5 rounded-xl bg-cyan-50 hover:bg-cyan-100 active:bg-cyan-200 border border-cyan-200 text-cyan-900 text-sm font-bold transition-colors"
            >
              +{oz} oz
            </button>
          ))}
          <button
            type="button"
            disabled={waters.length === 0}
            onClick={() => void undoLastWater()}
            className="py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>
        </div>
      </div>

      {/* Compact Weight Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Scale className="w-4 h-4 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <span className="text-sm font-bold text-slate-900">Weight</span>
              <span className="ml-2 text-sm font-extrabold text-teal-800">
                {displayedWeight
                  ? formatWeight(displayedWeight.weightLbs, weightUnit)
                  : '—'}
              </span>
              {displayedWeight && displayedWeight.dateStr !== selectedDateStr && (
                <span className="ml-1.5 text-[11px] text-slate-400">
                  ({displayedWeight.dateStr})
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowWeightForm((v) => !v)}
              className="px-2.5 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Log
            </button>
            <button
              type="button"
              onClick={() => setWeightImportOpen(true)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
          </div>
        </div>
        {showWeightForm && (
          <form onSubmit={(e) => void saveQuickWeight(e)} className="flex gap-2">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder={`Enter weight (${weightUnit})`}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-teal-700 text-white text-sm font-semibold"
            >
              Save
            </button>
          </form>
        )}
      </div>

      {/* Daily Meds Checklist */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Pill className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Medications &amp; Supplements
            </h3>
          </div>
          {activeDailyMeds.length > 0 && (
            <div className="flex items-center gap-1.5">
              {remainingDailyMeds.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void takeAllDailyMeds()}
                  className="px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-xs font-bold flex items-center gap-1 shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" />
                  {takenDailyCount === 0
                    ? `Take All Daily (${remainingDailyMeds.length})`
                    : `Take Remaining (${remainingDailyMeds.length})`}
                </button>
              ) : (
                <>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    All Taken
                  </span>
                  <button
                    type="button"
                    onClick={() => void undoAllDailyMeds()}
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold"
                  >
                    Undo All
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {takenDailyCount > 0 && (
          <p className="text-[11px] text-slate-500 -mt-1">
            Tap any checked pill below to uncheck it if you skipped it today.
          </p>
        )}

        {activeDailyMeds.length === 0 && activePrnMeds.length === 0 ? (
          <p className="text-xs text-slate-500">
            No active meds or supplements yet. Add them in the{' '}
            <strong>Pills</strong> tab or load sample data in Settings.
          </p>
        ) : (
          <>
            {activeDailyMeds.length > 0 && (
              <div className="space-y-2">
                {activeDailyMeds.map((med) => {
                  const takenLog = medLogs.find((l) => l.medId === med.id);
                  const isTaken = Boolean(takenLog);
                  const qty = getMedQty(med.id);
                  const takenQty = safeNum(takenLog?.quantity) || 1;
                  const nutrBadge = formatNutritionBadge(
                    isTaken ? takenLog?.nutritionSnapshot : med.nutritionPerDose,
                  );
                  return (
                    <div
                      key={med.id}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border transition-all ${
                        isTaken
                          ? 'bg-teal-50/70 border-teal-300'
                          : 'bg-slate-50/60 border-slate-200 hover:border-teal-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void toggleDailyMed(med)}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                      >
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${
                            isTaken
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'bg-white border-slate-300'
                          }`}
                        >
                          {isTaken && <Check className="w-4 h-4" />}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-sm font-semibold truncate ${
                              isTaken ? 'text-teal-900' : 'text-slate-900'
                            }`}
                          >
                            {med.name}
                            {isTaken && takenQty > 1 && (
                              <span className="ml-1 text-teal-700 font-extrabold">
                                × {takenQty}
                              </span>
                            )}{' '}
                            {med.dosage && (
                              <span className="font-normal text-slate-500">
                                · {med.dosage}
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {takenLog
                              ? `Taken at ${formatTime(takenLog.timestamp)}`
                              : 'Tap to mark taken'}
                            {nutrBadge && (
                              <span className="ml-1.5 text-emerald-700 font-semibold">
                                · {nutrBadge}
                              </span>
                            )}
                          </p>
                        </div>
                      </button>

                      {!isTaken && med.id && (
                        <div className="flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden text-xs font-bold shrink-0">
                          <button
                            type="button"
                            onClick={() => stepMedQty(med.id!, -1)}
                            className="px-1.5 py-1 text-slate-600 hover:bg-slate-100"
                            aria-label="Decrease dose quantity"
                          >
                            −
                          </button>
                          <span className="px-1 text-slate-900 min-w-[18px] text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => stepMedQty(med.id!, 1)}
                            className="px-1.5 py-1 text-slate-600 hover:bg-slate-100"
                            aria-label="Increase dose quantity"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {activePrnMeds.length > 0 && (
              <div className="pt-1 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  As Needed (1-tap log)
                </p>
                <div className="flex flex-wrap gap-2">
                  {activePrnMeds.map((med) => {
                    const countToday = medLogs.filter((l) => l.medId === med.id).length;
                    return (
                      <button
                        key={med.id}
                        type="button"
                        onClick={() => void logPrnMed(med)}
                        className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {med.name}
                        {med.dosage ? ` ${med.dosage}` : ''}
                        {countToday > 0 && (
                          <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-amber-200 text-amber-950 text-[10px]">
                            ×{countToday}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Today's Timeline */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Timeline ({timeline.length})
          </h3>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={onGoToLogFood}
              className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 text-xs font-semibold"
            >
              + Food
            </button>
            <button
              type="button"
              onClick={onGoToGutLog}
              className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
            >
              + BM
            </button>
          </div>
        </div>

        {timeline.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-600">
              Nothing logged for {formatDisplayDate(selectedDateStr)} yet
            </p>
            <p className="text-xs text-slate-400">
              Use the buttons above or bottom tabs to log meals, BMs, or meds.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {timeline.map((item, idx) => {
              if (item.kind === 'food') {
                const f = item.data;
                return (
                  <li key={`f-${f.id}-${idx}`} className="p-3.5 flex items-start gap-3">
                    {f.photoThumb ? (
                      <img
                        src={f.photoThumb}
                        alt={f.name}
                        className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <span className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                        <Utensils className="w-4 h-4" />
                      </span>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-400">
                          {formatTime(f.timestamp)}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {f.mealType}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {f.name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="text-emerald-700 font-semibold">
                          {f.fiber}g fiber
                        </span>{' '}
                        ·{' '}
                        <span className="text-amber-700 font-semibold">
                          {f.sugar}g sugar
                        </span>{' '}
                        · {f.carbs}g carbs · {f.calories} cal
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openFoodEdit(f)}
                        className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                        aria-label={`Edit ${f.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (f.id) {
                            void db.foodLogs.delete(f.id);
                            onNotify('Food log deleted');
                          }
                        }}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${f.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              }

              if (item.kind === 'bowel') {
                const b = item.data;
                const info = getBristolInfo(b.bristolType);
                return (
                  <li key={`b-${b.id}-${idx}`} className="p-3.5 flex items-start gap-3">
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${info.badgeBg}`}
                    >
                      <BristolSvg type={b.bristolType} className="w-8 h-6" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-400">
                          {formatTime(b.timestamp)}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${info.badgeBg} ${info.badgeText}`}
                        >
                          Bristol Type {b.bristolType} · {info.categoryLabel}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">
                        {info.label}
                      </p>
                      {b.tags.length > 0 && (
                        <p className="text-xs text-slate-500 mt-0.5">
                          {b.tags.join(', ')}
                        </p>
                      )}
                      {b.notes && (
                        <p className="text-xs text-slate-500 italic mt-0.5">
                          &ldquo;{b.notes}&rdquo;
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingBowel(b)}
                        className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                        aria-label="Edit bowel log"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (b.id) {
                            void db.bowelLogs.delete(b.id);
                            onNotify('Bowel log deleted');
                          }
                        }}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        aria-label="Delete bowel log"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              }

              const m = item.data;
              const qty = safeNum(m.quantity) || 1;
              const nutrBadge = formatNutritionBadge(m.nutritionSnapshot);
              return (
                <li key={`m-${m.id}-${idx}`} className="p-3.5 flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <Pill className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-semibold text-slate-400">
                      {formatTime(m.timestamp)}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {m.medName}
                      {qty > 1 && (
                        <span className="ml-1 text-teal-700 font-extrabold">
                          × {qty}
                        </span>
                      )}{' '}
                      {m.dosage && (
                        <span className="font-normal text-slate-500">· {m.dosage}</span>
                      )}
                    </p>
                    {nutrBadge && (
                      <p className="text-[11px] font-semibold text-emerald-700">
                        {nutrBadge}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMedLog(m);
                        setEditingMedQty(qty);
                      }}
                      className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                      aria-label="Edit med quantity"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (m.id) {
                          void db.medLogs.delete(m.id);
                          onNotify('Med log deleted');
                        }
                      }}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      aria-label="Delete med log"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Inline Bowel Edit Modal */}
      {editingBowel && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-3">
          <form
            onSubmit={(e) => void saveBowelEdit(e)}
            className="w-full max-w-md bg-white rounded-2xl shadow-xl p-4 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-slate-900">Edit Bowel Log</h3>
            <div className="grid grid-cols-7 gap-1">
              {BRISTOL_SCALE.map((b) => (
                <button
                  key={b.type}
                  type="button"
                  onClick={() =>
                    setEditingBowel({
                      ...editingBowel,
                      bristolType: b.type as BristolType,
                    })
                  }
                  className={`py-2 rounded-xl border text-xs font-bold ${
                    editingBowel.bristolType === b.type
                      ? b.borderActive
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  {b.type}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SYMPTOM_TAGS.map((tag) => {
                const active = editingBowel.tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setEditingBowel({
                        ...editingBowel,
                        tags: active
                          ? editingBowel.tags.filter((t) => t !== tag)
                          : [...editingBowel.tags, tag],
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border ${
                      active
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <input
              type="datetime-local"
              value={toDateTimeLocalValue(editingBowel.timestamp)}
              onChange={(e) =>
                setEditingBowel({
                  ...editingBowel,
                  timestamp: fromDateTimeLocalValue(e.target.value),
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              rows={2}
              value={editingBowel.notes ?? ''}
              onChange={(e) =>
                setEditingBowel({ ...editingBowel, notes: e.target.value })
              }
              placeholder="Optional notes"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingBowel(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline Med Log Quantity Edit Modal */}
      {editingMedLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-3">
          <form
            onSubmit={(e) => void saveMedLogEdit(e)}
            className="w-full max-w-xs bg-white rounded-2xl shadow-xl p-4 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Edit Dose Quantity
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {editingMedLog.medName}
                {editingMedLog.dosage ? ` · ${editingMedLog.dosage}` : ''}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setEditingMedQty((q) => Math.max(1, q - 1))}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xl font-bold"
              >
                −
              </button>
              <span className="text-2xl font-extrabold text-slate-900 min-w-[40px] text-center">
                {editingMedQty}
              </span>
              <button
                type="button"
                onClick={() => setEditingMedQty((q) => Math.min(20, q + 1))}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xl font-bold"
              >
                +
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingMedLog(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-semibold"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      <WeightImportModal
        open={weightImportOpen}
        onClose={() => setWeightImportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
