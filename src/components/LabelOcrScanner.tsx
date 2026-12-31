import { useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, ScanText, X } from 'lucide-react';
import { scanNutritionLabel } from '../services/nutritionOcr';
import { compressImageToDataUrl } from '../utils/imageUtils';
import type { DraftFoodReview } from '../db/types';
import { getLocalDateStr, timestampForDateStr } from '../utils/dateUtils';

interface LabelOcrScannerProps {
  selectedDateStr: string;
  onResult: (draft: DraftFoodReview) => void;
  onClose: () => void;
}

export function LabelOcrScanner({
  selectedDateStr,
  onResult,
  onClose,
}: LabelOcrScannerProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setProcessing(true);
    setProgress(5);
    setStatusText('Starting offline OCR...');
    setError('');
    try {
      const [ocrResult, photoThumb] = await Promise.all([
        scanNutritionLabel(file, (pct, status) => {
          setProgress(pct);
          setStatusText(status);
        }),
        compressImageToDataUrl(file, 300, 0.7),
      ]);

      const now = new Date();
      const ts =
        selectedDateStr === getLocalDateStr()
          ? Date.now()
          : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());

      onResult({
        name: 'Scanned Label Food',
        mealType: 'Snack',
        source: 'ocr',
        timestamp: ts,
        baseMacros: ocrResult.macros,
        servings: 1,
        photoThumb,
        ocrRawText: ocrResult.rawText,
        notes:
          ocrResult.matchedFields > 0
            ? `Extracted ${ocrResult.matchedFields}/6 nutrition fields offline. Please verify values against the label.`
            : 'Could not auto-detect values cleanly. Expand raw OCR text below or enter values manually.',
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to scan nutrition label. Try a brighter, closer photo.',
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <ScanText className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Scan Nutrition Label ($0 Offline OCR)
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close OCR scanner"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        <p className="text-xs text-slate-600 leading-relaxed">
          Runs <strong>100% on-device</strong> using Tesseract.js. Take a crisp,
          straight-on photo of the Nutrition Facts panel in good lighting.
        </p>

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

        {processing ? (
          <div className="p-4 rounded-xl bg-teal-50 border border-teal-100 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-teal-900">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{statusText}</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-teal-200/70 overflow-hidden">
              <div
                className="h-full bg-teal-700 rounded-full transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-teal-700 text-right font-medium">{progress}%</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold"
            >
              <Camera className="w-6 h-6" />
              Take Label Photo
            </button>
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-2 py-5 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-sm font-semibold"
            >
              <ImagePlus className="w-6 h-6 text-teal-700" />
              Choose Image
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
