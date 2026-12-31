import { useRef, useState } from 'react';
import { Loader2, Plus, Search, WifiOff, X } from 'lucide-react';
import { searchFoods, type FoodSearchItem } from '../services/foodSearch';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { DraftFoodReview } from '../db/types';
import { getLocalDateStr, timestampForDateStr } from '../utils/dateUtils';

const EXAMPLE_SEARCHES = [
  'Publix Ultimate Sub',
  'Chobani Greek Yogurt',
  "Dave's Killer Bread",
  'Quaker Oats',
];

interface FoodSearchLoggerProps {
  selectedDateStr: string;
  onResult: (draft: DraftFoodReview) => void;
  onClose: () => void;
}

export function FoodSearchLogger({
  selectedDateStr,
  onResult,
  onClose,
}: FoodSearchLoggerProps) {
  const isOnline = useOnlineStatus();
  const abortRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<FoodSearchItem[]>([]);

  const runSearch = async (termOverride?: string) => {
    const term = (termOverride ?? query).trim();
    if (!term) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setHasSearched(true);
    try {
      const items = await searchFoods(term, controller.signal);
      setResults(items);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setResults([]);
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const selectItem = (item: FoodSearchItem) => {
    const now = new Date();
    const ts =
      selectedDateStr === getLocalDateStr()
        ? Date.now()
        : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
    onResult({
      name: item.name,
      mealType:
        now.getHours() < 11
          ? 'Breakfast'
          : now.getHours() < 15
            ? 'Lunch'
            : now.getHours() < 20
              ? 'Dinner'
              : 'Snack',
      source: 'search',
      timestamp: ts,
      baseMacros: item.macros,
      servings: 1,
      servingLabel: item.servingLabel,
      notes: item.basisNote,
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Search Popular Foods ($0 Open Food Facts)
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            abortRef.current?.abort();
            onClose();
          }}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close food search"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-3">
        {!isOnline && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
            <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              You are offline. Food search requires internet — use{' '}
              <strong>Label OCR</strong>, <strong>My Meals</strong>, or{' '}
              <strong>Manual Entry</strong> offline.
            </span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g., Publix Ultimate Sub, Chobani..."
            className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <button
            type="submit"
            disabled={!isOnline || loading || !query.trim()}
            className="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5 shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            Search
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_SEARCHES.map((term) => (
            <button
              key={term}
              type="button"
              disabled={!isOnline || loading}
              onClick={() => {
                setQuery(term);
                void runSearch(term);
              }}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 hover:text-teal-800 border border-slate-200 text-[11px] font-semibold text-slate-700 disabled:opacity-40"
            >
              {term}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading && (
          <div className="py-6 flex items-center justify-center gap-2 text-teal-700 text-sm font-semibold">
            <Loader2 className="w-5 h-5 animate-spin" />
            Searching Open Food Facts...
          </div>
        )}

        {!loading && hasSearched && !error && results.length === 0 && (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-1">
            <p className="text-sm font-semibold text-slate-700">
              No nutrition labels matched &ldquo;{query.trim()}&rdquo;
            </p>
            <p className="text-xs text-slate-500">
              Try a shorter name (e.g., &ldquo;Publix sub&rdquo; or &ldquo;Italian sub&rdquo;), or
              use <strong>Barcode</strong> / <strong>Label OCR</strong> /{' '}
              <strong>Manual Entry</strong>.
            </p>
          </div>
        )}

        {!loading && results.length > 0 && (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-96 overflow-y-auto">
            {results.map((item, idx) => (
              <li
                key={`${item.code}-${idx}`}
                className="p-3 flex items-start gap-3 hover:bg-slate-50/70"
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-slate-900 leading-snug">
                    {item.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500">
                    Serving: {item.servingLabel}
                  </p>
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-emerald-700">
                      {item.macros.fiber}g fiber
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-amber-700">
                      {item.macros.sugar}g sugar
                    </span>{' '}
                    · {item.macros.carbs}g C · {item.macros.protein}g P ·{' '}
                    {item.macros.fat}g F · {item.macros.calories} cal
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => selectItem(item)}
                  className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Select
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
