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
  Download,
  FileSpreadsheet,
  FileText,
  Footprints,
  Loader2,
  Moon,
  Pill,
  Plus,
  Scale,
  Upload,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import {
  formatShortDate,
  getDateRangeStrings,
  getLocalDateStr,
  shiftDateStr,
} from '../utils/dateUtils';
import { fromLbs, formatWeight, toLbs } from '../services/weightImport';
import {
  extractLoggedMicronutrients,
  safeNum,
  sumMedLogNutrition,
} from '../utils/supplementNutrition';
import { getBristolInfo } from './BristolIcons';
import { WeightImportModal } from './WeightImportModal';
import { exportCsvReport, exportDoctorPdf } from '../services/reportExport';

interface TrendsTabProps {
  onNotify: (msg: string) => void;
}

type ExportRangePreset = '7d' | '14d' | '30d' | 'custom';

export function TrendsTab({ onNotify }: TrendsTabProps) {
  const [windowDays, setWindowDays] = useState<7 | 14>(14);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [showSleep, setShowSleep] = useState(false);
  const [exportPreset, setExportPreset] = useState<ExportRangePreset>('14d');
  const today = getLocalDateStr();
  const [customStart, setCustomStart] = useState(shiftDateStr(today, -13));
  const [customEnd, setCustomEnd] = useState(today);
  const [exporting, setExporting] = useState<'pdf' | 'csv' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [showAddWeight, setShowAddWeight] = useState(false);
  const [weightInput, setWeightInput] = useState('');

  const goals = useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const weightUnit = goals.weightUnit ?? 'lb';

  const dates = useMemo(() => getDateRangeStrings(windowDays, today), [windowDays, today]);
  const startDateStr = dates[0];
  const endDateStr = dates[dates.length - 1];

  const foods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const waters =
    useLiveQuery(
      () => db.waterLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const bowels =
    useLiveQuery(
      () => db.bowelLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const medLogs =
    useLiveQuery(
      () => db.medLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      [startDateStr, endDateStr],
    ) ?? [];
  const meds = useLiveQuery(() => db.medications.toArray(), []) ?? [];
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
  const allLatestWeights =
    useLiveQuery(
      () => db.weightLogs.orderBy('timestamp').reverse().limit(1).toArray(),
      [],
    ) ?? [];

  const weightChartData = useMemo(() => {
    const byDate = new Map<string, number>();
    const sorted = [...rangeWeights].sort((a, b) => a.timestamp - b.timestamp);
    for (const w of sorted) {
      byDate.set(w.dateStr, w.weightLbs);
    }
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
      : allLatestWeights[0]?.weightLbs;
  const weightDelta =
    weightChartData.length >= 2
      ? Math.round(
          (fromLbs(weightChartData[weightChartData.length - 1].weightLbs, weightUnit) -
            fromLbs(weightChartData[0].weightLbs, weightUnit)) *
            10,
        ) / 10
      : null;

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

  const prnMedIds = useMemo(
    () => new Set(meds.filter((m) => m.scheduleType === 'as_needed').map((m) => m.id)),
    [meds],
  );

  const daySeries = useMemo(() => {
    return dates.map((dateStr) => {
      const df = foods.filter((f) => f.dateStr === dateStr);
      const dw = waters.filter((w) => w.dateStr === dateStr);
      const dbm = bowels.filter((b) => b.dateStr === dateStr);
      const dm = medLogs.filter((m) => m.dateStr === dateStr);
      const supp = sumMedLogNutrition(dm);
      const foodFiber = Math.round(df.reduce((s, f) => s + safeNum(f.fiber), 0) * 10) / 10;
      const suppFiber = supp.fiber;
      const fiber = Math.round((foodFiber + suppFiber) * 10) / 10;
      const sugar = Math.round((df.reduce((s, f) => s + safeNum(f.sugar), 0) + supp.sugar) * 10) / 10;
      const water = Math.round(dw.reduce((s, w) => s + safeNum(w.ounces), 0) * 10) / 10;
      const prnCount = dm.filter((m) => prnMedIds.has(m.medId)).length;
      const micros = extractLoggedMicronutrients(dm);
      const hm = rangeHealth.find((h) => h.dateStr === dateStr);
      return {
        dateStr,
        label: formatShortDate(dateStr),
        foodFiber,
        suppFiber,
        fiber,
        sugar,
        water,
        steps: hm?.steps ?? null,
        sleepHours: hm?.sleepHours ?? null,
        bowels: dbm,
        meds: dm,
        prnCount,
        micros,
        hasData: df.length > 0 || dw.length > 0 || dbm.length > 0 || dm.length > 0,
      };
    });
  }, [dates, foods, waters, bowels, medLogs, rangeHealth, prnMedIds]);

  const hasAnyHealthOverlayData = rangeHealth.some(
    (h) => h.steps !== undefined || h.sleepHours !== undefined,
  );

  const activeDays = daySeries.filter((d) => d.hasData);
  const denom = Math.max(1, activeDays.length);
  const avgFoodFiber = Math.round((activeDays.reduce((s, d) => s + d.foodFiber, 0) / denom) * 10) / 10;
  const avgSuppFiber = Math.round((activeDays.reduce((s, d) => s + d.suppFiber, 0) / denom) * 10) / 10;
  const avgFiber = Math.round((activeDays.reduce((s, d) => s + d.fiber, 0) / denom) * 10) / 10;
  const avgSugar = Math.round((activeDays.reduce((s, d) => s + d.sugar, 0) / denom) * 10) / 10;
  const avgWater = Math.round((activeDays.reduce((s, d) => s + d.water, 0) / denom) * 10) / 10;
  const totalBms = bowels.length;
  const hardCount = bowels.filter((b) => b.bristolType <= 2).length;
  const idealCount = bowels.filter((b) => b.bristolType === 3 || b.bristolType === 4).length;
  const pctHard = totalBms ? Math.round((hardCount / totalBms) * 100) : 0;
  const pctIdeal = totalBms ? Math.round((idealCount / totalBms) * 100) : 0;

  const focusedDay = daySeries.find((d) => d.dateStr === selectedDay) ?? null;

  const getExportDates = () => {
    if (exportPreset === '7d') return { start: shiftDateStr(today, -6), end: today };
    if (exportPreset === '14d') return { start: shiftDateStr(today, -13), end: today };
    if (exportPreset === '30d') return { start: shiftDateStr(today, -29), end: today };
    return { start: customStart, end: customEnd };
  };

  const handleExport = async (kind: 'pdf' | 'csv') => {
    const { start, end } = getExportDates();
    if (!start || !end || start > end) {
      onNotify('Choose a valid date range before exporting.');
      return;
    }
    setExporting(kind);
    try {
      if (kind === 'pdf') {
        await exportDoctorPdf(start, end);
        onNotify('Doctor Summary PDF downloaded');
      } else {
        await exportCsvReport(start, end);
        onNotify('CSV report downloaded');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Trends &amp; Reports</h2>
          <p className="text-xs text-slate-500">
            Spot 24–72h fiber, hydration, remedy &amp; BM patterns
          </p>
        </div>
        <div className="flex bg-slate-200/70 rounded-xl p-0.5">
          {([7, 14] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setWindowDays(d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                windowDays === d
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Avg Fiber</p>
          <p className="text-xl font-extrabold text-emerald-700">
            {avgFiber}
            <span className="text-xs font-semibold ml-0.5">g</span>
          </p>
          {avgSuppFiber > 0 && (
            <p className="text-[10px] font-medium text-teal-700">
              {avgFoodFiber}g food + {avgSuppFiber}g supp
            </p>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Avg Sugar</p>
          <p className="text-xl font-extrabold text-amber-700">
            {avgSugar}
            <span className="text-xs font-semibold ml-0.5">g</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Avg Water</p>
          <p className="text-xl font-extrabold text-cyan-700">
            {avgWater}
            <span className="text-xs font-semibold ml-0.5">oz</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Total BMs</p>
          <p className="text-xl font-extrabold text-slate-900">{totalBms}</p>
          <p className="text-[10px] font-semibold text-slate-500">
            <span className="text-red-600">{pctHard}% hard</span> ·{' '}
            <span className="text-emerald-700">{pctIdeal}% ideal</span>
          </p>
        </div>
      </div>

      {/* Dual Correlation Chart + Marker Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Fiber &amp; Water vs. Bowel Movements ({windowDays}d)
          </h3>
          {hasAnyHealthOverlayData && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSteps((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                  showSteps
                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Footprints className="w-3 h-3" />
                {showSteps ? 'Steps' : '+ Steps'}
              </button>
              <button
                type="button"
                onClick={() => setShowSleep((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                  showSleep
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Moon className="w-3 h-3" />
                {showSleep ? 'Sleep' : '+ Sleep'}
              </button>
            </div>
          )}
        </div>

        <div className="w-full h-56">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daySeries} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#64748b' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                yAxisId="fiber"
                tick={{ fontSize: 10, fill: '#059669' }}
                axisLine={false}
                tickLine={false}
                unit="g"
              />
              <YAxis
                yAxisId="water"
                orientation="right"
                tick={{ fontSize: 10, fill: '#0891b2' }}
                axisLine={false}
                tickLine={false}
                unit="oz"
              />
              <YAxis
                yAxisId="steps"
                hide
                domain={[0, (dataMax: number) => Math.max(2000, Math.ceil((dataMax || 0) * 1.15))]}
              />
              <YAxis yAxisId="sleep" hide domain={[0, 12]} />
              <Tooltip
                contentStyle={{
                  borderRadius: '12px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar
                yAxisId="fiber"
                dataKey="foodFiber"
                name="Food Fiber (g)"
                stackId="fiber"
                fill="#10b981"
                maxBarSize={18}
              />
              <Bar
                yAxisId="fiber"
                dataKey="suppFiber"
                name="Supp Fiber (g)"
                stackId="fiber"
                fill="#0f766e"
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
              />
              <Bar
                yAxisId="water"
                dataKey="water"
                name="Water (oz)"
                fill="#06b6d4"
                radius={[4, 4, 0, 0]}
                maxBarSize={18}
              />
              {showSteps && (
                <Line
                  yAxisId="steps"
                  type="monotone"
                  dataKey="steps"
                  name="Steps"
                  stroke="#e11d48"
                  strokeWidth={2}
                  dot={{ r: 3.5, fill: '#e11d48', stroke: '#fff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  connectNulls
                  isAnimationActive={false}
                />
              )}
              {showSleep && (
                <Line
                  yAxisId="sleep"
                  type="monotone"
                  dataKey="sleepHours"
                  name="Sleep (h)"
                  stroke="#6366f1"
                  strokeWidth={2}
                  dot={{ r: 3.5, fill: '#6366f1', stroke: '#fff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  connectNulls
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Aligned BM & Med Marker Strip */}
        <div className="border-t border-slate-100 pt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
              Type 1–2 (Hard)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
              Type 3–4 (Ideal)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-600" />
              Type 5–7 (Loose)
            </span>
            <span className="inline-flex items-center gap-1">
              <Pill className="w-3 h-3 text-amber-600" />
              Remedy / Med
            </span>
          </div>

          <div
            className="grid gap-1 overflow-x-auto pb-1"
            style={{
              gridTemplateColumns: `repeat(${windowDays}, minmax(20px, 1fr))`,
            }}
          >
            {daySeries.map((day) => {
              const isSelected = selectedDay === day.dateStr;
              return (
                <button
                  key={day.dateStr}
                  type="button"
                  onClick={() =>
                    setSelectedDay(isSelected ? null : day.dateStr)
                  }
                  className={`flex flex-col items-center gap-1 py-1.5 px-0.5 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-teal-600 bg-teal-50'
                      : 'border-transparent hover:bg-slate-50'
                  }`}
                >
                  <div className="min-h-[28px] flex flex-col items-center justify-end gap-0.5">
                    {day.bowels.length === 0 ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-200" />
                    ) : (
                      day.bowels.map((b, i) => {
                        const info = getBristolInfo(b.bristolType);
                        return (
                          <span
                            key={b.id ?? i}
                            title={`Bristol Type ${b.bristolType}`}
                            className="w-4 h-4 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
                            style={{ backgroundColor: info.dotColor }}
                          >
                            {b.bristolType}
                          </span>
                        );
                      })
                    )}
                  </div>
                  <div className="h-3 flex items-center justify-center">
                    {day.prnCount > 0 ? (
                      <Pill className="w-3 h-3 text-amber-600" />
                    ) : day.meds.length > 0 ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                    ) : null}
                  </div>
                  <span className="text-[9px] font-medium text-slate-500 leading-none">
                    {day.label}
                  </span>
                </button>
              );
            })}
          </div>

          {focusedDay && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {focusedDay.dateStr} · {focusedDay.fiber}g fiber
                {focusedDay.suppFiber > 0
                  ? ` (${focusedDay.foodFiber}g food + ${focusedDay.suppFiber}g supp)`
                  : ''}{' '}
                · {focusedDay.sugar}g sugar · {focusedDay.water} oz water
              </p>
              {(focusedDay.steps !== null || focusedDay.sleepHours !== null) && (
                <p className="text-slate-600">
                  <strong>Apple Health:</strong>{' '}
                  {[
                    focusedDay.steps !== null
                      ? `${focusedDay.steps.toLocaleString()} steps`
                      : null,
                    focusedDay.sleepHours !== null
                      ? `${focusedDay.sleepHours}h sleep`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              <p className="text-slate-600">
                <strong>BMs:</strong>{' '}
                {focusedDay.bowels.length
                  ? focusedDay.bowels
                      .map(
                        (b) =>
                          `Type ${b.bristolType}${b.tags.length ? ` (${b.tags.join(', ')})` : ''}`,
                      )
                      .join(' · ')
                  : 'None logged'}
              </p>
              <p className="text-slate-600">
                <strong>Meds/Remedies:</strong>{' '}
                {focusedDay.meds.length
                  ? focusedDay.meds
                      .map((m) =>
                        safeNum(m.quantity) > 1
                          ? `${m.medName} ×${m.quantity}`
                          : m.medName,
                      )
                      .join(', ')
                  : 'None logged'}
              </p>
              {(focusedDay.micros.hasMultivitamin ||
                focusedDay.micros.tags.length > 0) && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {focusedDay.micros.hasMultivitamin && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                      ✓ Multivitamin
                    </span>
                  )}
                  {focusedDay.micros.tags.map((t) => {
                    const isKeyGut = /iron|magnesium|mg\b/i.test(t);
                    return (
                      <span
                        key={t}
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                          isKeyGut
                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                            : 'bg-teal-50 border-teal-200 text-teal-800'
                        }`}
                      >
                        {t}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Weight Trend Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-teal-700" />
              <h3 className="text-sm font-bold text-slate-900">
                Weight Trend ({windowDays}d)
              </h3>
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-xl font-extrabold text-slate-900">
                {latestWeightLbs !== undefined
                  ? formatWeight(latestWeightLbs, weightUnit)
                  : '—'}
              </span>
              {weightDelta !== null && (
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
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
          </div>

          <div className="flex gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddWeight((v) => !v)}
              className="px-2.5 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              Log
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Upload className="w-3.5 h-3.5" />
              Import
            </button>
          </div>
        </div>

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

        {weightChartData.length >= 2 ? (
          <div className="w-full h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weightChartData} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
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
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-100">
            Import your <strong>Renpho CSV</strong> or <strong>Apple Health</strong>{' '}
            <code>export.xml</code>, or log 2+ days to plot your weight trend.
          </p>
        )}
      </div>

      {/* Doctor Report Export */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Download className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Doctor Report Export (PDF &amp; CSV)
          </h3>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: '7d', label: 'Last 7d' },
              { id: '14d', label: 'Last 14d' },
              { id: '30d', label: 'Last 30d' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setExportPreset(p.id)}
              className={`py-2 rounded-xl text-xs font-semibold border ${
                exportPreset === p.id
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {exportPreset === 'custom' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                Start Date
              </label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">
                End Date
              </label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport('pdf')}
            className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-50"
          >
            {exporting === 'pdf' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            Doctor PDF
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => void handleExport('csv')}
            className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-sm font-semibold disabled:opacity-50"
          >
            {exporting === 'csv' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-4 h-4 text-teal-700" />
            )}
            Export CSV
          </button>
        </div>
        <p className="text-[11px] text-slate-400">
          Generated 100% locally on your device. Includes medical disclaimer footer.
        </p>
      </div>

      <WeightImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
