import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Barcode,
  Bookmark,
  PenSquare,
  Plus,
  ScanText,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { db } from '../db/database';
import type { DraftFoodReview, SavedMeal } from '../db/types';
import { BarcodeScanner } from './BarcodeScanner';
import { LabelOcrScanner } from './LabelOcrScanner';
import { AiPhotoLogger } from './AiPhotoLogger';
import { MenuScanner } from './MenuScanner';
import { FoodSearchLogger } from './FoodSearchLogger';
import { FoodReviewCard } from './FoodReviewCard';
import {
  formatDisplayDate,
  getLocalDateStr,
  timestampForDateStr,
} from '../utils/dateUtils';

type InputMode = 'none' | 'search' | 'barcode' | 'ocr' | 'ai_photo' | 'menu';

interface LogFoodTabProps {
  selectedDateStr: string;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

export function LogFoodTab({
  selectedDateStr,
  onOpenSettings,
  onNotify,
}: LogFoodTabProps) {
  const [mode, setMode] = useState<InputMode>('none');
  const [draft, setDraft] = useState<DraftFoodReview | null>(null);
  const [search, setSearch] = useState('');

  const savedMeals = useLiveQuery(() => db.savedMeals.toArray(), []) ?? [];
  const filteredMeals = savedMeals.filter((m) =>
    m.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const defaultTimestamp = () => {
    const now = new Date();
    return selectedDateStr === getLocalDateStr()
      ? Date.now()
      : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
  };

  const openManualEntry = () => {
    setMode('none');
    setDraft({
      name: '',
      mealType: 'Lunch',
      source: 'manual',
      timestamp: defaultTimestamp(),
      baseMacros: { calories: 0, carbs: 0, fiber: 0, sugar: 0, protein: 0, fat: 0 },
      servings: 1,
      notes: '',
    });
  };

  const openFavoriteReview = (meal: SavedMeal) => {
    setMode('none');
    setDraft({
      name: meal.name,
      mealType: 'Lunch',
      source: 'favorite',
      timestamp: defaultTimestamp(),
      baseMacros: {
        calories: meal.calories,
        carbs: meal.carbs,
        fiber: meal.fiber,
        sugar: meal.sugar,
        protein: meal.protein,
        fat: meal.fat,
      },
      servings: 1,
      notes: '',
    });
  };

  const quickLogFavorite = async (meal: SavedMeal) => {
    const ts = defaultTimestamp();
    const hour = new Date(ts).getHours();
    await db.foodLogs.add({
      name: meal.name,
      mealType:
        hour < 11 ? 'Breakfast' : hour < 15 ? 'Lunch' : hour < 20 ? 'Dinner' : 'Snack',
      source: 'favorite',
      timestamp: ts,
      dateStr: getLocalDateStr(ts),
      calories: meal.calories,
      carbs: meal.carbs,
      fiber: meal.fiber,
      sugar: meal.sugar,
      protein: meal.protein,
      fat: meal.fat,
    });
    onNotify(`Quick-logged "${meal.name}"`);
  };

  const deleteFavorite = async (meal: SavedMeal) => {
    if (!meal.id) return;
    await db.savedMeals.delete(meal.id);
    onNotify(`Removed "${meal.name}" from My Meals`);
  };

  if (draft) {
    return (
      <div className="space-y-3">
        <FoodReviewCard
          draft={draft}
          onCancel={() => setDraft(null)}
          onSaved={(msg) => {
            setDraft(null);
            setMode('none');
            onNotify(msg);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Log Food</h2>
          <p className="text-xs text-slate-500">
            Logging for <span className="font-semibold">{formatDisplayDate(selectedDateStr)}</span>
          </p>
        </div>
      </div>

      {/* Search Popular Foods Banner ($0 Open Food Facts) */}
      <button
        type="button"
        onClick={() => setMode(mode === 'search' ? 'none' : 'search')}
        className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all ${
          mode === 'search'
            ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-200'
            : 'border-slate-200 bg-white hover:border-teal-300 shadow-sm'
        }`}
      >
        <span className="p-2.5 rounded-xl bg-teal-100 text-teal-800 shrink-0">
          <Search className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-slate-900">
            Search Popular Foods ($0)
          </p>
          <p className="text-xs text-slate-500 truncate">
            Search Publix, grocery &amp; branded nutrition labels
          </p>
        </div>
      </button>

      {/* 4 Input Method Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setMode(mode === 'barcode' ? 'none' : 'barcode')}
          className={`flex flex-col items-start gap-2 p-3.5 rounded-2xl border text-left transition-all ${
            mode === 'barcode'
              ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-200'
              : 'border-slate-200 bg-white hover:border-teal-300 shadow-sm'
          }`}
        >
          <span className="p-2 rounded-xl bg-teal-100 text-teal-800">
            <Barcode className="w-5 h-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">Scan Barcode</p>
            <p className="text-[11px] text-slate-500">$0 Open Food Facts</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode(mode === 'ocr' ? 'none' : 'ocr')}
          className={`flex flex-col items-start gap-2 p-3.5 rounded-2xl border text-left transition-all ${
            mode === 'ocr'
              ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-200'
              : 'border-slate-200 bg-white hover:border-teal-300 shadow-sm'
          }`}
        >
          <span className="p-2 rounded-xl bg-emerald-100 text-emerald-800">
            <ScanText className="w-5 h-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">Nutrition Label</p>
            <p className="text-[11px] text-slate-500">$0 Offline OCR</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMode(mode === 'ai_photo' ? 'none' : 'ai_photo')}
          className={`flex flex-col items-start gap-2 p-3.5 rounded-2xl border text-left transition-all ${
            mode === 'ai_photo'
              ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-200'
              : 'border-slate-200 bg-white hover:border-indigo-300 shadow-sm'
          }`}
        >
          <span className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
            <Sparkles className="w-5 h-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">AI Meal Photo</p>
            <p className="text-[11px] text-slate-500">Optional Gemini BYOK</p>
          </div>
        </button>

        <button
          type="button"
          onClick={openManualEntry}
          className="flex flex-col items-start gap-2 p-3.5 rounded-2xl border border-slate-200 bg-white hover:border-teal-300 shadow-sm text-left transition-all"
        >
          <span className="p-2 rounded-xl bg-slate-100 text-slate-700">
            <PenSquare className="w-5 h-5" />
          </span>
          <div>
            <p className="text-sm font-bold text-slate-900">Manual Entry</p>
            <p className="text-[11px] text-slate-500">100% offline &amp; fast</p>
          </div>
        </button>
      </div>

      {/* MenuFit-Style Restaurant Menu Scanner Banner */}
      <button
        type="button"
        onClick={() => setMode(mode === 'menu' ? 'none' : 'menu')}
        className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all ${
          mode === 'menu'
            ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-200'
            : 'border-teal-200 bg-gradient-to-r from-teal-50 to-emerald-50 hover:border-teal-400 shadow-sm'
        }`}
      >
        <span className="p-2.5 rounded-xl bg-teal-700 text-white shrink-0">
          <UtensilsCrossed className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-extrabold text-slate-900">
            Scan Restaurant Menu
          </p>
          <p className="text-xs text-teal-800">
            Best Matches · Healthify swaps · What to Skip (tailored to today&apos;s goals)
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-white border border-teal-200 text-[10px] font-bold text-teal-800 uppercase shrink-0">
          New
        </span>
      </button>

      {/* Active Input Panel */}
      {mode === 'search' && (
        <FoodSearchLogger
          selectedDateStr={selectedDateStr}
          onResult={(d) => setDraft(d)}
          onClose={() => setMode('none')}
        />
      )}
      {mode === 'menu' && (
        <MenuScanner
          selectedDateStr={selectedDateStr}
          onResult={(d) => setDraft(d)}
          onOpenSettings={onOpenSettings}
          onClose={() => setMode('none')}
        />
      )}
      {mode === 'barcode' && (
        <BarcodeScanner
          selectedDateStr={selectedDateStr}
          onResult={(d) => setDraft(d)}
          onClose={() => setMode('none')}
        />
      )}
      {mode === 'ocr' && (
        <LabelOcrScanner
          selectedDateStr={selectedDateStr}
          onResult={(d) => setDraft(d)}
          onClose={() => setMode('none')}
        />
      )}
      {mode === 'ai_photo' && (
        <AiPhotoLogger
          selectedDateStr={selectedDateStr}
          onResult={(d) => setDraft(d)}
          onOpenSettings={onOpenSettings}
          onClose={() => setMode('none')}
        />
      )}

      {/* My Meals (Favorites) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              My Meals ({savedMeals.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">1-tap log or edit</span>
        </div>

        <div className="p-3 border-b border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search saved meals..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {filteredMeals.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-600">
              {savedMeals.length === 0
                ? 'No saved meals yet'
                : 'No meals match your search'}
            </p>
            <p className="text-xs text-slate-400">
              Toggle &ldquo;Save to My Meals&rdquo; when logging any food, or load sample
              data in Settings.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filteredMeals.map((meal) => (
              <li key={meal.id} className="p-3 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openFavoriteReview(meal)}
                  className="flex-1 min-w-0 text-left"
                >
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {meal.name}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    <span className="font-semibold text-emerald-700">
                      {meal.fiber}g fiber
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-amber-700">
                      {meal.sugar}g sugar
                    </span>{' '}
                    · {meal.carbs}g carbs · {meal.calories} cal
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => void quickLogFavorite(meal)}
                  className="px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Log
                </button>
                <button
                  type="button"
                  onClick={() => void deleteFavorite(meal)}
                  className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                  aria-label={`Delete ${meal.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
