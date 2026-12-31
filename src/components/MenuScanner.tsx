import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  CheckCircle2,
  ImagePlus,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  UtensilsCrossed,
  Wand2,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import type { DraftFoodReview } from '../db/types';
import { getActiveProviderConfig, isAiConfigured } from '../services/aiVision';
import {
  analyzeRestaurantMenu,
  type MenuRecommendation,
  type MenuScanResult,
} from '../services/menuScanner';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getLocalDateStr, timestampForDateStr } from '../utils/dateUtils';

const QUICK_RESTAURANTS = [
  'Chipotle',
  'Panera',
  'Chick-fil-A',
  'Sweetgreen',
  'Olive Garden',
];

function MacroSplitBar({
  carbs,
  protein,
  fat,
}: {
  carbs: number;
  protein: number;
  fat: number;
}) {
  const cCal = Math.max(0, carbs * 4);
  const pCal = Math.max(0, protein * 4);
  const fCal = Math.max(0, fat * 9);
  const total = Math.max(1, cCal + pCal + fCal);
  return (
    <div className="space-y-1">
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex">
        <div
          className="bg-sky-500 h-full"
          style={{ width: `${(cCal / total) * 100}%` }}
          title={`Carbs ${carbs}g`}
        />
        <div
          className="bg-teal-600 h-full"
          style={{ width: `${(pCal / total) * 100}%` }}
          title={`Protein ${protein}g`}
        />
        <div
          className="bg-amber-400 h-full"
          style={{ width: `${(fCal / total) * 100}%` }}
          title={`Fat ${fat}g`}
        />
      </div>
      <div className="flex justify-between text-[10px] font-medium text-slate-500">
        <span>C {carbs}g</span>
        <span>P {protein}g</span>
        <span>F {fat}g</span>
      </div>
    </div>
  );
}

interface MenuScannerProps {
  selectedDateStr: string;
  onResult: (draft: DraftFoodReview) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function MenuScanner({
  selectedDateStr,
  onResult,
  onOpenSettings,
  onClose,
}: MenuScannerProps) {
  const isOnline = useOnlineStatus();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const [restaurantQuery, setRestaurantQuery] = useState('');
  const [preferencesNote, setPreferencesNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [scanResult, setScanResult] = useState<MenuScanResult | null>(null);

  const goals = useLiveQuery(() => db.userGoals.get('default'), []) ?? DEFAULT_GOALS;
  const dayFoods =
    useLiveQuery(
      () => db.foodLogs.where('dateStr').equals(selectedDateStr).toArray(),
      [selectedDateStr],
    ) ?? [];

  const eatenFiber = dayFoods.reduce((s, f) => s + f.fiber, 0);
  const eatenSugar = dayFoods.reduce((s, f) => s + f.sugar, 0);
  const eatenCarbs = dayFoods.reduce((s, f) => s + f.carbs, 0);
  const remaining = {
    fiberRemaining: Math.max(0, Math.round((goals.fiberGoal - eatenFiber) * 10) / 10),
    sugarRemaining: Math.max(0, Math.round((goals.sugarLimit - eatenSugar) * 10) / 10),
    carbsRemaining: Math.max(0, Math.round((goals.carbsGoal - eatenCarbs) * 10) / 10),
  };

  const { provider, settings } = getActiveProviderConfig();
  const configured = isAiConfigured();

  const runScan = async (options: { file?: File; queryOverride?: string }) => {
    setLoading(true);
    setError('');
    try {
      const result = await analyzeRestaurantMenu({
        file: options.file,
        restaurantQuery: options.queryOverride ?? restaurantQuery,
        preferencesNote,
        remaining,
        goals,
      });
      setScanResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze menu.');
    } finally {
      setLoading(false);
    }
  };

  const logPick = (pick: MenuRecommendation) => {
    const now = new Date();
    const ts =
      selectedDateStr === getLocalDateStr()
        ? Date.now()
        : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
    const notesParts: string[] = [];
    if (pick.healthifyTip) notesParts.push(`Healthify swap: ${pick.healthifyTip}`);
    if (pick.why) notesParts.push(pick.why);
    if (pick.gutNote) notesParts.push(`Gut note: ${pick.gutNote}`);

    onResult({
      name: scanResult?.restaurantName
        ? `${scanResult.restaurantName} — ${pick.name}`
        : pick.name,
      mealType:
        now.getHours() < 11
          ? 'Breakfast'
          : now.getHours() < 15
            ? 'Lunch'
            : now.getHours() < 20
              ? 'Dinner'
              : 'Snack',
      source: 'ai_photo',
      timestamp: ts,
      baseMacros: pick.macros,
      servings: 1,
      notes: notesParts.join(' · '),
    });
  };

  const renderPickCard = (pick: MenuRecommendation, idx: number) => {
    const styles =
      pick.tier === 'best'
        ? {
            card: 'bg-emerald-50/50 border-emerald-200',
            badge: 'bg-emerald-700 text-white',
            btn: 'bg-emerald-700 hover:bg-emerald-800 text-white',
          }
        : pick.tier === 'healthify'
          ? {
              card: 'bg-amber-50/50 border-amber-200',
              badge: 'bg-amber-600 text-white',
              btn: 'bg-amber-600 hover:bg-amber-700 text-white',
            }
          : {
              card: 'bg-red-50/40 border-red-200',
              badge: 'bg-red-600 text-white',
              btn: 'bg-white border border-red-200 text-red-700 hover:bg-red-50',
            };

    return (
      <div
        key={`${pick.tier}-${idx}`}
        className={`rounded-2xl border p-3.5 space-y-2.5 ${styles.card}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 leading-snug">
              {pick.name}
            </h4>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{pick.why}</p>
          </div>
          <span
            className={`px-2 py-1 rounded-full text-[11px] font-extrabold shrink-0 ${styles.badge}`}
          >
            {pick.score}
          </span>
        </div>

        {pick.healthifyTip && (
          <div className="rounded-xl bg-white/90 border border-amber-200 px-3 py-2 text-xs text-amber-950 flex items-start gap-2">
            <Wand2 className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Healthify swap:</strong> {pick.healthifyTip}
            </span>
          </div>
        )}

        {/* Macro pills */}
        <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
          <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-800">
            {pick.macros.fiber}g fiber
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-amber-800">
            {pick.macros.sugar}g sugar
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
            {pick.macros.calories} cal
          </span>
        </div>

        <MacroSplitBar
          carbs={pick.macros.carbs}
          protein={pick.macros.protein}
          fat={pick.macros.fat}
        />

        {pick.gutNote && (
          <p className="text-[11px] text-slate-600 italic">Gut note: {pick.gutNote}</p>
        )}

        {pick.tier !== 'skip' && (
          <button
            type="button"
            onClick={() => logPick(pick)}
            className={`w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${styles.btn}`}
          >
            <Plus className="w-3.5 h-3.5" />
            Log This Order (Editable)
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-gradient-to-r from-teal-50 to-emerald-50">
        <div className="flex items-center gap-2">
          <UtensilsCrossed className="w-4 h-4 text-teal-700" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Restaurant Menu Scanner
            </h3>
            <p className="text-[10px] font-semibold text-teal-700 uppercase tracking-wide">
              Best Match · Healthify · Skip
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-white"
          aria-label="Close menu scanner"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Remaining Budget Strip */}
        <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-xl p-2.5 border border-slate-200">
          <div>
            <p className="text-[10px] font-semibold text-slate-500">Fiber Needed</p>
            <p className="text-sm font-extrabold text-emerald-700">
              {remaining.fiberRemaining}g
            </p>
          </div>
          <div className="border-x border-slate-200">
            <p className="text-[10px] font-semibold text-slate-500">Sugar Left</p>
            <p className="text-sm font-extrabold text-amber-700">
              {remaining.sugarRemaining}g
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-slate-500">Carbs Left</p>
            <p className="text-sm font-extrabold text-sky-700">
              {remaining.carbsRemaining}g
            </p>
          </div>
        </div>

        {!configured ? (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 space-y-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div className="text-sm text-indigo-950 space-y-1">
                <p className="font-semibold">Connect a free AI provider first</p>
                <p className="text-xs text-indigo-800 leading-relaxed">
                  Add your own free API key (OpenRouter, Groq, or Google Gemini) in
                  Settings to score restaurant menus and get personalized &ldquo;Healthify&rdquo;
                  swaps.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Settings className="w-4 h-4" />
              Open Settings to Configure AI
            </button>
          </div>
        ) : (
          <>
            {!isOnline && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
                <span>You are offline. Menu scanning requires an internet connection.</span>
              </div>
            )}

            {!scanResult && !loading && (
              <div className="space-y-3">
                {/* Restaurant Name Lookup */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Type a restaurant name or cuisine
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={restaurantQuery}
                      onChange={(e) => setRestaurantQuery(e.target.value)}
                      placeholder="e.g., Chipotle, Panera, Thai food..."
                      className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="button"
                      disabled={!isOnline || !restaurantQuery.trim()}
                      onClick={() => void runScan({})}
                      className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-40 flex items-center gap-1.5 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Score Menu
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_RESTAURANTS.map((name) => (
                      <button
                        key={name}
                        type="button"
                        disabled={!isOnline}
                        onClick={() => {
                          setRestaurantQuery(name);
                          void runScan({ queryOverride: name });
                        }}
                        className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 hover:text-teal-800 border border-slate-200 text-[11px] font-semibold text-slate-700 disabled:opacity-40"
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Dietary Note */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Optional gut / diet preference note
                  </label>
                  <input
                    type="text"
                    value={preferencesNote}
                    onChange={(e) => setPreferencesNote(e.target.value)}
                    placeholder='e.g., "high fiber, low sugar, avoid dairy & fried foods"'
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                {/* Divider */}
                <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-400 uppercase">
                  <span className="flex-1 h-px bg-slate-200" />
                  <span>Or scan a printed menu photo</span>
                  <span className="flex-1 h-px bg-slate-200" />
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void runScan({ file: f });
                    e.target.value = '';
                  }}
                />
                <input
                  ref={uploadInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void runScan({ file: f });
                    e.target.value = '';
                  }}
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    <Camera className="w-5 h-5" />
                    Snap Menu Photo
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={() => uploadInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-50"
                  >
                    <ImagePlus className="w-5 h-5 text-teal-700" />
                    Upload Menu Image
                  </button>
                </div>

                <p className="text-[11px] text-slate-500 text-center">
                  Using <strong>{provider.label}</strong> · <code>{settings.model}</code>
                </p>
              </div>
            )}

            {loading && (
              <div className="p-6 rounded-xl bg-teal-50 border border-teal-100 flex flex-col items-center gap-2 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
                <p className="text-sm font-bold text-teal-900">
                  Scoring menu against today&apos;s goals...
                </p>
                <p className="text-xs text-teal-700">
                  Finding high-fiber best matches, Healthify swaps &amp; hidden sugar traps.
                </p>
              </div>
            )}

            {scanResult && !loading && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 bg-slate-50 rounded-xl p-3 border border-slate-200">
                  <div>
                    <h4 className="text-base font-extrabold text-slate-900">
                      {scanResult.restaurantName}
                    </h4>
                    {scanResult.summary && (
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        {scanResult.summary}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setScanResult(null)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    New
                  </button>
                </div>

                {scanResult.bestMatches.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      <CheckCircle2 className="w-4 h-4" />
                      Best Matches ({scanResult.bestMatches.length})
                    </div>
                    {scanResult.bestMatches.map(renderPickCard)}
                  </div>
                )}

                {scanResult.healthifyPicks.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-amber-800">
                      <Wand2 className="w-4 h-4" />
                      Healthify These Orders ({scanResult.healthifyPicks.length})
                    </div>
                    {scanResult.healthifyPicks.map(renderPickCard)}
                  </div>
                )}

                {scanResult.skipPicks.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-red-700">
                      <XCircle className="w-4 h-4" />
                      Better to Skip ({scanResult.skipPicks.length})
                    </div>
                    {scanResult.skipPicks.map(renderPickCard)}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1.5">
            <p>{error}</p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-semibold text-red-800 underline"
            >
              Open Settings to check key or switch provider
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
