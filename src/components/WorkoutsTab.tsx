import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Flame,
  Footprints,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import type { HealthMetric } from '../db/types';
import {
  formatDisplayDate,
  formatShortDate,
  getDateRangeStrings,
  getLocalDateStr,
  shiftDateStr,
} from '../utils/dateUtils';
import { computeDailyFuelTargets } from '../utils/muscleFuel';
import {
  importAppleHealthText,
  recordAppleHealthSyncLog,
} from '../services/appleHealth';

interface WorkoutsTabProps {
  selectedDateStr: string;
  onDateChange: (dateStr: string) => void;
  onNotify: (msg: string) => void;
  onOpenAppleHealthSetup?: () => void;
}

const DAILY_STEP_GOAL = 8000;

const WORKOUT_PRESETS = [
  'Cross Training',
  'HIIT',
  'Functional Strength Training',
  'Traditional Strength Training',
  'Running',
  'Walking',
  'Yoga',
];

export function WorkoutsTab({
  selectedDateStr,
  onDateChange,
  onNotify,
  onOpenAppleHealthSetup,
}: WorkoutsTabProps) {
  const today = getLocalDateStr();
  const [windowDays, setWindowDays] = useState<7 | 14 | 30>(14);
  const [syncing, setSyncing] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  const [wType, setWType] = useState('Cross Training');
  const [wMinutes, setWMinutes] = useState('45');
  const [wCalories, setWCalories] = useState('350');
  const [wSteps, setWSteps] = useState('');
  const [wSleep, setWSleep] = useState('');

  const goals = useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const dates = useMemo(() => getDateRangeStrings(windowDays, today), [windowDays, today]);
  const startDateStr = dates[0];
  const endDateStr = dates[dates.length - 1];

  const dayMetric = useLiveQuery(
    () => db.healthMetrics.where('dateStr').equals(selectedDateStr).first(),
    [selectedDateStr],
  );
  const rangeMetrics =
    useLiveQuery(
      () =>
        db.healthMetrics
          .where('dateStr')
          .between(startDateStr, endDateStr, true, true)
          .toArray(),
      [startDateStr, endDateStr],
    ) ?? [];

  const fuelTargets = computeDailyFuelTargets(goals, dayMetric);
  const todaySteps = dayMetric?.steps ?? 0;
  const stepPct = Math.min(100, Math.round((todaySteps / DAILY_STEP_GOAL) * 100));

  const chartData = useMemo(() => {
    const byDate = new Map<string, HealthMetric>();
    for (const m of rangeMetrics) {
      byDate.set(m.dateStr, m);
    }
    return dates.map((dateStr) => {
      const m = byDate.get(dateStr);
      return {
        dateStr,
        label: formatShortDate(dateStr),
        steps: m?.steps ?? 0,
        workoutCalories: m?.workoutCalories ?? 0,
        workoutMinutes: m?.workoutMinutes ?? 0,
      };
    });
  }, [dates, rangeMetrics]);

  const stats = useMemo(() => {
    const workoutRows = rangeMetrics.filter(
      (m) => (m.workoutMinutes ?? 0) > 0 || (m.workoutCalories ?? 0) > 0,
    );
    const totalMinutes = workoutRows.reduce((s, m) => s + (m.workoutMinutes ?? 0), 0);
    const totalWorkoutKcal = workoutRows.reduce(
      (s, m) => s + (m.workoutCalories ?? 0),
      0,
    );
    const stepRows = rangeMetrics.filter((m) => (m.steps ?? 0) > 0);
    const avgSteps = stepRows.length
      ? Math.round(stepRows.reduce((s, m) => s + (m.steps ?? 0), 0) / stepRows.length)
      : 0;
    const sleepRows = rangeMetrics.filter((m) => (m.sleepHours ?? 0) > 0);
    const avgSleep = sleepRows.length
      ? Math.round(
          (sleepRows.reduce((s, m) => s + (m.sleepHours ?? 0), 0) / sleepRows.length) *
            10,
        ) / 10
      : null;

    return {
      workoutsCount: workoutRows.length,
      totalMinutes,
      totalWorkoutKcal,
      avgSteps,
      avgSleep,
    };
  }, [rangeMetrics]);

  const historyRows = useMemo(
    () =>
      [...rangeMetrics]
        .filter(
          (m) =>
            (m.steps ?? 0) > 0 ||
            (m.workoutMinutes ?? 0) > 0 ||
            (m.workoutCalories ?? 0) > 0 ||
            (m.sleepHours ?? 0) > 0,
        )
        .sort((a, b) => b.dateStr.localeCompare(a.dateStr)),
    [rangeMetrics],
  );

  const openLogModal = () => {
    setWType(dayMetric?.workoutType || 'Cross Training');
    setWMinutes(dayMetric?.workoutMinutes ? String(dayMetric.workoutMinutes) : '45');
    setWCalories(
      dayMetric?.workoutCalories ? String(dayMetric.workoutCalories) : '350',
    );
    setWSteps(dayMetric?.steps ? String(dayMetric.steps) : '');
    setWSleep(dayMetric?.sleepHours ? String(dayMetric.sleepHours) : '');
    setFormOpen(true);
  };

  const handleSaveActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Math.max(0, Math.round(Number(wMinutes) || 0));
    const kcal = Math.max(0, Math.round(Number(wCalories) || 0));
    const stepsNum = wSteps.trim() ? Math.max(0, Math.round(Number(wSteps) || 0)) : 0;
    const sleepNum = wSleep.trim()
      ? Math.max(0, Math.round((Number(wSleep) || 0) * 10) / 10)
      : 0;

    if (mins <= 0 && kcal <= 0 && stepsNum <= 0 && sleepNum <= 0) {
      onNotify('Enter at least one workout, step, or sleep value.');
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
      weightLbs: existing?.weightLbs,
      steps: stepsNum > 0 ? stepsNum : existing?.steps,
      sleepHours: sleepNum > 0 ? sleepNum : existing?.sleepHours,
      workoutType: mins > 0 || kcal > 0 ? wType.trim() || 'Workout' : existing?.workoutType,
      workoutMinutes: mins > 0 ? mins : existing?.workoutMinutes,
      workoutCalories: kcal > 0 ? kcal : existing?.workoutCalories,
      source: existing?.source ?? 'manual',
      updatedAt: Date.now(),
    });
    recordAppleHealthSyncLog({
      timestamp: Date.now(),
      channel: 'Clipboard',
      ok: true,
      parsedSummary: `${wType.trim() || 'Activity'} logged for ${formatShortDate(selectedDateStr)}`,
    });
    setFormOpen(false);
    onNotify(`Saved activity for ${formatShortDate(selectedDateStr)}`);
  };

  const handleClipboardSync = async () => {
    setSyncing(true);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onNotify('Clipboard is empty. Tap Run Shortcut first.');
        return;
      }
      const res = await importAppleHealthText(text, 'Clipboard');
      onNotify(res.summaryText);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : 'Could not read Apple Health data from clipboard.',
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleClearWorkout = async (row: HealthMetric) => {
    if (!row.id) return;
    if (!window.confirm(`Remove workout logged for ${formatShortDate(row.dateStr)}?`)) {
      return;
    }
    await db.healthMetrics.put({
      ...row,
      workoutType: undefined,
      workoutMinutes: undefined,
      workoutCalories: undefined,
      updatedAt: Date.now(),
    });
    onNotify(`Removed workout for ${formatShortDate(row.dateStr)}`);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Workouts &amp; Activity</h2>
          <p className="text-xs text-slate-500">
            Track daily steps, Apple Watch workouts, sleep &amp; fuel bonuses
          </p>
        </div>
        <div className="flex bg-slate-200/70 rounded-xl p-0.5">
          {([7, 14, 30] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setWindowDays(d)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                windowDays === d ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* Date Switcher */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-slate-200 shadow-sm px-2 py-2">
        <button
          type="button"
          onClick={() => onDateChange(shiftDateStr(selectedDateStr, -1))}
          className="p-2 rounded-xl text-slate-700 hover:bg-slate-100"
          aria-label="Previous day"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div className="text-center">
          <p className="text-sm font-bold text-slate-900">
            {formatDisplayDate(selectedDateStr)}
          </p>
          <p className="text-[11px] text-slate-500">{selectedDateStr}</p>
        </div>
        <div className="flex items-center gap-1">
          {selectedDateStr !== today && (
            <button
              type="button"
              onClick={() => onDateChange(today)}
              className="px-2 py-1 rounded-lg bg-teal-50 text-teal-700 text-xs font-semibold"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={() => onDateChange(shiftDateStr(selectedDateStr, 1))}
            className="p-2 rounded-xl text-slate-700 hover:bg-slate-100"
            aria-label="Next day"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Quick Sync & Log Action Row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={openLogModal}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Log Activity
        </button>
        <a
          href="shortcuts://run-shortcut?name=Sync-Health"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold"
        >
          <Play className="w-3.5 h-3.5 text-teal-700" />
          Run Shortcut
        </a>
        <button
          type="button"
          disabled={syncing}
          onClick={() => void handleClipboardSync()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-900 text-xs font-bold disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sync Now
        </button>
        {onOpenAppleHealthSetup && (
          <button
            type="button"
            onClick={onOpenAppleHealthSetup}
            className="text-xs font-semibold text-teal-700 hover:underline px-1"
          >
            Setup Guide
          </button>
        )}
      </div>

      {/* Selected Day 2x2 Activity Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-1.5">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Footprints className="w-4 h-4 text-rose-600" />
            Steps
          </p>
          <p className="text-2xl font-extrabold text-slate-900">
            {todaySteps.toLocaleString()}
          </p>
          <div className="h-2 rounded-full bg-rose-100 overflow-hidden">
            <div
              className="h-full bg-rose-500 rounded-full transition-all"
              style={{ width: `${stepPct}%` }}
            />
          </div>
          <p className="text-[10px] font-medium text-slate-500">
            {stepPct}% of {DAILY_STEP_GOAL.toLocaleString()} goal
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-1">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Dumbbell className="w-4 h-4 text-emerald-600" />
            Workout
          </p>
          {fuelTargets.workoutMinutes > 0 || fuelTargets.workoutCalories > 0 ? (
            <>
              <p className="text-base font-extrabold text-slate-900 leading-tight truncate">
                {fuelTargets.workoutType || 'Workout'}
              </p>
              <p className="text-xs font-bold text-emerald-700">
                {fuelTargets.workoutMinutes} min · {fuelTargets.workoutCalories} kcal
              </p>
            </>
          ) : (
            <>
              <p className="text-lg font-extrabold text-slate-400">Rest Day</p>
              <p className="text-[10px] text-slate-500">
                Tap Log Activity or sync Watch
              </p>
            </>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-1">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-amber-600" />
            Fuel Bonus
          </p>
          <p className="text-xl font-extrabold text-teal-800">
            +{fuelTargets.workoutBonusKcal}
            <span className="text-xs font-semibold text-slate-500 ml-1">kcal</span>
          </p>
          <p className="text-[10px] font-medium text-slate-500">
            +{fuelTargets.workoutBonusCarbs}g carbs ({fuelTargets.workoutEatBackPct}% eat-back)
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-1">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Moon className="w-4 h-4 text-indigo-600" />
            Sleep
          </p>
          <p className="text-2xl font-extrabold text-slate-900">
            {dayMetric?.sleepHours !== undefined ? `${dayMetric.sleepHours}h` : '—'}
          </p>
          <p className="text-[10px] font-medium text-slate-500">
            {dayMetric?.sleepHours !== undefined
              ? dayMetric.sleepHours >= 7
                ? 'Good recovery night'
                : 'Short sleep — prioritize rest'
              : 'Synced via Apple Health'}
          </p>
        </div>
      </div>

      {/* Window Summary Totals */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[10px] font-semibold text-slate-500">Workouts ({windowDays}d)</p>
          <p className="text-lg font-extrabold text-slate-900">{stats.workoutsCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[10px] font-semibold text-slate-500">Active Time</p>
          <p className="text-lg font-extrabold text-emerald-700">
            {stats.totalMinutes} <span className="text-xs font-semibold">min</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[10px] font-semibold text-slate-500">Workout Burn</p>
          <p className="text-lg font-extrabold text-amber-700">
            {stats.totalWorkoutKcal.toLocaleString()}{' '}
            <span className="text-xs font-semibold">kcal</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[10px] font-semibold text-slate-500">Avg Steps / Sleep</p>
          <p className="text-sm font-extrabold text-rose-700 leading-tight mt-0.5">
            {stats.avgSteps ? stats.avgSteps.toLocaleString() : '—'}
          </p>
          <p className="text-[10px] font-semibold text-indigo-700">
            {stats.avgSleep !== null ? `${stats.avgSleep}h avg sleep` : '— sleep'}
          </p>
        </div>
      </div>

      {/* Steps & Workout Burn Chart */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          Steps &amp; Workout Calories ({windowDays}d)
        </h3>
        <div className="w-full h-56">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#64748b' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                yAxisId="steps"
                tick={{ fontSize: 10, fill: '#e11d48' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                yAxisId="kcal"
                orientation="right"
                tick={{ fontSize: 10, fill: '#059669' }}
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
              <Bar
                yAxisId="steps"
                dataKey="steps"
                name="Steps"
                fill="#fb7185"
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
                isAnimationActive={false}
              />
              <Line
                yAxisId="kcal"
                type="monotone"
                dataKey="workoutCalories"
                name="Workout kcal"
                stroke="#059669"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#059669', stroke: '#fff', strokeWidth: 1.5 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Activity & Workout History */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          Activity History ({historyRows.length} days)
        </h3>
        {historyRows.length === 0 ? (
          <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-100">
            No workouts or steps logged yet in the last {windowDays} days. Tap{' '}
            <strong>Log Activity</strong> or sync from Apple Health.
          </p>
        ) : (
          <div className="space-y-2">
            {historyRows.map((row) => (
              <div
                key={row.dateStr}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200/70"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-slate-900">
                    {formatShortDate(row.dateStr)}{' '}
                    <span className="font-normal text-slate-400">({row.dateStr})</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {((row.workoutMinutes ?? 0) > 0 ||
                      (row.workoutCalories ?? 0) > 0) && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                        {row.workoutType || 'Workout'} · {row.workoutMinutes ?? 0}m ·{' '}
                        {row.workoutCalories ?? 0} kcal
                      </span>
                    )}
                    {(row.steps ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 text-[10px] font-semibold">
                        {(row.steps ?? 0).toLocaleString()} steps
                      </span>
                    )}
                    {(row.sleepHours ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-semibold">
                        {row.sleepHours}h sleep
                      </span>
                    )}
                  </div>
                </div>
                {((row.workoutMinutes ?? 0) > 0 || (row.workoutCalories ?? 0) > 0) && (
                  <button
                    type="button"
                    onClick={() => void handleClearWorkout(row)}
                    className="p-1.5 text-slate-400 hover:text-red-600 shrink-0"
                    aria-label="Remove workout"
                    title="Remove workout"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Log Activity Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveActivity(e)}
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-4 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <Dumbbell className="w-4 h-4 text-teal-700" />
                  Log Activity ({formatShortDate(selectedDateStr)})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Leave any field blank to keep its existing value.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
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
                  onClick={() => setWType(preset)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                    wType === preset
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
                value={wType}
                onChange={(e) => setWType(e.target.value)}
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
                  value={wMinutes}
                  onChange={(e) => setWMinutes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Active kcal
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={wCalories}
                  onChange={(e) => setWCalories(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Steps (Optional)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={wSteps}
                  onChange={(e) => setWSteps(e.target.value)}
                  placeholder="e.g. 8500"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Sleep Hours (Opt.)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={0}
                  max={24}
                  value={wSleep}
                  onChange={(e) => setWSleep(e.target.value)}
                  placeholder="e.g. 7.5"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
              >
                Save Activity
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
