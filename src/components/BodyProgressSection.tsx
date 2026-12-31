import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Dumbbell,
  Plus,
  Ruler,
  Scale,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import type {
  BodyMeasurement,
  FoodLog,
  HealthMetric,
  UserGoals,
  WeightLog,
  WeightUnit,
} from '../db/types';
import { formatShortDate, getLocalDateStr, timestampForDateStr } from '../utils/dateUtils';
import { formatWeight, fromLbs, toLbs } from '../services/weightImport';
import { computeDailyFuelTargets } from '../utils/muscleFuel';
import { safeNum } from '../utils/supplementNutrition';

interface BodyProgressSectionProps {
  windowDays: 7 | 14;
  dates: string[];
  goals: UserGoals;
  weightUnit: WeightUnit;
  rangeWeights: WeightLog[];
  rangeHealth: HealthMetric[];
  foods: FoodLog[];
  latestWeightFallback?: number;
  onOpenWeightImport: () => void;
  onNotify: (msg: string) => void;
}

const MEASUREMENT_FIELDS: Array<{
  key: keyof Pick<
    BodyMeasurement,
    'hipsGlutesIn' | 'waistIn' | 'thighIn' | 'armIn' | 'chestShouldersIn'
  >;
  label: string;
}> = [
  { key: 'hipsGlutesIn', label: 'Hips / Glutes' },
  { key: 'waistIn', label: 'Waist' },
  { key: 'thighIn', label: 'Thigh' },
  { key: 'armIn', label: 'Arm' },
  { key: 'chestShouldersIn', label: 'Chest / Shoulders' },
];

export function BodyProgressSection({
  windowDays,
  dates,
  goals,
  weightUnit,
  rangeWeights,
  rangeHealth,
  foods,
  latestWeightFallback,
  onOpenWeightImport,
  onNotify,
}: BodyProgressSectionProps) {
  const today = getLocalDateStr();
  const [showAddWeight, setShowAddWeight] = useState(false);
  const [weightInput, setWeightInput] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [mDate, setMDate] = useState(today);
  const [mWeight, setMWeight] = useState('');
  const [mWaist, setMWaist] = useState('');
  const [mHips, setMHips] = useState('');
  const [mThigh, setMThigh] = useState('');
  const [mArm, setMArm] = useState('');
  const [mChest, setMChest] = useState('');
  const [mNotes, setMNotes] = useState('');

  const allMeasurements =
    useLiveQuery(
      () => db.bodyMeasurements.orderBy('dateStr').toArray(),
      [],
    ) ?? [];

  const startDateStr = dates[0];
  const endDateStr = dates[dates.length - 1];

  // Combine weightLogs, bodyMeasurements.weightLbs, and healthMetrics.weightLbs
  const weightChartData = useMemo(() => {
    const byDate = new Map<string, number>();

    for (const h of rangeHealth) {
      if (typeof h.weightLbs === 'number' && h.weightLbs > 0) {
        byDate.set(h.dateStr, h.weightLbs);
      }
    }
    const sortedLogs = [...rangeWeights].sort((a, b) => a.timestamp - b.timestamp);
    for (const w of sortedLogs) {
      byDate.set(w.dateStr, w.weightLbs);
    }
    for (const m of allMeasurements) {
      if (
        m.dateStr >= startDateStr &&
        m.dateStr <= endDateStr &&
        typeof m.weightLbs === 'number' &&
        m.weightLbs > 0
      ) {
        byDate.set(m.dateStr, m.weightLbs);
      }
    }

    const sortedEntries = Array.from(byDate.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );

    return sortedEntries.map(([dateStr, weightLbs], idx) => {
      // 7-day rolling average across available entries within trailing 6 days
      const windowVals: number[] = [];
      const currMs = new Date(`${dateStr}T12:00:00`).getTime();
      for (let j = idx; j >= 0; j--) {
        const [prevDate, prevLbs] = sortedEntries[j];
        const diffDays =
          (currMs - new Date(`${prevDate}T12:00:00`).getTime()) / 86_400_000;
        if (diffDays > 6.5) break;
        windowVals.push(prevLbs);
      }
      const rollingAvgLbs =
        windowVals.reduce((s, v) => s + v, 0) / Math.max(1, windowVals.length);

      return {
        dateStr,
        label: formatShortDate(dateStr),
        weight: fromLbs(weightLbs, weightUnit),
        rollingAvg: fromLbs(rollingAvgLbs, weightUnit),
        weightLbs,
        rollingAvgLbs,
      };
    });
  }, [rangeWeights, rangeHealth, allMeasurements, startDateStr, endDateStr, weightUnit]);

  const latestWeightLbs =
    weightChartData.length > 0
      ? weightChartData[weightChartData.length - 1].weightLbs
      : latestWeightFallback;

  const weeklyRate = useMemo(() => {
    if (weightChartData.length < 2) return null;
    const first = weightChartData[0];
    const last = weightChartData[weightChartData.length - 1];
    const spanDays = Math.max(
      1,
      (new Date(`${last.dateStr}T12:00:00`).getTime() -
        new Date(`${first.dateStr}T12:00:00`).getTime()) /
        86_400_000,
    );
    const delta =
      fromLbs(last.rollingAvgLbs, weightUnit) -
      fromLbs(first.rollingAvgLbs, weightUnit);
    return Math.round((delta / spanDays) * 7 * 100) / 100;
  }, [weightChartData, weightUnit]);

  // Baseline vs. Latest body measurements comparison
  const measurementComparisons = useMemo(() => {
    if (allMeasurements.length === 0) return [];
    return MEASUREMENT_FIELDS.map(({ key, label }) => {
      const vals = allMeasurements.filter(
        (m) => typeof m[key] === 'number' && (m[key] as number) > 0,
      );
      if (vals.length === 0) return null;
      const baseline = vals[0][key] as number;
      const latest = vals[vals.length - 1][key] as number;
      const delta = Math.round((latest - baseline) * 100) / 100;
      return { key, label, baseline, latest, delta, count: vals.length };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
  }, [allMeasurements]);

  // Training vs. Fueling consistency across the selected 7d / 14d window
  const consistency = useMemo(() => {
    let trackedDays = 0;
    let proteinHitDays = 0;
    let workoutDays = 0;
    let workoutCalHitDays = 0;
    let totalWorkoutMinutes = 0;

    for (const dateStr of dates) {
      const dayFoods = foods.filter((f) => f.dateStr === dateStr);
      const hm = rangeHealth.find((h) => h.dateStr === dateStr);
      const targets = computeDailyFuelTargets(goals, hm);
      const dayProtein = dayFoods.reduce((s, f) => s + safeNum(f.protein), 0);
      const dayCalories = dayFoods.reduce((s, f) => s + safeNum(f.calories), 0);

      if (dayFoods.length > 0) {
        trackedDays++;
        if (dayProtein >= targets.proteinGoal) proteinHitDays++;
      }

      if (targets.workoutMinutes > 0 || targets.workoutCalories > 0) {
        workoutDays++;
        totalWorkoutMinutes += targets.workoutMinutes;
        if (dayCalories >= targets.todayCalorieTarget) workoutCalHitDays++;
      }
    }

    return {
      trackedDays,
      proteinHitDays,
      workoutDays,
      workoutCalHitDays,
      totalWorkoutMinutes,
    };
  }, [dates, foods, rangeHealth, goals]);

  const handleQuickAddWeight = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(weightInput);
    if (!Number.isFinite(val) || val < 20 || val > 1000) {
      onNotify('Enter a valid weight.');
      return;
    }
    await db.weightLogs.add({
      dateStr: today,
      timestamp: Date.now(),
      weightLbs: toLbs(val, weightUnit),
      source: 'manual',
    });
    setWeightInput('');
    setShowAddWeight(false);
    onNotify(`Logged weight: ${val} ${weightUnit}`);
  };

  const parseOptNum = (s: string): number | undefined => {
    const n = parseFloat(s);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
  };

  const handleSaveMeasurement = async (e: React.FormEvent) => {
    e.preventDefault();
    const weightVal = parseOptNum(mWeight);
    const weightLbs = weightVal !== undefined ? toLbs(weightVal, weightUnit) : undefined;
    const entry: BodyMeasurement = {
      dateStr: mDate || today,
      weightLbs,
      waistIn: parseOptNum(mWaist),
      hipsGlutesIn: parseOptNum(mHips),
      thighIn: parseOptNum(mThigh),
      armIn: parseOptNum(mArm),
      chestShouldersIn: parseOptNum(mChest),
      notes: mNotes.trim() || undefined,
      timestamp: timestampForDateStr(mDate || today, 7, 30),
    };

    if (
      entry.weightLbs === undefined &&
      entry.waistIn === undefined &&
      entry.hipsGlutesIn === undefined &&
      entry.thighIn === undefined &&
      entry.armIn === undefined &&
      entry.chestShouldersIn === undefined
    ) {
      onNotify('Enter at least one measurement or weight.');
      return;
    }

    await db.bodyMeasurements.add(entry);
    if (entry.weightLbs !== undefined) {
      await db.weightLogs.add({
        dateStr: entry.dateStr,
        timestamp: entry.timestamp,
        weightLbs: entry.weightLbs,
        source: 'manual',
        notes: 'Logged with body measurements',
      });
    }

    setMWeight('');
    setMWaist('');
    setMHips('');
    setMThigh('');
    setMArm('');
    setMChest('');
    setMNotes('');
    setModalOpen(false);
    onNotify(`Saved body measurements for ${formatShortDate(entry.dateStr)}`);
  };

  const recentMeasurements = [...allMeasurements].reverse().slice(0, 5);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              Body &amp; Muscle Progress ({windowDays}d)
            </h3>
          </div>
          <div className="flex flex-wrap items-baseline gap-2 mt-1">
            <span className="text-xl font-extrabold text-slate-900">
              {latestWeightLbs !== undefined
                ? formatWeight(latestWeightLbs, weightUnit)
                : '—'}
            </span>
            {weeklyRate !== null && (
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                  weeklyRate > 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : weeklyRate < 0
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {weeklyRate > 0 ? '+' : ''}
                {weeklyRate} {weightUnit}/wk avg
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowAddWeight((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Weight
          </button>
          <button
            type="button"
            onClick={() => {
              setMDate(today);
              setModalOpen(true);
            }}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold flex items-center gap-1"
          >
            <Ruler className="w-3.5 h-3.5" />
            Measure
          </button>
          <button
            type="button"
            onClick={onOpenWeightImport}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-1"
          >
            <Upload className="w-3.5 h-3.5" />
            Import
          </button>
        </div>
      </div>

      {/* Quick Weight Form */}
      {showAddWeight && (
        <form onSubmit={(e) => void handleQuickAddWeight(e)} className="flex gap-2">
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            value={weightInput}
            onChange={(e) => setWeightInput(e.target.value)}
            placeholder={`Today's weight (${weightUnit})`}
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

      {/* Weight Trend + 7-Day Rolling Average */}
      {weightChartData.length >= 2 ? (
        <div className="w-full h-48">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={weightChartData}
              margin={{ top: 8, right: 10, left: -16, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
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
                contentStyle={{
                  borderRadius: '12px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Line
                type="monotone"
                dataKey="weight"
                name={`Daily (${weightUnit})`}
                stroke="#94a3b8"
                strokeWidth={1.5}
                dot={{ r: 3, fill: '#64748b' }}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="rollingAvg"
                name={`7d Avg (${weightUnit})`}
                stroke="#0f766e"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-100">
          Import your <strong>Renpho CSV</strong> or <strong>Apple Health</strong>{' '}
          <code>export.xml</code>, or log 2+ days to plot daily weight and your 7-day
          rolling average.
        </p>
      )}

      {/* Training vs. Fueling Consistency */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
          <p className="text-[10px] font-semibold text-slate-500 flex items-center gap-1">
            <Dumbbell className="w-3 h-3 text-teal-700" />
            Workouts ({windowDays}d)
          </p>
          <p className="text-sm font-extrabold text-slate-900 mt-0.5">
            {consistency.workoutDays}
          </p>
          <p className="text-[10px] text-slate-500">
            {consistency.totalWorkoutMinutes} min total
          </p>
        </div>
        <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-100">
          <p className="text-[10px] font-semibold text-indigo-700">Protein Floor Hit</p>
          <p className="text-sm font-extrabold text-indigo-950 mt-0.5">
            {consistency.proteinHitDays} / {consistency.trackedDays}
          </p>
          <p className="text-[10px] text-indigo-700">tracked days</p>
        </div>
        <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
          <p className="text-[10px] font-semibold text-emerald-700">
            Workout Fuel Hit
          </p>
          <p className="text-sm font-extrabold text-emerald-950 mt-0.5">
            {consistency.workoutCalHitDays} / {consistency.workoutDays}
          </p>
          <p className="text-[10px] text-emerald-700">workout days</p>
        </div>
      </div>

      {/* Body Measurements Baseline vs Latest */}
      {measurementComparisons.length > 0 && (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <p className="text-xs font-bold text-slate-800">
            Measurements vs. Starting Baseline
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {measurementComparisons.map((c) => (
              <div
                key={c.key}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
              >
                <p className="text-[10px] font-semibold text-slate-500">{c.label}</p>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="text-sm font-extrabold text-slate-900">
                    {c.latest}&Prime;
                  </span>
                  {c.count >= 2 && (
                    <span
                      className={`text-[10px] font-bold ${
                        c.delta > 0
                          ? 'text-emerald-700'
                          : c.delta < 0
                            ? 'text-sky-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {c.delta > 0 ? '+' : ''}
                      {c.delta.toFixed(2)}&Prime;
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1">
            {recentMeasurements.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-50/80 border border-slate-100"
              >
                <div className="min-w-0 truncate text-slate-700">
                  <strong>{formatShortDate(m.dateStr)}</strong>:{' '}
                  {[
                    m.hipsGlutesIn ? `Hips ${m.hipsGlutesIn}"` : null,
                    m.waistIn ? `Waist ${m.waistIn}"` : null,
                    m.thighIn ? `Thigh ${m.thighIn}"` : null,
                    m.armIn ? `Arm ${m.armIn}"` : null,
                    m.chestShouldersIn ? `Chest ${m.chestShouldersIn}"` : null,
                    m.weightLbs ? `${fromLbs(m.weightLbs, weightUnit)} ${weightUnit}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {m.id !== undefined && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Delete this measurement entry?')) {
                        void db.bodyMeasurements.delete(m.id as number);
                      }
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                    aria-label="Delete measurement"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick Log Measurement Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveMeasurement(e)}
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-4 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Log Body Measurements
                </h3>
                <p className="text-[11px] text-slate-500">
                  Track muscle &amp; shape gains alongside scale weight.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Date
                </label>
                <input
                  type="date"
                  value={mDate}
                  onChange={(e) => setMDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Weight ({weightUnit})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={mWeight}
                  onChange={(e) => setMWeight(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Hips / Glutes (in)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  value={mHips}
                  onChange={(e) => setMHips(e.target.value)}
                  placeholder="e.g. 38.0"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Waist (in)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  value={mWaist}
                  onChange={(e) => setMWaist(e.target.value)}
                  placeholder="e.g. 27.5"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Thigh (in)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  value={mThigh}
                  onChange={(e) => setMThigh(e.target.value)}
                  placeholder="e.g. 22.0"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Arm (in)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  value={mArm}
                  onChange={(e) => setMArm(e.target.value)}
                  placeholder="e.g. 11.25"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Chest / Shoulders (in)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.05"
                  value={mChest}
                  onChange={(e) => setMChest(e.target.value)}
                  placeholder="e.g. 35.0"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={mNotes}
                  onChange={(e) => setMNotes(e.target.value)}
                  placeholder="e.g. Morning, post-CrossFit week 2"
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
              >
                Save Measurements
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
