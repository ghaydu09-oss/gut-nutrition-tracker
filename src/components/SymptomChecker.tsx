import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Info,
  Lightbulb,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Utensils,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import {
  analyzeRecentLogs,
  getSymptomGuidance,
  RED_FLAG_OPTIONS,
  SYMPTOM_OPTIONS,
  type GuidanceSection,
} from '../services/gutSuggestions';
import { getLocalDateStr, shiftDateStr } from '../utils/dateUtils';

const CATEGORY_META: Record<
  GuidanceSection['category'],
  { icon: typeof Droplets; color: string; bg: string }
> = {
  hydration: { icon: Droplets, color: 'text-cyan-700', bg: 'bg-cyan-50 border-cyan-200' },
  diet: { icon: Utensils, color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
  routine: { icon: Lightbulb, color: 'text-teal-700', bg: 'bg-teal-50 border-teal-200' },
  doctor: { icon: Stethoscope, color: 'text-amber-800', bg: 'bg-amber-50 border-amber-200' },
};

export function SymptomChecker() {
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [redFlags, setRedFlags] = useState<string[]>([]);

  const today = getLocalDateStr();
  const startDateStr = shiftDateStr(today, -6);

  const goals =
    useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const foods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').between(startDateStr, today, true, true).toArray(),
      [startDateStr, today],
    ) ?? [];
  const waters =
    useLiveQuery(
      () => db.waterLogs.where('dateStr').between(startDateStr, today, true, true).toArray(),
      [startDateStr, today],
    ) ?? [];
  const bowels =
    useLiveQuery(
      () => db.bowelLogs.where('dateStr').between(startDateStr, today, true, true).toArray(),
      [startDateStr, today],
    ) ?? [];
  const latestBm = useLiveQuery(
    () => db.bowelLogs.orderBy('timestamp').reverse().limit(1).toArray(),
    [],
  );

  const { context, insights } = useMemo(
    () =>
      analyzeRecentLogs({
        foods,
        waters,
        bowels,
        goals,
        lastBmTimestamp: latestBm?.[0]?.timestamp,
      }),
    [foods, waters, bowels, goals, latestBm],
  );

  const guidance = useMemo(
    () => getSymptomGuidance(selectedSymptoms, redFlags, context),
    [selectedSymptoms, redFlags, context],
  );

  const toggle = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-4">
      {/* Personalized Insights from last 7 days */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Personalized Insights (Last 7 Days)
          </h3>
        </div>

        {insights.map((insight) => {
          const styles =
            insight.severity === 'attention'
              ? {
                  card: 'bg-amber-50/70 border-amber-200',
                  icon: AlertTriangle,
                  iconClass: 'text-amber-700',
                  title: 'text-amber-950',
                }
              : insight.severity === 'good'
                ? {
                    card: 'bg-emerald-50/70 border-emerald-200',
                    icon: CheckCircle2,
                    iconClass: 'text-emerald-700',
                    title: 'text-emerald-950',
                  }
                : {
                    card: 'bg-white border-slate-200',
                    icon: Info,
                    iconClass: 'text-teal-700',
                    title: 'text-slate-900',
                  };
          const Icon = styles.icon;
          return (
            <div
              key={insight.id}
              className={`rounded-2xl border p-3.5 shadow-sm space-y-1.5 ${styles.card}`}
            >
              <div className="flex items-start gap-2">
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${styles.iconClass}`} />
                <div className="space-y-1">
                  <p className={`text-sm font-bold ${styles.title}`}>{insight.title}</p>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {insight.summary}
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5 pt-0.5">
                    {insight.actions.map((a, i) => (
                      <li key={i} className="text-xs text-slate-700 leading-relaxed">
                        {a}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Interactive Symptom Checker */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Gut Symptom Checker
            </h3>
            <p className="text-xs text-slate-500">
              Tap what you&apos;re feeling for tailored tips grounded in your logs
            </p>
          </div>
          {(selectedSymptoms.length > 0 || redFlags.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setSelectedSymptoms([]);
                setRedFlags([]);
              }}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg bg-slate-100 shrink-0"
            >
              Clear
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SYMPTOM_OPTIONS.map((sym) => {
            const active = selectedSymptoms.includes(sym.id);
            return (
              <button
                key={sym.id}
                type="button"
                onClick={() => toggle(selectedSymptoms, sym.id, setSelectedSymptoms)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  active
                    ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-200'
                    : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">{sym.label}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{sym.description}</p>
              </button>
            );
          })}
        </div>

        {/* Red-Flag Safety Check */}
        <div className="border-t border-slate-100 pt-3 space-y-2">
          <div className="flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-red-600" />
            <p className="text-xs font-bold text-slate-800">
              Safety Check — Any of these red flags?
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RED_FLAG_OPTIONS.map((rf) => {
              const active = redFlags.includes(rf.id);
              return (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => toggle(redFlags, rf.id, setRedFlags)}
                  className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-red-50/60 text-red-800 border-red-200 hover:bg-red-100'
                  }`}
                >
                  {rf.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Red-Flag Alert */}
      {guidance.hasRedFlag && (
        <div className="rounded-2xl border-2 border-red-500 bg-red-50 p-4 flex items-start gap-3 shadow-sm">
          <ShieldAlert className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-red-900">
              Please Check With a Doctor Promptly
            </p>
            <p className="text-xs text-red-800 leading-relaxed">
              {guidance.redFlagBanner}
            </p>
          </div>
        </div>
      )}

      {/* Actionable Suggestions */}
      {guidance.sections.length > 0 && (
        <div className="space-y-2.5">
          {guidance.sections.map((section) => {
            const meta = CATEGORY_META[section.category];
            const Icon = meta.icon;
            return (
              <div
                key={section.title}
                className={`rounded-2xl border p-3.5 space-y-2 ${meta.bg}`}
              >
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 ${meta.color}`} />
                  <h4 className={`text-sm font-bold ${meta.color}`}>
                    {section.title}
                  </h4>
                </div>
                <ul className="list-disc pl-5 space-y-1">
                  {section.items.map((item, idx) => (
                    <li key={idx} className="text-xs text-slate-800 leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-500 text-center px-2">
        Educational tracking suggestions only — not a medical diagnosis or treatment plan.
      </p>
    </div>
  );
}
