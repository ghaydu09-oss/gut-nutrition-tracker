import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Dumbbell,
  Footprints,
  Moon,
  Pencil,
  Pill,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  Undo2,
  Upload,
  Utensils,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import { formatWeight, toLbs } from '../services/weightImport';
import {
  formatDaySummary,
  importAppleHealthText,
  recordAppleHealthSyncLog,
} from '../services/appleHealth';
import {
  computeDailyFuelTargets,
  formatProteinPacing,
} from '../utils/muscleFuel';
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
  formatShortDate,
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

function FuelGaugeCard({
  label,
  value,
  target,
  unit,
  barColor,
  trackColor,
  subLabel,
  helperNote,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
  barColor: string;
  trackColor: string;
  subLabel?: string;
  helperNote?: string;
}) {
  const safeTarget = Math.max(1, target);
  const pct = Math.min(100, Math.round((value / safeTarget) * 100));
  const met = value >= safeTarget;
  const roundedVal = Math.round(value * 10) / 10;

  return (
    <div
      className={`bg-white rounded-2xl border shadow-sm p-3 space-y-1.5 ${
        met ? 'border-emerald-300' : 'border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <p className="text-xs font-bold text-slate-600">{label}</p>
        {met ? (
          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
            <CheckCircle2 className="w-3 h-3" />
            Met
          </span>
        ) : (
          <span className="text-[10px] font-bold text-slate-500">{pct}%</span>
        )}
      </div>
      <p className="text-lg font-extrabold text-slate-900 leading-tight">
        {roundedVal}
        <span className="text-xs font-semibold text-slate-400 ml-1">
          / {target} {unit}
        </span>
      </p>
      <div className={`w-full h-2 rounded-full overflow-hidden ${trackColor}`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            met ? 'bg-emerald-500' : barColor
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {subLabel && (
        <p className="text-[10px] font-medium text-teal-700 leading-snug">
          {subLabel}
        </p>
      )}
      {helperNote && (
        <p className="text-[10px] font-medium text-slate-500 leading-snug">
          {helperNote}
        </p>
      )}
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
  onGoToWorkouts?: () => void;
  onOpenAppleHealthSetup?: () => void;
}

const WORKOUT_PRESETS = [
  'Cross Training',
  'HIIT',
  'Functional Strength Training',
  'Traditional Strength Training',
];

export function TodayTab({
  selectedDateStr,
  onDateChange,
  onNotify,
  onGoToLogFood,
  onGoToGutLog,
  onGoToWorkouts,
  onOpenAppleHealthSetup,
}: TodayTabProps) {
  const [editingFood, setEditingFood] = useState<DraftFoodReview | null>(null);
  const [editingBowel, setEditingBowel] = useState<BowelLog | null>(null);
  const [editingMedLog, setEditingMedLog] = useState<MedLog | null>(null);
  const [editingMedQty, setEditingMedQty] = useState(1);
  const [medQtyMap, setMedQtyMap] = useState<Record<number, number>>({});
  const [showWeightForm, setShowWeightForm] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [weightImportOpen, setWeightImportOpen] = useState(false);
  const [clipboardSyncing, setClipboardSyncing] = useState(false);
  const [pasteModalOpen, setPasteModalOpen] = useState(false);
  const [pasteModalError, setPasteModalError] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [workoutModalOpen, setWorkoutModalOpen] = useState(false);
  const [workoutType, setWorkoutType] = useState('Cross Training');
  const [workoutMinutes, setWorkoutMinutes] = useState('45');
  const [workoutCalories, setWorkoutCalories] = useState('350');
  const [nudgeDismissedDate, setNudgeDismissedDate] = useState<string | null>(null);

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
  const latestHealthMetric = useLiveQuery(
    () => db.healthMetrics.orderBy('dateStr').reverse().first(),
    [],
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
  const fuelTargets = computeDailyFuelTargets(goals, dayHealthMetric);
  const healthSummary = dayHealthMetric ? formatDaySummary(dayHealthMetric) : '';
  const currentTodayStr = getLocalDateStr();
  const daysSinceLastSync =
    latestHealthMetric && selectedDateStr === currentTodayStr && !dayHealthMetric
      ? Math.max(
          0,
          Math.round(
            (new Date(`${currentTodayStr}T12:00:00`).getTime() -
              new Date(`${latestHealthMetric.dateStr}T12:00:00`).getTime()) /
              86_400_000,
          ),
        )
      : null;
  const showPostWorkoutNudge =
    fuelTargets.workoutMinutes > 0 &&
    nudgeDismissedDate !== selectedDateStr &&
    (totals.protein < fuelTargets.proteinGoal ||
      totals.calories < fuelTargets.todayCalorieTarget);

  const handleClipboardSync = async () => {
    setClipboardSyncing(true);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        setPasteModalError(
          'Clipboard access is not available in this browser. Paste your Shortcut JSON below.',
        );
        setPasteModalOpen(true);
        return;
      }
      let text = '';
      try {
        text = await navigator.clipboard.readText();
      } catch {
        setPasteModalError(
          'iPhone/browser blocked automatic clipboard read. Tap inside the box below and tap Paste.',
        );
        setPasteModalOpen(true);
        return;
      }
      if (!text.trim()) {
        setPasteModalError(
          'Your clipboard is empty. Run your "Sync Health" Shortcut first, then tap Sync Now.',
        );
        setPasteText('');
        setPasteModalOpen(true);
        return;
      }
      try {
        const res = await importAppleHealthText(text, 'Clipboard');
        onNotify(res.summaryText);
      } catch (parseErr) {
        setPasteModalError(
          parseErr instanceof Error
            ? parseErr.message
            : 'Could not read your clipboard text. Edit or paste the right lines below.',
        );
        setPasteText(text);
        setPasteModalOpen(true);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not read clipboard.';
      setPasteModalError(msg);
      setPasteModalOpen(true);
    } finally {
      setClipboardSyncing(false);
    }
  };

  const handlePasteImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) {
      setPasteModalError('Paste your Apple Health JSON first.');
      return;
    }
    try {
      const res = await importAppleHealthText(pasteText, 'Clipboard');
      setPasteModalOpen(false);
      setPasteModalError(null);
      setPasteText('');
      onNotify(res.summaryText);
    } catch (err) {
      setPasteModalError(
        err instanceof Error ? err.message : 'Invalid Apple Health JSON.',
      );
    }
  };

  const handleSaveManualWorkout = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0, Math.round(Number(workoutMinutes) || 0));
    const kcal = Math.max(0, Math.round(Number(workoutCalories) || 0));
    if (mins <= 0 && kcal <= 0) {
      onNotify('Enter workout minutes or active calories.');
      return;
    }
    const existing = await db.healthMetrics
      .where('dateStr')
      .equals(selectedDateStr)
      .first();
    await db.healthMetrics.put({
      ...(existing ? { id: existing.id } : {}),
      dateStr: selectedDateStr,
      waterOz: existing?.waterOz,
      steps: existing?.steps,
      sleepHours: existing?.sleepHours,
      weightLbs: existing?.weightLbs,
      workoutType: workoutType.trim() || 'Workout',
      workoutMinutes: mins || existing?.workoutMinutes,
      workoutCalories: kcal || existing?.workoutCalories,
      source: existing?.source ?? 'manual',
      updatedAt: Date.now(),
    });
    recordAppleHealthSyncLog({
      timestamp: Date.now(),
      channel: 'Clipboard',
      ok: true,
      parsedSummary: `${workoutType.trim() || 'Workout'} ${mins} min (${kcal} kcal) [manual]`,
    });
    setWorkoutModalOpen(false);
    onNotify(`Logged ${workoutType.trim() || 'Workout'} (${mins} min, ${kcal} kcal)`);
  };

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

      {/* Apple Health Sync Bar + Run Shortcut + Daily Reminder */}
      {dayHealthMetric ? (
        <div className="flex items-center justify-between gap-2 bg-emerald-50/70 border border-emerald-200 rounded-2xl px-3 py-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <p className="text-emerald-950 font-medium truncate">
              Apple Health synced at {formatTime(dayHealthMetric.updatedAt)}
              {healthSummary ? ` · ${healthSummary}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <a
              href="shortcuts://run-shortcut?name=Sync-Health"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 text-[11px] font-bold hover:bg-emerald-100"
              title="Run Sync-Health shortcut on iPhone"
            >
              <Play className="w-3 h-3" />
              Run
            </a>
            <button
              type="button"
              disabled={clipboardSyncing}
              onClick={() => void handleClipboardSync()}
              className="p-1.5 rounded-lg text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              aria-label="Sync Apple Health from clipboard"
              title="Sync from clipboard"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${clipboardSyncing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>
      ) : selectedDateStr === todayStr ? (
        <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-3 space-y-2 shadow-sm">
          <div className="flex items-start gap-2">
            <Bell className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-950">
                Reminder: Apple Health hasn&apos;t synced today
              </p>
              <p className="text-[11px] text-amber-800 leading-snug mt-0.5">
                {daysSinceLastSync !== null &&
                daysSinceLastSync >= 2 &&
                latestHealthMetric
                  ? `Last synced ${daysSinceLastSync} days ago (${formatShortDate(latestHealthMetric.dateStr)}). Run Shortcut for today, or use export.xml in Settings to backfill missed days.`
                  : daysSinceLastSync === 1
                    ? 'Last synced yesterday. Tap Run Shortcut, then Sync Now.'
                    : 'Tap Run Shortcut on iPhone, then tap Sync Now.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="shortcuts://run-shortcut?name=Sync-Health"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-[11px] font-bold hover:bg-amber-100"
            >
              <Play className="w-3 h-3 text-teal-700" />
              Run Shortcut
            </a>
            <button
              type="button"
              disabled={clipboardSyncing}
              onClick={() => void handleClipboardSync()}
              className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold disabled:opacity-50"
            >
              {clipboardSyncing ? 'Syncing...' : 'Sync Now'}
            </button>
            {onOpenAppleHealthSetup && (
              <button
                type="button"
                onClick={onOpenAppleHealthSetup}
                className="text-[11px] font-semibold text-teal-800 hover:underline"
              >
                Setup Guide
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-2xl px-3 py-2 shadow-sm">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
            <span className="text-xs font-medium text-slate-600 truncate">
              Apple Health not synced ({formatShortDate(selectedDateStr)})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={clipboardSyncing}
              onClick={() => void handleClipboardSync()}
              className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold disabled:opacity-50"
            >
              {clipboardSyncing ? 'Syncing...' : 'Sync Now'}
            </button>
            {onOpenAppleHealthSetup && (
              <button
                type="button"
                onClick={onOpenAppleHealthSetup}
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                Setup Guide
              </button>
            )}
          </div>
        </div>
      )}

      {/* Post-Workout Fuel Nudge (Muscle Mode) */}
      {showPostWorkoutNudge && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Dumbbell className="w-4 h-4" />
            </span>
            <p className="text-xs text-emerald-950 leading-relaxed">
              <strong>
                {fuelTargets.workoutType || 'Workout'} logged ({fuelTargets.workoutMinutes} min
                {fuelTargets.workoutCalories > 0
                  ? `, ${fuelTargets.workoutCalories} kcal`
                  : ''}
                )
              </strong>{' '}
              — fuel recovery with ~25–30g protein + carbs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNudgeDismissedDate(selectedDateStr)}
            className="p-1 rounded-lg text-emerald-700 hover:bg-emerald-100 shrink-0"
            aria-label="Dismiss workout nudge"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Gut Health & Hydration (Always Visible) */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-0.5">
          Gut Health &amp; Hydration
        </p>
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
            label="Water"
            value={waterTotal}
            goal={goals.waterGoal}
            unit="oz"
            stroke="#0891b2"
            track="#cffafe"
          />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 px-3 py-2 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">Sugar (soft limit)</span>
            <span
              className={`font-bold ${
                totals.sugar > goals.sugarLimit ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {Math.round(totals.sugar * 10) / 10}g / {goals.sugarLimit}g
              {suppTotals.sugar > 0
                ? ` (${Math.round(foodTotals.sugar * 10) / 10} + ${suppTotals.sugar}s)`
                : ''}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-amber-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                totals.sugar > goals.sugarLimit ? 'bg-amber-600' : 'bg-amber-400'
              }`}
              style={{
                width: `${Math.min(100, Math.round((totals.sugar / Math.max(1, goals.sugarLimit)) * 100))}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Muscle & Growth Fuel (Always Visible) */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-0.5">
          Muscle &amp; Growth Fuel
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <FuelGaugeCard
            label="Calories (Fuel)"
            value={totals.calories}
            target={fuelTargets.todayCalorieTarget}
            unit="kcal"
            barColor="bg-teal-600"
            trackColor="bg-teal-100"
            subLabel={
              fuelTargets.workoutBonusKcal > 0
                ? `Base ${fuelTargets.baseCalories} + ${fuelTargets.dailySurplusKcal} surplus + ${fuelTargets.workoutBonusKcal} workout`
                : fuelTargets.dailySurplusKcal > 0
                  ? `Base ${fuelTargets.baseCalories} + ${fuelTargets.dailySurplusKcal} surplus`
                  : `Base ${fuelTargets.baseCalories} kcal`
            }
          />
          <FuelGaugeCard
            label="Protein (Floor)"
            value={totals.protein}
            target={fuelTargets.proteinGoal}
            unit="g"
            barColor="bg-indigo-600"
            trackColor="bg-indigo-100"
            helperNote={formatProteinPacing(totals.protein, fuelTargets.proteinGoal)}
          />
          <FuelGaugeCard
            label="Carbs (Energy)"
            value={totals.carbs}
            target={fuelTargets.todayCarbTarget}
            unit="g"
            barColor="bg-sky-600"
            trackColor="bg-sky-100"
            subLabel={
              fuelTargets.workoutBonusCarbs > 0
                ? `Base ${fuelTargets.baseCarbs}g + ${fuelTargets.workoutBonusCarbs}g workout`
                : `Base ${fuelTargets.baseCarbs}g`
            }
          />
          <FuelGaugeCard
            label="Fat (Min)"
            value={totals.fat}
            target={fuelTargets.fatGoal}
            unit="g"
            barColor="bg-amber-500"
            trackColor="bg-amber-100"
            helperNote={
              totals.fat >= fuelTargets.fatGoal
                ? 'Healthy fats target met'
                : `${Math.round((fuelTargets.fatGoal - totals.fat) * 10) / 10}g left today`
            }
          />
        </div>
      </div>

      {/* Activity, Steps & Workouts Overview Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Dumbbell className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Activity &amp; Workouts
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setWorkoutType(dayHealthMetric?.workoutType || 'Cross Training');
                setWorkoutMinutes(
                  dayHealthMetric?.workoutMinutes
                    ? String(dayHealthMetric.workoutMinutes)
                    : '45',
                );
                setWorkoutCalories(
                  dayHealthMetric?.workoutCalories
                    ? String(dayHealthMetric.workoutCalories)
                    : '350',
                );
                setWorkoutModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold"
            >
              <Plus className="w-3 h-3" />
              Workout
            </button>
            {onGoToWorkouts && (
              <button
                type="button"
                onClick={onGoToWorkouts}
                className="text-[11px] font-bold text-teal-700 hover:underline"
              >
                Full Tab &rarr;
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="p-2 rounded-xl bg-rose-50/70 border border-rose-100 space-y-1">
            <p className="text-[10px] font-semibold text-rose-700 flex items-center gap-1">
              <Footprints className="w-3 h-3" />
              Steps
            </p>
            <p className="text-sm font-extrabold text-slate-900 leading-tight">
              {(dayHealthMetric?.steps ?? 0).toLocaleString()}
            </p>
            <div className="h-1.5 rounded-full bg-rose-100 overflow-hidden">
              <div
                className="h-full bg-rose-500 rounded-full"
                style={{
                  width: `${Math.min(100, Math.round(((dayHealthMetric?.steps ?? 0) / 8000) * 100))}%`,
                }}
              />
            </div>
          </div>

          <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100 space-y-0.5">
            <p className="text-[10px] font-semibold text-emerald-700 flex items-center gap-1">
              <Dumbbell className="w-3 h-3" />
              Workout
            </p>
            {fuelTargets.workoutMinutes > 0 || fuelTargets.workoutCalories > 0 ? (
              <>
                <p className="text-xs font-extrabold text-slate-900 leading-tight truncate">
                  {fuelTargets.workoutType || 'Workout'}
                </p>
                <p className="text-[10px] font-bold text-emerald-800">
                  {fuelTargets.workoutMinutes}m · {fuelTargets.workoutCalories} kcal
                </p>
              </>
            ) : (
              <p className="text-xs font-bold text-slate-400 pt-0.5">Rest Day</p>
            )}
          </div>

          <div className="p-2 rounded-xl bg-indigo-50/70 border border-indigo-100 space-y-0.5">
            <p className="text-[10px] font-semibold text-indigo-700 flex items-center gap-1">
              <Moon className="w-3 h-3" />
              Sleep
            </p>
            <p className="text-sm font-extrabold text-slate-900 leading-tight">
              {dayHealthMetric?.sleepHours !== undefined
                ? `${dayHealthMetric.sleepHours}h`
                : '—'}
            </p>
            <p className="text-[10px] text-indigo-700 font-medium">
              {dayHealthMetric?.sleepHours !== undefined ? 'Logged' : 'No data'}
            </p>
          </div>
        </div>
      </div>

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

      {/* Manual Paste Apple Health JSON Fallback Modal */}
      {pasteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handlePasteImportSubmit(e)}
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Paste Apple Health Text
                </h3>
                <p className="text-[11px] text-slate-500">
                  Paste what your Shortcut copied (simple lines or JSON).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasteModalOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {pasteModalError && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                {pasteModalError}
              </div>
            )}
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`steps: 7420\ncalories: 380\nwater: 64\nweight: 145.5`}
              className="w-full p-2.5 rounded-xl border border-slate-300 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPasteModalOpen(false);
                  onOpenAppleHealthSetup?.();
                }}
                className="px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Setup Guide
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
              >
                Import Health Data
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Quick-Log Workout Modal */}
      {workoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveManualWorkout(e)}
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <Dumbbell className="w-4 h-4 text-teal-700" />
                  Log Workout ({formatShortDate(selectedDateStr)})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Fallback when a workout wasn&apos;t synced from Apple Watch.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWorkoutModalOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WORKOUT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setWorkoutType(preset)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                    workoutType === preset
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Workout Type
              </label>
              <input
                type="text"
                value={workoutType}
                onChange={(e) => setWorkoutType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Minutes
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={workoutMinutes}
                  onChange={(e) => setWorkoutMinutes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Active Calories (kcal)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={workoutCalories}
                  onChange={(e) => setWorkoutCalories(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setWorkoutModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
              >
                Save Workout
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
