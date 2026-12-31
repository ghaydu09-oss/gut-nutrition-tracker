import { useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  KeyRound,
  Loader2,
  Settings,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  analyzeMealPhoto,
  getActiveProviderConfig,
  isAiConfigured,
} from '../services/aiVision';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { DraftFoodReview } from '../db/types';
import { getLocalDateStr, timestampForDateStr } from '../utils/dateUtils';

interface AiPhotoLoggerProps {
  selectedDateStr: string;
  onResult: (draft: DraftFoodReview) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function AiPhotoLogger({
  selectedDateStr,
  onResult,
  onOpenSettings,
  onClose,
}: AiPhotoLoggerProps) {
  const isOnline = useOnlineStatus();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { provider, settings } = getActiveProviderConfig();
  const configured = isAiConfigured();

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setError('');
    try {
      const { estimate, photoThumb } = await analyzeMealPhoto(file, note);
      const now = new Date();
      const ts =
        selectedDateStr === getLocalDateStr()
          ? Date.now()
          : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());

      onResult({
        name: estimate.mealName,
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
        baseMacros: estimate.totals,
        servings: 1,
        photoThumb,
        notes: estimate.notes,
        aiItems: estimate.items,
        aiConfidence: estimate.confidence,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not estimate nutrition from that photo.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-900">
            AI Meal Photo (Optional BYOK)
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close AI photo logger"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {!configured ? (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 space-y-3">
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div className="text-sm text-indigo-950 space-y-1">
                <p className="font-semibold">
                  No AI provider configured yet ({provider.label})
                </p>
                <p className="text-xs text-indigo-800 leading-relaxed">
                  You can keep using <strong>Barcode Scan</strong>,{' '}
                  <strong>Label OCR</strong>, and <strong>Manual Entry</strong> for
                  free, or add a free API key (OpenRouter, Groq, Gemini, or Custom)
                  in Settings to estimate plated meals from photos.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
            >
              <Settings className="w-4 h-4" />
              Open Settings to Configure AI
            </button>
          </div>
        ) : (
          <>
            {!isOnline && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
                <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  You are offline. AI Photo estimation requires internet. Use Label
                  OCR, My Meals, or Manual Entry offline.
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Optional Meal Note (improves accuracy)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder='e.g., "keto tortilla, sugar-free dressing"'
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {loading ? (
              <div className="p-5 rounded-xl bg-indigo-50 border border-indigo-100 flex flex-col items-center gap-2 text-center">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                <p className="text-sm font-semibold text-indigo-900">
                  Analyzing with {provider.label}...
                </p>
                <p className="text-xs text-indigo-700">
                  Model: <code>{settings.model}</code> · resized to max 1024px locally.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  <Camera className="w-6 h-6" />
                  Snap Meal Photo
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => uploadInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-sm font-semibold disabled:opacity-50"
                >
                  <ImagePlus className="w-6 h-6 text-indigo-600" />
                  Choose Photo
                </button>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-500 gap-2">
              <span className="truncate">
                Provider: <strong>{provider.label}</strong> · <code>{settings.model}</code>
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-indigo-600 font-semibold shrink-0 hover:underline"
              >
                Switch
              </button>
            </div>
          </>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 space-y-2">
            <p>{error}</p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs font-semibold text-red-800 underline"
            >
              Open Settings to check key or switch provider
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
