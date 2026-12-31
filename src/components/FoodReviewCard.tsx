import { useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiMealItem,
  DraftFoodReview,
  FoodLog,
  MacroTotals,
  MealType,
} from '../db/types';
import { db } from '../db/database';
import { sumAiItems } from '../services/geminiApi';
import {
  fromDateTimeLocalValue,
  getLocalDateStr,
  toDateTimeLocalValue,
} from '../utils/dateUtils';

const MEAL_TYPES: MealType[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

const SOURCE_LABELS: Record<DraftFoodReview['source'], string> = {
  manual: 'Manual Entry',
  barcode: 'Barcode Scan',
  ocr: 'Label OCR',
  ai_photo: 'AI Photo Estimate',
  favorite: 'My Meal',
  search: 'Food Search',
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function scaleMacros(base: MacroTotals, servings: number): MacroTotals {
  const s = Number.isFinite(servings) && servings > 0 ? servings : 1;
  return {
    calories: Math.round(base.calories * s),
    carbs: round1(base.carbs * s),
    fiber: round1(base.fiber * s),
    sugar: round1(base.sugar * s),
    protein: round1(base.protein * s),
    fat: round1(base.fat * s),
  };
}

interface FoodReviewCardProps {
  draft: DraftFoodReview;
  onCancel: () => void;
  onSaved: (message: string) => void;
}

export function FoodReviewCard({ draft, onCancel, onSaved }: FoodReviewCardProps) {
  const [name, setName] = useState(draft.name);
  const [mealType, setMealType] = useState<MealType>(draft.mealType);
  const [timestamp, setTimestamp] = useState(draft.timestamp);
  const [servingsText, setServingsText] = useState(String(draft.servings || 1));
  const [baseMacros, setBaseMacros] = useState<MacroTotals>(draft.baseMacros);
  const [editingField, setEditingField] = useState<{
    key: keyof MacroTotals;
    raw: string;
  } | null>(null);
  const [notes, setNotes] = useState(draft.notes);
  const [saveToFavorites, setSaveToFavorites] = useState(false);
  const [aiItems, setAiItems] = useState<AiMealItem[]>(draft.aiItems ?? []);
  const [showAiItems, setShowAiItems] = useState(Boolean(draft.aiItems?.length));
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedServings = parseFloat(servingsText);
  const servings =
    Number.isFinite(parsedServings) && parsedServings > 0 ? parsedServings : 1;

  const displayedMacros = scaleMacros(baseMacros, servings);

  const setServingsPreset = (value: number) => {
    const clean = Math.max(0.25, Math.round(value * 100) / 100);
    setEditingField(null);
    setServingsText(String(clean));
  };

  const handleServingsChange = (raw: string) => {
    if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
      setEditingField(null);
      setServingsText(raw);
    }
  };

  const handleServingsBlur = () => {
    const n = parseFloat(servingsText);
    if (!Number.isFinite(n) || n <= 0) {
      setServingsText('1');
    } else {
      setServingsText(String(Math.round(n * 100) / 100));
    }
  };

  const updateDisplayedMacro = (key: keyof MacroTotals, raw: string) => {
    setEditingField({ key, raw });
    if (raw === '' || raw === '.') return;
    const num = Math.max(0, parseFloat(raw));
    if (!Number.isFinite(num)) return;
    const s = servings > 0 ? servings : 1;
    // Store exact unrounded ratio to prevent drift when toggling servings.
    setBaseMacros((prev) => ({
      ...prev,
      [key]: num / s,
    }));
  };

  const updateAiItem = (idx: number, field: keyof AiMealItem, value: string) => {
    setAiItems((prev) => {
      const next = prev.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'name' || field === 'portion') {
          return { ...item, [field]: value };
        }
        const n = Math.max(0, parseFloat(value) || 0);
        return { ...item, [field]: field === 'calories' ? Math.round(n) : round1(n) };
      });
      setBaseMacros(sumAiItems(next));
      return next;
    });
  };

  const removeAiItem = (idx: number) => {
    setAiItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length > 0) {
        setBaseMacros(sumAiItems(next));
      }
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter a food or meal name.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const finalMacros = scaleMacros(baseMacros, servings);
      const record: FoodLog = {
        ...(draft.existingId ? { id: draft.existingId } : {}),
        name: cleanName,
        mealType,
        source: draft.source,
        timestamp,
        dateStr: getLocalDateStr(timestamp),
        calories: finalMacros.calories,
        carbs: finalMacros.carbs,
        fiber: finalMacros.fiber,
        sugar: finalMacros.sugar,
        protein: finalMacros.protein,
        fat: finalMacros.fat,
        photoThumb: draft.photoThumb,
        notes: notes.trim() || undefined,
      };

      if (draft.existingId) {
        await db.foodLogs.put(record);
      } else {
        await db.foodLogs.add(record);
      }

      if (saveToFavorites) {
        await db.savedMeals.add({
          name: cleanName,
          calories: finalMacros.calories,
          carbs: finalMacros.carbs,
          fiber: finalMacros.fiber,
          sugar: finalMacros.sugar,
          protein: finalMacros.protein,
          fat: finalMacros.fat,
        });
      }

      onSaved(
        draft.existingId
          ? 'Food entry updated'
          : saveToFavorites
            ? `Logged "${cleanName}" & saved to My Meals`
            : `Logged "${cleanName}"`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save food log.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-teal-50 border-b border-teal-100">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-teal-800">
            {draft.source === 'ai_photo' && <Sparkles className="w-3.5 h-3.5" />}
            {draft.existingId ? 'Edit Food Log' : `Review · ${SOURCE_LABELS[draft.source]}`}
          </span>
          {draft.servingLabel && (
            <p className="text-xs text-teal-700 mt-0.5">Base: {draft.servingLabel}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 -mr-1 rounded-xl text-slate-500 hover:bg-white hover:text-slate-800 transition-colors"
          aria-label="Cancel review"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Photo Thumbnail + Name */}
        <div className="flex gap-3 items-start">
          {draft.photoThumb && (
            <img
              src={draft.photoThumb}
              alt="Meal thumbnail"
              className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
            />
          )}
          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Food / Meal Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Oatmeal with berries"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
              />
            </div>
            {draft.aiConfidence && (
              <span className="inline-block text-xs font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                AI Confidence: {draft.aiConfidence}
              </span>
            )}
          </div>
        </div>

        {/* Meal Type + Date/Time */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-600">Meal Type</label>
          <div className="grid grid-cols-4 gap-1.5">
            {MEAL_TYPES.map((mt) => (
              <button
                key={mt}
                type="button"
                onClick={() => setMealType(mt)}
                className={`py-2 px-1 rounded-xl text-xs font-semibold border transition-colors ${
                  mealType === mt
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {mt}
              </button>
            ))}
          </div>
        </div>

        {/* Servings (full width for comfortable mobile typing & tapping) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-600">
              Servings Multiplier
            </label>
            <span className="text-[11px] font-medium text-teal-700">
              Scales all nutrition totals below
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => setServingsPreset(servings - 0.25)}
                className="px-3 py-2 text-base font-bold text-slate-700 hover:bg-slate-100 active:bg-slate-200 border-r border-slate-200"
                aria-label="Decrease servings"
              >
                −
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={servingsText}
                onChange={(e) => handleServingsChange(e.target.value)}
                onBlur={handleServingsBlur}
                aria-label="Servings"
                className="w-14 py-2 text-center text-sm font-bold text-slate-900 focus:outline-none focus:bg-teal-50/40"
              />
              <button
                type="button"
                onClick={() => setServingsPreset(servings + 0.25)}
                className="px-3 py-2 text-base font-bold text-slate-700 hover:bg-slate-100 active:bg-slate-200 border-l border-slate-200"
                aria-label="Increase servings"
              >
                +
              </button>
            </div>
            <div className="flex-1 grid grid-cols-4 gap-1.5">
              {[0.5, 1, 1.5, 2].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setServingsPreset(preset)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-colors ${
                    Math.abs(servings - preset) < 0.001
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset}×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Date & Time */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Date &amp; Time
          </label>
          <input
            type="datetime-local"
            value={toDateTimeLocalValue(timestamp)}
            onChange={(e) => setTimestamp(fromDateTimeLocalValue(e.target.value))}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {/* Nutrition Fields */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-2">
            Nutrition Totals (editable)
          </label>
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { key: 'fiber', label: 'Fiber (g)', accent: 'border-emerald-300 bg-emerald-50/40' },
                { key: 'sugar', label: 'Sugar (g)', accent: 'border-amber-300 bg-amber-50/40' },
                { key: 'carbs', label: 'Carbs (g)', accent: 'border-sky-300 bg-sky-50/40' },
                { key: 'calories', label: 'Calories', accent: 'border-slate-200 bg-white' },
                { key: 'protein', label: 'Protein (g)', accent: 'border-slate-200 bg-white' },
                { key: 'fat', label: 'Fat (g)', accent: 'border-slate-200 bg-white' },
              ] as const
            ).map(({ key, label, accent }) => (
              <div key={key} className={`rounded-xl border p-2 ${accent}`}>
                <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                  {label}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={
                    editingField?.key === key
                      ? editingField.raw
                      : String(displayedMacros[key])
                  }
                  onFocus={() =>
                    setEditingField({
                      key,
                      raw: displayedMacros[key] === 0 ? '' : String(displayedMacros[key]),
                    })
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '' || /^\d*\.?\d*$/.test(raw)) {
                      updateDisplayedMacro(key, raw);
                    }
                  }}
                  onBlur={() => setEditingField(null)}
                  className="w-full bg-transparent text-base font-bold text-slate-900 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>

        {/* AI Itemized Breakdown */}
        {aiItems.length > 0 && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAiItems((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2.5 text-left text-xs font-semibold text-indigo-900"
            >
              <span>AI Itemized Breakdown ({aiItems.length} items)</span>
              {showAiItems ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {showAiItems && (
              <div className="px-3 pb-3 space-y-2 border-t border-indigo-100 pt-2">
                {aiItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-white rounded-xl p-2.5 border border-indigo-100 space-y-2"
                  >
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => updateAiItem(idx, 'name', e.target.value)}
                        className="flex-1 text-xs font-semibold px-2 py-1 rounded-lg border border-slate-200"
                      />
                      <input
                        type="text"
                        value={item.portion}
                        onChange={(e) => updateAiItem(idx, 'portion', e.target.value)}
                        className="w-24 text-xs px-2 py-1 rounded-lg border border-slate-200 text-slate-600"
                      />
                      <button
                        type="button"
                        onClick={() => removeAiItem(idx)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        aria-label="Remove item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-6 gap-1 text-[10px]">
                      {(['calories', 'carbs', 'fiber', 'sugar', 'protein', 'fat'] as const).map(
                        (k) => (
                          <div key={k}>
                            <span className="text-slate-500 block capitalize">
                              {k === 'calories' ? 'Cal' : k.slice(0, 4)}
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              step={k === 'calories' ? '1' : '0.1'}
                              value={item[k]}
                              onChange={(e) => updateAiItem(idx, k, e.target.value)}
                              className="w-full px-1 py-0.5 rounded border border-slate-200 text-[11px] font-semibold"
                            />
                          </div>
                        ),
                      )}
                    </div>
                  </div>
                ))}
                <p className="text-[11px] text-indigo-700">
                  Editing or removing items automatically updates totals above.
                </p>
              </div>
            )}
          </div>
        )}

        {/* OCR raw text collapsible */}
        {draft.ocrRawText && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRawOcr((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-600"
            >
              <span>View raw OCR text</span>
              {showRawOcr ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {showRawOcr && (
              <pre className="px-3 pb-3 text-[11px] text-slate-600 whitespace-pre-wrap max-h-40 overflow-y-auto border-t border-slate-200 pt-2">
                {draft.ocrRawText}
              </pre>
            )}
          </div>
        )}

        {/* Notes */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Notes (optional)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ingredients, brand, how you felt..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {/* Save to My Meals toggle */}
        {!draft.existingId && (
          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={saveToFavorites}
              onChange={(e) => setSaveToFavorites(e.target.checked)}
              className="w-4 h-4 rounded text-teal-700 focus:ring-teal-500"
            />
            <BookmarkPlus className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="text-sm font-medium text-slate-800">
              Save to My Meals for 1-tap logging
            </span>
          </label>
        )}

        {/* Actions */}
        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-sm font-semibold shadow-sm disabled:opacity-60 transition-colors"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : draft.existingId ? 'Save Changes' : 'Save Food Log'}
          </button>
        </div>
      </div>
    </form>
  );
}
