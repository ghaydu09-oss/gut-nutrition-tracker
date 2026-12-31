import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Droplets,
  Dumbbell,
  FileSpreadsheet,
  FileText,
  Footprints,
  HeartPulse,
  Info,
  LayoutDashboard,
  Loader2,
  Moon,
  Pencil,
  Pill,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Utensils,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import type {
  BowelLog,
  DraftFoodReview,
  FoodLog,
  Medication,
  MedLog,
} from '../db/types';
import {
  formatDateTimeShort,
  formatDisplayDate,
  formatRelativeDuration,
  formatShortDate,
  formatTime,
  getDateRangeStrings,
  getLocalDateStr,
  shiftDateStr,
  timestampForDateStr,
} from '../utils/dateUtils';
import { analyzeRecentLogs } from '../services/gutSuggestions';
import { formatWeight, fromLbs, toLbs } from '../services/weightImport';
import {
  buildMedLogEntry,
  extractLoggedMicronutrients,
  formatNutritionBadge,
  safeNum,
  sumMedLogNutrition,
} from '../utils/supplementNutrition';
import { exportCsvReport, exportDoctorPdf } from '../services/reportExport';
import type { SyncStatus } from '../hooks/useAccountAutoSync';
import { formatDaySummary, importAppleHealthText } from '../services/appleHealth';
import { computeDailyFuelTargets, formatProteinPacing } from '../utils/muscleFuel';
import { BristolSvg, getBristolInfo } from './BristolIcons';
import { FoodReviewCard } from './FoodReviewCard';
import { LogFoodTab } from './LogFoodTab';
import { GutLogTab } from './GutLogTab';
import { WorkoutsTab } from './WorkoutsTab';
import { SymptomChecker } from './SymptomChecker';
import { MedsTab } from './MedsTab';
import { TrendsTab } from './TrendsTab';
import { WeightImportModal } from './WeightImportModal';

type DesktopSection = 'overview' | 'food' | 'gut' | 'workouts' | 'meds' | 'trends';

interface DesktopViewProps {
  selectedDateStr: string;
  onDateChange: (dateStr: string) => void;
  onOpenSettings: () => void;
  onSwitchToMobile: () => void;
  onNotify: (msg: string) => void;
  isOnline: boolean;
  syncEnabled: boolean;
  syncing: boolean;
  syncStatus: SyncStatus;
  onSyncNow: () => void;
  lastSyncedAt: string | null;
  accountEmail?: string | null;
  onOpenAuth?: () => void;
}

type TimelineItem =
  | { kind: 'food'; ts: number; data: FoodLog }
  | { kind: 'bowel'; ts: number; data: BowelLog }
  | { kind: 'med'; ts: number; data: MedLog };

const NAV_TABS: Array<{
  id: DesktopSection;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: LayoutDashboard },
  { id: 'food', label: 'Log Food', shortLabel: 'Food', icon: UtensilsCrossed },
  { id: 'gut', label: 'Gut & Symptoms', shortLabel: 'Gut', icon: HeartPulse },
  { id: 'workouts', label: 'Workouts & Activity', shortLabel: 'Workouts', icon: Dumbbell },
  { id: 'meds', label: 'Pills', shortLabel: 'Pills', icon: Pill },
  { id: 'trends', label: 'Trends & Export', shortLabel: 'Trends', icon: BarChart3 },
];

export function DesktopView({
  selectedDateStr,
  onDateChange,
  onOpenSettings,
  onSwitchToMobile,
  onNotify,
  isOnline,
  syncEnabled,
  syncing,
  syncStatus,
  onSyncNow,
  lastSyncedAt,
  accountEmail,
  onOpenAuth,
}: DesktopViewProps) {
  const [section, setSection] = useState<DesktopSection>('overview');
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(14);
  const [focusedDayStr, setFocusedDayStr] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'pdf' | 'csv' | null>(null);
  const [editingFood, setEditingFood] = useState<DraftFoodReview | null>(null);
  const [weightImportOpen, setWeightImportOpen] = useState(false);
  const [showWeightForm, setShowWeightForm] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [healthSyncing, setHealthSyncing] = useState(false);
  const [nudgeDismissedDate, setNudgeDismissedDate] = useState<string | null>(null);

  const today = getLocalDateStr();
  const rangeDates = useMemo(() => getDateRangeStrings(rangeDays, today), [rangeDays, today]);
  const startDateStr = rangeDates[0];
  const endDateStr = rangeDates[rangeDates.length - 1];
  const insightsStart = shiftDateStr(today, -6);

  const goals = useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const weightUnit = goals.weightUnit ?? 'lb';

  const dayFoods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const dayWaters =
    useLiveQuery(
      () => db.waterLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const dayBowels =
    useLiveQuery(
      () => db.bowelLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const dayMedLogs =
    useLiveQuery(
      () => db.medLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];
  const dayHealthMetric = useLiveQuery(
    () => db.healthMetrics.where('dateStr').equals(selectedDateStr).first(),
    [selectedDateStr],
  );

  const rangeFoods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const rangeWaters =
    useLiveQuery(
      () => db.waterLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const rangeBowels =
    useLiveQuery(
      () => db.bowelLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const rangeMedLogs =
    useLiveQuery(
      () => db.medLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const rangeWeights =
    useLiveQuery(
      () => db.weightLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const rangeHealth =
    useLiveQuery(
      () => db.healthMetrics.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];

  const meds = useLiveQuery(() => db.medications.toArray(), []) ?? [];
  const recentBowels =
    useLiveQuery(
      () => db.bowelLogs.orderBy('timestamp').reverse().limit(12).toArray(),
      [],
    ) ?? [];
  const latestWeights =
    useLiveQuery(
      () => db.weightLogs.orderBy('timestamp').reverse().limit(1).toArray(),
      [],
    ) ?? [];

  const foods7 = useMemo(
    () => rangeFoods.filter((f) => f.dateStr >= insightsStart && f.dateStr <= today),
    [rangeFoods, insightsStart, today],
  );
  const waters7 = useMemo(
    () => rangeWaters.filter((w) => w.dateStr >= insightsStart && w.dateStr <= today),
    [rangeWaters, insightsStart, today],
  );
  const bowels7 = useMemo(
    () => rangeBowels.filter((b) => b.dateStr >= insightsStart && b.dateStr <= today),
    [rangeBowels, insightsStart, today],
  );

  const { insights } = useMemo(
    () =>
      analyzeRecentLogs({
        foods: foods7,
        waters: waters7,
        bowels: bowels7,
        goals,
        lastBmTimestamp: recentBowels[0]?.timestamp,
      }),
    [foods7, waters7, bowels7, goals, recentBowels],
  );

  const foodTotals = dayFoods.reduce(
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
  const suppTotals = sumMedLogNutrition(dayMedLogs);
  const totals = {
    fiber: Math.round((foodTotals.fiber + suppTotals.fiber) * 10) / 10,
    sugar: Math.round((foodTotals.sugar + suppTotals.sugar) * 10) / 10,
    carbs: Math.round((foodTotals.carbs + suppTotals.carbs) * 10) / 10,
    calories: Math.round(foodTotals.calories + suppTotals.calories),
    protein: Math.round(foodTotals.protein * 10) / 10,
    fat: Math.round(foodTotals.fat * 10) / 10,
  };
  const waterTotal = Math.round(dayWaters.reduce((s, w) => s + w.ounces, 0) * 10) / 10;
  const fuelTargets = computeDailyFuelTargets(goals, dayHealthMetric);
  const healthSummary = dayHealthMetric ? formatDaySummary(dayHealthMetric) : '';
  const showPostWorkoutNudge =
    fuelTargets.workoutMinutes > 0 &&
    nudgeDismissedDate !== selectedDateStr &&
    (totals.protein < fuelTargets.proteinGoal ||
      totals.calories < fuelTargets.todayCalorieTarget);

  const handleDesktopHealthClipboardSync = async () => {
    setHealthSyncing(true);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onNotify('Clipboard is empty. Copy your Apple Health JSON first.');
        return;
      }
      const res = await importAppleHealthText(text, 'Clipboard');
      onNotify(res.summaryText);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Could not read Apple Health JSON from clipboard.',
      );
    } finally {
      setHealthSyncing(false);
    }
  };

  const prnMedIds = useMemo(
    () => new Set(meds.filter((m) => m.scheduleType === 'as_needed').map((m) => m.id)),
    [meds],
  );

  const daySeries = useMemo(() => {
    return rangeDates.map((dateStr) => {
      const df = rangeFoods.filter((f) => f.dateStr === dateStr);
      const dw = rangeWaters.filter((w) => w.dateStr === dateStr);
      const dbm = rangeBowels.filter((b) => b.dateStr === dateStr);
      const dm = rangeMedLogs.filter((m) => m.dateStr === dateStr);
      const supp = sumMedLogNutrition(dm);
      const foodFiber = Math.round(df.reduce((s, f) => s + safeNum(f.fiber), 0) * 10) / 10;
      const suppFiber = supp.fiber;
      return {
        dateStr,
        label: formatShortDate(dateStr),
        foodFiber,
        suppFiber,
        fiber: Math.round((foodFiber + suppFiber) * 10) / 10,
        sugar: Math.round((df.reduce((s, f) => s + safeNum(f.sugar), 0) + supp.sugar) * 10) / 10,
        water: Math.round(dw.reduce((s, w) => s + safeNum(w.ounces), 0) * 10) / 10,
        bowels: dbm,
        meds: dm,
        prnCount: dm.filter((m) => prnMedIds.has(m.medId)).length,
        micros: extractLoggedMicronutrients(dm),
      };
    });
  }, [rangeDates, rangeFoods, rangeWaters, rangeBowels, rangeMedLogs, prnMedIds]);

  const focusedDay = daySeries.find((d) => d.dateStr === focusedDayStr) ?? null;

  const weightChartData = useMemo(() => {
    const byDate = new Map<string, number>();
    const sorted = [...rangeWeights].sort((a, b) => a.timestamp - b.timestamp);
    for (const w of sorted) byDate.set(w.dateStr, w.weightLbs);
    return Array.from(byDate.entries()).map(([dateStr, weightLbs]) => ({
      dateStr,
      label: formatShortDate(dateStr),
      weight: fromLbs(weightLbs, weightUnit),
      weightLbs,
    }));
  }, [rangeWeights, weightUnit]);

  const latestWeightLbs =
    weightChartData.length > 0
      ? weightChartData[weightChartData.length - 1].weightLbs
      : latestWeights[0]?.weightLbs;
  const weightDelta =
    weightChartData.length >= 2
      ? Math.round(
          (fromLbs(weightChartData[weightChartData.length - 1].weightLbs, weightUnit) -
            fromLbs(weightChartData[0].weightLbs, weightUnit)) *
            10,
        ) / 10
      : null;

  const activeDailyMeds = meds.filter((m) => m.active && m.scheduleType === 'daily');
  const activePrnMeds = meds.filter((m) => m.active && m.scheduleType === 'as_needed');
  const remainingDailyMeds = activeDailyMeds.filter(
    (m) => m.id && !dayMedLogs.some((l) => l.medId === m.id),
  );

  const makeTs = () => {
    const now = new Date();
    return selectedDateStr === today
      ? Date.now()
      : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
  };

  const addWater = async (oz: number) => {
    await db.waterLogs.add({ ounces: oz, timestamp: makeTs(), dateStr: selectedDateStr });
    onNotify(`+${oz} oz water logged`);
  };

  const undoLastWater = async () => {
    if (!dayWaters.length) return;
    const latest = [...dayWaters].sort((a, b) => b.timestamp - a.timestamp)[0];
    if (latest?.id) {
      await db.waterLogs.delete(latest.id);
      onNotify(`Removed ${latest.ounces} oz water`);
    }
  };

  const toggleDailyMed = async (med: Medication) => {
    if (!med.id) return;
    const existing = dayMedLogs.filter((l) => l.medId === med.id);
    if (existing.length) {
      await Promise.all(
        existing.map((l) => (l.id ? db.medLogs.delete(l.id) : Promise.resolve())),
      );
      onNotify(`Unchecked ${med.name}`);
    } else {
      await db.medLogs.add(
        buildMedLogEntry(med as Medication & { id: number }, {
          timestamp: makeTs(),
          dateStr: selectedDateStr,
          quantity: 1,
        }),
      );
      onNotify(`Logged ${med.name}`);
    }
  };

  const takeAllDailyMeds = async () => {
    if (remainingDailyMeds.length === 0) return;
    const ts = makeTs();
    await db.medLogs.bulkAdd(
      remainingDailyMeds
        .filter((m): m is Medication & { id: number } => typeof m.id === 'number')
        .map((m) => buildMedLogEntry(m, { timestamp: ts, dateStr: selectedDateStr, quantity: 1 })),
    );
    onNotify(
      `Logged ${remainingDailyMeds.length} daily medication${remainingDailyMeds.length === 1 ? '' : 's'}`,
    );
  };

  const logPrnMed = async (med: Medication) => {
    if (!med.id) return;
    await db.medLogs.add(
      buildMedLogEntry(med as Medication & { id: number }, {
        timestamp: makeTs(),
        dateStr: selectedDateStr,
        quantity: 1,
      }),
    );
    onNotify(`Logged ${med.name}`);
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
      timestamp: makeTs(),
      weightLbs: toLbs(val, weightUnit),
      source: 'manual',
    });
    setWeightInput('');
    setShowWeightForm(false);
    onNotify(`Logged weight: ${val} ${weightUnit}`);
  };

  const handleExport = async (kind: 'pdf' | 'csv') => {
    setExporting(kind);
    try {
      if (kind === 'pdf') {
        await exportDoctorPdf(startDateStr, endDateStr);
        onNotify(`Exported ${rangeDays}-day Doctor Summary PDF`);
      } else {
        await exportCsvReport(startDateStr, endDateStr);
        onNotify(`Exported ${rangeDays}-day CSV report`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  const timeline: TimelineItem[] = [
    ...dayFoods.map((f): TimelineItem => ({ kind: 'food', ts: f.timestamp, data: f })),
    ...dayBowels.map((b): TimelineItem => ({ kind: 'bowel', ts: b.timestamp, data: b })),
    ...dayMedLogs.map((m): TimelineItem => ({ kind: 'med', ts: m.timestamp, data: m })),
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

  const pct = (val: number, goal: number) =>
    Math.min(100, Math.round((val / Math.max(1, goal)) * 100));
  const sugarOver = totals.sugar > goals.sugarLimit;
  const lastBm = recentBowels[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Desktop Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-5 h-16 flex items-center justify-between gap-2 lg:gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src={`${import.meta.env.BASE_URL}favicon.svg`}
              alt="GutTracker logo"
              className="w-8 h-8 lg:w-9 lg:h-9 rounded-xl"
            />
            <div className="flex items-center gap-2">
              <h1 className="text-base lg:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
                Gut &amp; Nutrition
              </h1>
              <span className="hidden xl:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                Desktop
              </span>
            </div>
          </div>

          <nav
            aria-label="Desktop primary"
            className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0"
          >
            {NAV_TABS.map(({ id, label, shortLabel, icon: Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`px-2.5 xl:px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-white text-teal-800 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="xl:hidden">{shortLabel}</span>
                  <span className="hidden xl:inline">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
            {!isOnline && !syncEnabled && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold whitespace-nowrap">
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Offline</span>
              </span>
            )}
            {syncEnabled ? (
              <button
                type="button"
                disabled={syncing || syncStatus === 'syncing' || !isOnline}
                onClick={onSyncNow}
                className={`inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap transition-colors disabled:opacity-70 ${
                  syncStatus === 'syncing'
                    ? 'bg-teal-50 border-teal-200 text-teal-800'
                    : syncStatus === 'synced'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
                title={
                  lastSyncedAt
                    ? `Auto-syncs every minute. Click to sync now.\nLast synced: ${new Date(lastSyncedAt).toLocaleString()}`
                    : 'Auto-syncs every minute. Click to sync now.'
                }
              >
                {syncStatus === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    Syncing...
                  </>
                ) : syncStatus === 'synced' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Synced
                  </>
                ) : (
                  <>
                    {isOnline ? (
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    Not synced
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth ?? onOpenSettings}
                className="inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-semibold whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">Sign In</span>
              </button>
            )}
            {accountEmail && (
              <span
                className="hidden xl:inline-block text-[11px] font-medium text-slate-500 max-w-[140px] truncate"
                title={accountEmail}
              >
                {accountEmail}
              </span>
            )}
            <button
              type="button"
              onClick={onSwitchToMobile}
              className="inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
              title="Switch to Mobile View"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Mobile</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="p-2 rounded-xl text-slate-600 hover:bg-slate-100"
              aria-label="Open Settings"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-nav bar on narrow viewports accessing /desktop */}
        <div className="flex md:hidden items-center gap-1 px-4 pb-2 overflow-x-auto">
          {NAV_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 ${
                section === id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-5 py-6">
        {section === 'food' && (
          <div className="max-w-3xl mx-auto">
            <LogFoodTab
              selectedDateStr={selectedDateStr}
              onOpenSettings={onOpenSettings}
              onNotify={onNotify}
            />
          </div>
        )}

        {section === 'gut' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <GutLogTab selectedDateStr={selectedDateStr} onNotify={onNotify} />
            <div className="bg-slate-50">
              <SymptomChecker />
            </div>
          </div>
        )}

        {section === 'workouts' && (
          <div className="max-w-4xl mx-auto">
            <WorkoutsTab
              selectedDateStr={selectedDateStr}
              onDateChange={onDateChange}
              onNotify={onNotify}
              onOpenAppleHealthSetup={onOpenSettings}
            />
          </div>
        )}

        {section === 'meds' && (
          <div className="max-w-4xl mx-auto">
            <MedsTab
              selectedDateStr={selectedDateStr}
              onNotify={onNotify}
              onOpenSettings={onOpenSettings}
            />
          </div>
        )}

        {section === 'trends' && (
          <div className="max-w-5xl mx-auto">
            <TrendsTab onNotify={onNotify} />
          </div>
        )}

        {section === 'overview' && (
          <div className="space-y-6">
            {/* Overview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDateChange(shiftDateStr(selectedDateStr, -1))}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-700"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="min-w-[140px] text-center">
                  <p className="text-base font-bold text-slate-900 leading-tight">
                    {formatDisplayDate(selectedDateStr)}
                  </p>
                  <p className="text-[11px] text-slate-500">{selectedDateStr}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDateChange(shiftDateStr(selectedDateStr, 1))}
                  className="p-2 rounded-xl hover:bg-slate-100 text-slate-700"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                {selectedDateStr !== today && (
                  <button
                    type="button"
                    onClick={() => onDateChange(today)}
                    className="px-3 py-1.5 rounded-lg bg-teal-50 text-teal-800 text-xs font-semibold"
                  >
                    Jump to Today
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex bg-slate-100 rounded-xl p-0.5">
                  {([7, 14, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setRangeDays(d)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                        rangeDays === d
                          ? 'bg-white text-teal-800 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('pdf')}
                  className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {exporting === 'pdf' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  Doctor PDF
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExport('csv')}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {exporting === 'csv' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                  )}
                  Export CSV
                </button>
              </div>
            </div>

            {/* Apple Health Sync Bar */}
            {dayHealthMetric ? (
              <div className="flex items-center justify-between gap-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <p className="text-emerald-950 font-medium truncate">
                    Apple Health synced at {formatTime(dayHealthMetric.updatedAt)}
                    {healthSummary ? ` · ${healthSummary}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={healthSyncing}
                  onClick={() => void handleDesktopHealthClipboardSync()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 font-semibold hover:bg-emerald-100 shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${healthSyncing ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            ) : (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs shadow-sm border ${
                  selectedDateStr === today
                    ? 'bg-amber-50/90 border-amber-200'
                    : 'bg-white border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      selectedDateStr === today ? 'bg-amber-500' : 'bg-slate-300'
                    }`}
                  />
                  <span
                    className={`font-medium ${
                      selectedDateStr === today ? 'text-amber-950 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    {selectedDateStr === today
                      ? "Reminder: Apple Health hasn't synced today"
                      : `Apple Health not synced (${formatShortDate(selectedDateStr)})`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={healthSyncing}
                  onClick={() => void handleDesktopHealthClipboardSync()}
                  className="px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"
                >
                  {healthSyncing ? 'Syncing...' : 'Sync from Clipboard'}
                </button>
              </div>
            )}

            {/* Post-Workout Fuel Nudge */}
            {showPostWorkoutNudge && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-emerald-950">
                  <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Dumbbell className="w-4 h-4" />
                  </span>
                  <p>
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
                  className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100 shrink-0"
                  aria-label="Dismiss workout nudge"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Row 1: 5 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
              {/* Fiber */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-500">Fiber</p>
                <p className="text-2xl font-extrabold text-emerald-700">
                  {Math.round(totals.fiber * 10) / 10}
                  <span className="text-xs font-semibold text-slate-500 ml-1">
                    / {goals.fiberGoal}g
                  </span>
                </p>
                <div className="h-2 rounded-full bg-emerald-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full transition-all"
                    style={{ width: `${pct(totals.fiber, goals.fiberGoal)}%` }}
                  />
                </div>
                <p className="text-[11px] font-medium text-slate-500">
                  {pct(totals.fiber, goals.fiberGoal)}% of daily goal
                  {suppTotals.fiber > 0
                    ? ` (${Math.round(foodTotals.fiber * 10) / 10}g + ${suppTotals.fiber}g supp)`
                    : ''}
                </p>
              </div>

              {/* Sugar */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-500">Sugar</p>
                <p
                  className={`text-2xl font-extrabold ${
                    sugarOver ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  {Math.round(totals.sugar * 10) / 10}
                  <span className="text-xs font-semibold text-slate-500 ml-1">
                    / {goals.sugarLimit}g
                  </span>
                </p>
                <div
                  className={`h-2 rounded-full overflow-hidden ${
                    sugarOver ? 'bg-red-100' : 'bg-amber-100'
                  }`}
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      sugarOver ? 'bg-red-600' : 'bg-amber-500'
                    }`}
                    style={{ width: `${pct(totals.sugar, goals.sugarLimit)}%` }}
                  />
                </div>
                <p
                  className={`text-[11px] font-medium ${
                    sugarOver ? 'text-red-600' : 'text-slate-500'
                  }`}
                >
                  {sugarOver
                    ? `Over ${goals.sugarLimit}g limit`
                    : `${pct(totals.sugar, goals.sugarLimit)}% of limit`}
                </p>
              </div>

              {/* Carbs + secondary macros */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-500">Carbs</p>
                <p className="text-2xl font-extrabold text-sky-700">
                  {Math.round(totals.carbs * 10) / 10}
                  <span className="text-xs font-semibold text-slate-500 ml-1">
                    / {goals.carbsGoal}g
                  </span>
                </p>
                <div className="h-2 rounded-full bg-sky-100 overflow-hidden">
                  <div
                    className="h-full bg-sky-600 rounded-full transition-all"
                    style={{ width: `${pct(totals.carbs, goals.carbsGoal)}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500">
                  {Math.round(totals.calories)} cal · {Math.round(totals.protein)}g P ·{' '}
                  {Math.round(totals.fat)}g F
                </p>
              </div>

              {/* Water */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                    <Droplets className="w-3.5 h-3.5 text-cyan-600" />
                    Water
                  </p>
                  <button
                    type="button"
                    disabled={!dayWaters.length}
                    onClick={() => void undoLastWater()}
                    className="text-[10px] font-semibold text-slate-400 hover:text-slate-700 flex items-center gap-0.5 disabled:opacity-40"
                  >
                    <Undo2 className="w-3 h-3" />
                    Undo
                  </button>
                </div>
                <p className="text-2xl font-extrabold text-cyan-700">
                  {waterTotal}
                  <span className="text-xs font-semibold text-slate-500 ml-1">
                    / {goals.waterGoal} oz
                  </span>
                </p>
                <div className="grid grid-cols-3 gap-1 pt-0.5">
                  {[8, 12, 16].map((oz) => (
                    <button
                      key={oz}
                      type="button"
                      onClick={() => void addWater(oz)}
                      className="py-1 rounded-lg bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 text-cyan-900 text-[11px] font-bold"
                    >
                      +{oz}
                    </button>
                  ))}
                </div>
              </div>

              {/* Weight */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                    <Scale className="w-3.5 h-3.5 text-teal-700" />
                    Weight
                  </p>
                  {weightDelta !== null && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        weightDelta < 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : weightDelta > 0
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {weightDelta > 0 ? '+' : ''}
                      {weightDelta} {weightUnit}
                    </span>
                  )}
                </div>
                <p className="text-2xl font-extrabold text-slate-900">
                  {latestWeightLbs !== undefined
                    ? formatWeight(latestWeightLbs, weightUnit)
                    : '—'}
                </p>
                {showWeightForm ? (
                  <form onSubmit={(e) => void saveQuickWeight(e)} className="flex gap-1">
                    <input
                      type="number"
                      step="0.1"
                      value={weightInput}
                      onChange={(e) => setWeightInput(e.target.value)}
                      placeholder={weightUnit}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 text-xs"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 rounded-lg bg-teal-700 text-white text-xs font-semibold"
                    >
                      Save
                    </button>
                  </form>
                ) : (
                  <div className="flex gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setShowWeightForm(true)}
                      className="flex-1 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold"
                    >
                      + Log
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeightImportOpen(true)}
                      className="flex-1 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Upload className="w-3 h-3" />
                      Import
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Row 1b: Muscle & Growth Fuel Gauges (Always Visible Alongside Gut Health) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Calories (Fuel)',
                  val: Math.round(totals.calories),
                  target: fuelTargets.todayCalorieTarget,
                  unit: 'kcal',
                  bar: 'bg-teal-600',
                  track: 'bg-teal-100',
                  note:
                    fuelTargets.workoutBonusKcal > 0
                      ? `Base ${fuelTargets.baseCalories} + ${fuelTargets.dailySurplusKcal} surplus + ${fuelTargets.workoutBonusKcal} workout`
                      : fuelTargets.dailySurplusKcal > 0
                        ? `Base ${fuelTargets.baseCalories} + ${fuelTargets.dailySurplusKcal} surplus`
                        : `Base ${fuelTargets.baseCalories} kcal`,
                },
                {
                  label: 'Protein (Floor)',
                  val: Math.round(totals.protein * 10) / 10,
                  target: fuelTargets.proteinGoal,
                  unit: 'g',
                  bar: 'bg-indigo-600',
                  track: 'bg-indigo-100',
                  note: formatProteinPacing(totals.protein, fuelTargets.proteinGoal),
                },
                {
                  label: 'Carbs (Energy)',
                  val: Math.round(totals.carbs * 10) / 10,
                  target: fuelTargets.todayCarbTarget,
                  unit: 'g',
                  bar: 'bg-sky-600',
                  track: 'bg-sky-100',
                  note:
                    fuelTargets.workoutBonusCarbs > 0
                      ? `Base ${fuelTargets.baseCarbs}g + ${fuelTargets.workoutBonusCarbs}g workout`
                      : `Base ${fuelTargets.baseCarbs}g`,
                },
                {
                  label: 'Fat (Min)',
                  val: Math.round(totals.fat * 10) / 10,
                  target: fuelTargets.fatGoal,
                  unit: 'g',
                  bar: 'bg-amber-500',
                  track: 'bg-amber-100',
                  note:
                    totals.fat >= fuelTargets.fatGoal
                      ? 'Healthy fats target met'
                      : `${Math.round((fuelTargets.fatGoal - totals.fat) * 10) / 10}g left today`,
                },
              ].map((g) => {
                const met = g.val >= g.target;
                const fillPct = Math.min(100, Math.round((g.val / Math.max(1, g.target)) * 100));
                return (
                  <div
                    key={g.label}
                    className={`bg-white rounded-2xl border shadow-sm p-4 space-y-2 ${
                      met ? 'border-emerald-300' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-600">{g.label}</p>
                      {met ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" />
                          Met
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-slate-500">{fillPct}%</span>
                      )}
                    </div>
                    <p className="text-xl font-extrabold text-slate-900">
                      {g.val}
                      <span className="text-xs font-semibold text-slate-400 ml-1">
                        / {g.target} {g.unit}
                      </span>
                    </p>
                    <div className={`h-2 rounded-full overflow-hidden ${g.track}`}>
                      <div
                        className={`h-full rounded-full transition-all ${
                          met ? 'bg-emerald-500' : g.bar
                        }`}
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-medium text-teal-700 leading-snug">
                      {g.note}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Row 1c: Activity, Steps & Workouts Overview */}
            {(() => {
              const todaySteps = dayHealthMetric?.steps ?? 0;
              const stepPct = Math.min(100, Math.round((todaySteps / 8000) * 100));
              const woRows = rangeHealth.filter(
                (m) => (m.workoutMinutes ?? 0) > 0 || (m.workoutCalories ?? 0) > 0,
              );
              const totalWoMin = woRows.reduce((s, m) => s + (m.workoutMinutes ?? 0), 0);
              const stepRows = rangeHealth.filter((m) => (m.steps ?? 0) > 0);
              const avgSteps = stepRows.length
                ? Math.round(stepRows.reduce((s, m) => s + (m.steps ?? 0), 0) / stepRows.length)
                : 0;

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                    <p className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                      <Footprints className="w-4 h-4 text-rose-600" />
                      Today&apos;s Steps
                    </p>
                    <p className="text-xl font-extrabold text-slate-900">
                      {todaySteps.toLocaleString()}
                      <span className="text-xs font-semibold text-slate-400 ml-1">
                        / 8,000
                      </span>
                    </p>
                    <div className="h-2 rounded-full bg-rose-100 overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full transition-all"
                        style={{ width: `${stepPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">{stepPct}% of daily step goal</p>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                        <Dumbbell className="w-4 h-4 text-emerald-600" />
                        Today&apos;s Workout
                      </p>
                      <button
                        type="button"
                        onClick={() => setSection('workouts')}
                        className="text-[11px] font-bold text-teal-700 hover:underline whitespace-nowrap"
                      >
                        Open Tab &rarr;
                      </button>
                    </div>
                    {fuelTargets.workoutMinutes > 0 || fuelTargets.workoutCalories > 0 ? (
                      <>
                        <p className="text-base font-extrabold text-slate-900 truncate">
                          {fuelTargets.workoutType || 'Workout'}
                        </p>
                        <p className="text-xs font-bold text-emerald-700">
                          {fuelTargets.workoutMinutes} min · {fuelTargets.workoutCalories} kcal
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-lg font-extrabold text-slate-400">Rest Day</p>
                        <p className="text-[11px] text-slate-500">No workout logged today</p>
                      </>
                    )}
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                    <p className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                      <Moon className="w-4 h-4 text-indigo-600" />
                      Sleep
                    </p>
                    <p className="text-xl font-extrabold text-slate-900">
                      {dayHealthMetric?.sleepHours !== undefined
                        ? `${dayHealthMetric.sleepHours}h`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {dayHealthMetric?.sleepHours !== undefined
                        ? dayHealthMetric.sleepHours >= 7
                          ? 'Good recovery night'
                          : 'Short sleep — prioritize rest'
                        : 'Synced via Apple Health'}
                    </p>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
                    <p className="text-xs font-bold text-slate-600">
                      Activity Summary ({rangeDays}d)
                    </p>
                    <p className="text-xl font-extrabold text-slate-900">
                      {woRows.length} workouts
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {totalWoMin} active min ·{' '}
                      {avgSteps ? `${avgSteps.toLocaleString()} avg steps/d` : '— steps'}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Row 2: Wide Correlation Chart + Meds / Last BM / Insights */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Correlation Chart (8 cols) */}
              <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Fiber &amp; Water vs. Bowel Movements ({rangeDays}d)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Click any day marker below to inspect BMs, fiber, water &amp; remedies
                    </p>
                  </div>
                </div>

                <div className="w-full h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={daySeries}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="#e2e8f0"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        yAxisId="fiber"
                        tick={{ fontSize: 11, fill: '#059669' }}
                        axisLine={false}
                        tickLine={false}
                        unit="g"
                      />
                      <YAxis
                        yAxisId="water"
                        orientation="right"
                        tick={{ fontSize: 11, fill: '#0891b2' }}
                        axisLine={false}
                        tickLine={false}
                        unit="oz"
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        yAxisId="fiber"
                        dataKey="foodFiber"
                        name="Food Fiber (g)"
                        stackId="fiber"
                        fill="#10b981"
                        maxBarSize={24}
                      />
                      <Bar
                        yAxisId="fiber"
                        dataKey="suppFiber"
                        name="Supp Fiber (g)"
                        stackId="fiber"
                        fill="#0f766e"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={24}
                      />
                      <Bar
                        yAxisId="water"
                        dataKey="water"
                        name="Water (oz)"
                        fill="#06b6d4"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={24}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                {/* Marker Strip */}
                <div className="border-t border-slate-100 pt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                      Type 1–2 (Hard)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                      Type 3–4 (Ideal)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-600" />
                      Type 5–7 (Loose)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Pill className="w-3.5 h-3.5 text-amber-600" />
                      As-needed Remedy
                    </span>
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div
                      className="grid gap-1 min-w-[420px]"
                      style={{
                        gridTemplateColumns: `repeat(${rangeDays}, minmax(22px, 1fr))`,
                      }}
                    >
                      {daySeries.map((day) => {
                        const isFocused = focusedDayStr === day.dateStr;
                        return (
                          <button
                            key={day.dateStr}
                            type="button"
                            onClick={() =>
                              setFocusedDayStr(isFocused ? null : day.dateStr)
                            }
                            className={`flex flex-col items-center gap-1 py-1.5 rounded-lg border transition-colors ${
                              isFocused
                                ? 'border-teal-600 bg-teal-50'
                                : 'border-transparent hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-h-[26px] flex flex-col items-center justify-end gap-0.5">
                              {day.bowels.length === 0 ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-200" />
                              ) : (
                                day.bowels.map((b, i) => (
                                  <span
                                    key={b.id ?? i}
                                    className="w-4 h-4 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
                                    style={{
                                      backgroundColor: getBristolInfo(b.bristolType)
                                        .dotColor,
                                    }}
                                  >
                                    {b.bristolType}
                                  </span>
                                ))
                              )}
                            </div>
                            <div className="h-3.5 flex items-center justify-center">
                              {day.prnCount > 0 ? (
                                <Pill className="w-3 h-3 text-amber-600" />
                              ) : day.meds.length > 0 ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                              ) : null}
                            </div>
                            <span className="text-[9px] font-medium text-slate-500">
                              {day.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {focusedDay && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap gap-x-6 gap-y-1">
                      <span className="font-bold text-slate-900">
                        {focusedDay.dateStr}
                      </span>
                      <span>
                        <strong>Fiber:</strong> {focusedDay.fiber}g
                        {focusedDay.suppFiber > 0
                          ? ` (${focusedDay.foodFiber}g + ${focusedDay.suppFiber}g supp)`
                          : ''}{' '}
                        · <strong>Sugar:</strong> {focusedDay.sugar}g ·{' '}
                        <strong>Water:</strong> {focusedDay.water} oz
                      </span>
                      <span>
                        <strong>BMs:</strong>{' '}
                        {focusedDay.bowels.length
                          ? focusedDay.bowels
                              .map((b) => `T${b.bristolType}`)
                              .join(', ')
                          : 'None'}
                      </span>
                      <span>
                        <strong>Meds:</strong>{' '}
                        {focusedDay.meds.length
                          ? focusedDay.meds.map((m) => m.medName).join(', ')
                          : 'None'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Last BM + Meds + Insights (4 cols) */}
              <div className="lg:col-span-4 space-y-4">
                {/* Time since last BM */}
                <div className="bg-teal-700 text-white rounded-2xl p-4 shadow-sm flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-teal-100">
                      Time Since Last BM
                    </p>
                    <p className="text-2xl font-extrabold mt-0.5">
                      {lastBm ? formatRelativeDuration(lastBm.timestamp) : 'No logs yet'}
                    </p>
                    {lastBm && (
                      <p className="text-xs text-teal-100 mt-0.5">
                        Type {lastBm.bristolType} · {formatDateTimeShort(lastBm.timestamp)}
                      </p>
                    )}
                  </div>
                  <span className="p-2.5 rounded-xl bg-white/15">
                    <Clock className="w-5 h-5" />
                  </span>
                </div>

                {/* Daily Meds */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Pill className="w-4 h-4 text-teal-700" />
                      Daily Meds
                    </h3>
                    <div className="flex items-center gap-2">
                      {activeDailyMeds.length > 0 && remainingDailyMeds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void takeAllDailyMeds()}
                          className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          Take All ({remainingDailyMeds.length})
                        </button>
                      )}
                      {activeDailyMeds.length > 0 && remainingDailyMeds.length === 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold flex items-center gap-0.5">
                          <Check className="w-3 h-3" />
                          All Taken
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setSection('meds')}
                        className="text-xs font-semibold text-teal-700 hover:underline"
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                  {activeDailyMeds.length === 0 ? (
                    <p className="text-xs text-slate-500">No active daily meds yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeDailyMeds.map((med) => {
                        const taken = dayMedLogs.find((l) => l.medId === med.id);
                        return (
                          <button
                            key={med.id}
                            type="button"
                            onClick={() => void toggleDailyMed(med)}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left text-xs ${
                              taken
                                ? 'bg-teal-50/70 border-teal-300 text-teal-900'
                                : 'bg-slate-50 border-slate-200 text-slate-800 hover:border-teal-300'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                                taken
                                  ? 'bg-teal-700 border-teal-700 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {taken && <Check className="w-3 h-3" />}
                            </span>
                            <span className="font-semibold truncate flex-1">
                              {med.name}
                            </span>
                            {taken && (
                              <span className="text-[10px] text-teal-700 shrink-0">
                                {formatTime(taken.timestamp)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {activePrnMeds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activePrnMeds.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void logPrnMed(m)}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          {m.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Personalized Gut Insights */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-teal-700" />
                      7-Day Gut Insights
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSection('gut')}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      Symptom Checker
                    </button>
                  </div>
                  <div className="space-y-2">
                    {insights.slice(0, 3).map((ins) => {
                      const Icon =
                        ins.severity === 'attention'
                          ? AlertTriangle
                          : ins.severity === 'good'
                            ? CheckCircle2
                            : Info;
                      const color =
                        ins.severity === 'attention'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : ins.severity === 'good'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-slate-50 border-slate-200 text-slate-800';
                      return (
                        <div
                          key={ins.id}
                          className={`rounded-xl border p-2.5 text-xs space-y-0.5 ${color}`}
                        >
                          <div className="flex items-start gap-1.5 font-bold">
                            <Icon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{ins.title}</span>
                          </div>
                          <p className="text-[11px] opacity-90 pl-5">{ins.summary}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Row 3: Timeline + Weight Chart & Bowel History Table */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Selected Day Timeline (6 cols) */}
              <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    {formatDisplayDate(selectedDateStr)} Timeline ({timeline.length})
                  </h3>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSection('food')}
                      className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 text-xs font-semibold"
                    >
                      + Food
                    </button>
                    <button
                      type="button"
                      onClick={() => setSection('gut')}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                    >
                      + BM
                    </button>
                  </div>
                </div>

                {timeline.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Nothing logged for {formatDisplayDate(selectedDateStr)} yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                    {timeline.map((item, idx) => {
                      if (item.kind === 'food') {
                        const f = item.data;
                        return (
                          <li
                            key={`f-${f.id}-${idx}`}
                            className="px-5 py-3 flex items-center gap-3"
                          >
                            {f.photoThumb ? (
                              <img
                                src={f.photoThumb}
                                alt={f.name}
                                className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <span className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                                <Utensils className="w-4 h-4" />
                              </span>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-slate-900 truncate">
                                {f.name}{' '}
                                <span className="text-[11px] font-normal text-slate-400">
                                  · {f.mealType} · {formatTime(f.timestamp)}
                                </span>
                              </p>
                              <p className="text-xs text-slate-500">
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
                            <button
                              type="button"
                              onClick={() => openFoodEdit(f)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                              aria-label="Edit food"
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
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                              aria-label="Delete food"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </li>
                        );
                      }
                      if (item.kind === 'bowel') {
                        const b = item.data;
                        const info = getBristolInfo(b.bristolType);
                        return (
                          <li
                            key={`b-${b.id}-${idx}`}
                            className="px-5 py-3 flex items-center gap-3"
                          >
                            <span
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${info.badgeBg}`}
                            >
                              <BristolSvg type={b.bristolType} className="w-7 h-5" />
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold text-slate-900">
                                Bristol Type {b.bristolType} · {info.categoryLabel}{' '}
                                <span className="text-[11px] font-normal text-slate-400">
                                  · {formatTime(b.timestamp)}
                                </span>
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {b.tags.join(', ') || b.notes || info.label}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (b.id) {
                                  void db.bowelLogs.delete(b.id);
                                  onNotify('Bowel log deleted');
                                }
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                              aria-label="Delete bowel log"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </li>
                        );
                      }
                      const m = item.data;
                      const qty = safeNum(m.quantity) || 1;
                      const nutrBadge = formatNutritionBadge(m.nutritionSnapshot);
                      return (
                        <li
                          key={`m-${m.id}-${idx}`}
                          className="px-5 py-3 flex items-center gap-3"
                        >
                          <span className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                            <Pill className="w-4 h-4" />
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {m.medName}
                              {qty > 1 && (
                                <span className="ml-1 text-teal-700 font-extrabold">
                                  × {qty}
                                </span>
                              )}{' '}
                              {m.dosage && (
                                <span className="font-normal text-slate-500">
                                  · {m.dosage}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {formatTime(m.timestamp)}
                              {nutrBadge && (
                                <span className="ml-1.5 text-emerald-700 font-semibold">
                                  · {nutrBadge}
                                </span>
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (m.id) {
                                void db.medLogs.delete(m.id);
                                onNotify('Dose log deleted');
                              }
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                            aria-label="Delete med log"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Right 6 cols: Weight Chart + Bowel History Table */}
              <div className="lg:col-span-6 space-y-5">
                {/* Weight Line Chart */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Scale className="w-4 h-4 text-teal-700" />
                      Weight Trend ({rangeDays}d)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setWeightImportOpen(true)}
                      className="text-xs font-semibold text-teal-700 hover:underline flex items-center gap-1"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Import Renpho / Apple Health
                    </button>
                  </div>
                  {weightChartData.length >= 2 ? (
                    <div className="w-full h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={weightChartData}
                          margin={{ top: 6, right: 12, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="#e2e8f0"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            domain={['dataMin - 1', 'dataMax + 1']}
                            tick={{ fontSize: 10, fill: '#0f766e' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            formatter={(v: number) => [`${v} ${weightUnit}`, 'Weight']}
                            contentStyle={{
                              borderRadius: '12px',
                              border: '1px solid #cbd5e1',
                              fontSize: '12px',
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="weight"
                            stroke="#0f766e"
                            strokeWidth={2.5}
                            dot={{ r: 3, fill: '#0f766e' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-4 border border-slate-100">
                      Import your Renpho CSV / Apple Health export or log 2+ weights to
                      see the trend chart.
                    </p>
                  )}
                </div>

                {/* Bowel History Table */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      Recent Bowel Movements
                    </h3>
                    <button
                      type="button"
                      onClick={() => setSection('gut')}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      Open Gut Log
                    </button>
                  </div>
                  {recentBowels.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      No bowel movements logged yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-100">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Date / Time</th>
                            <th className="px-4 py-2.5 font-semibold">Bristol</th>
                            <th className="px-4 py-2.5 font-semibold">Symptoms</th>
                            <th className="px-4 py-2.5 font-semibold">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {recentBowels.slice(0, 8).map((b) => {
                            const info = getBristolInfo(b.bristolType);
                            return (
                              <tr key={b.id} className="hover:bg-slate-50/70">
                                <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 font-medium">
                                  {formatDateTimeShort(b.timestamp)}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-bold ${info.badgeBg} ${info.badgeText}`}
                                  >
                                    <BristolSvg
                                      type={b.bristolType}
                                      className="w-5 h-3.5"
                                    />
                                    T{b.bristolType}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 max-w-[160px] truncate">
                                  {b.tags.length ? b.tags.join(', ') : '—'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-500 italic max-w-[160px] truncate">
                                  {b.notes || '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Food Edit Modal on Desktop Overview */}
      {editingFood && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <FoodReviewCard
              draft={editingFood}
              onCancel={() => setEditingFood(null)}
              onSaved={(msg) => {
                setEditingFood(null);
                onNotify(msg);
              }}
            />
          </div>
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
