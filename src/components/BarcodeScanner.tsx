import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, ImagePlus, Loader2, Search, WifiOff, X } from 'lucide-react';
import { lookupBarcode } from '../services/openFoodFacts';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { DraftFoodReview } from '../db/types';
import { timestampForDateStr, getLocalDateStr } from '../utils/dateUtils';

interface BarcodeScannerProps {
  selectedDateStr: string;
  onResult: (draft: DraftFoodReview) => void;
  onClose: () => void;
}

export function BarcodeScanner({
  selectedDateStr,
  onResult,
  onClose,
}: BarcodeScannerProps) {
  const isOnline = useOnlineStatus();
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const handlingScanRef = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [error, setError] = useState('');

  const stopCamera = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
      } catch {
        // ignore stop errors
      }
      try {
        inst.clear();
      } catch {
        // ignore clear errors
      }
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleBarcodeLookup = async (code: string) => {
    setLoading(true);
    setError('');
    try {
      const product = await lookupBarcode(code);
      const now = new Date();
      const ts =
        selectedDateStr === getLocalDateStr()
          ? Date.now()
          : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
      onResult({
        name: product.name,
        mealType: 'Snack',
        source: 'barcode',
        timestamp: ts,
        baseMacros: product.macros,
        servings: 1,
        servingLabel: product.servingLabel,
        notes: product.basisNote,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode lookup failed.');
      handlingScanRef.current = false;
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    if (!isOnline) {
      setError('You are offline. Barcode lookup requires an internet connection.');
      return;
    }
    setError('');
    handlingScanRef.current = false;
    try {
      await stopCamera();
      const scanner = new Html5Qrcode('barcode-reader');
      scannerRef.current = scanner;
      setScanning(true);
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        async (decodedText) => {
          if (handlingScanRef.current) return;
          handlingScanRef.current = true;
          await stopCamera();
          await handleBarcodeLookup(decodedText);
        },
        () => {
          // ignore frame read misses
        },
      );
    } catch (err) {
      setScanning(false);
      setError(
        err instanceof Error
          ? `Camera error: ${err.message}. You can upload a barcode photo or type the barcode below instead.`
          : 'Could not open rear camera. You can upload a barcode photo or type the barcode below instead.',
      );
    }
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!isOnline) {
      setError('You are offline. Barcode lookup requires an internet connection.');
      return;
    }
    await stopCamera();
    setLoading(true);
    setError('');

    const fileScanner = new Html5Qrcode('barcode-file-reader');
    let decoded = '';
    try {
      decoded = await fileScanner.scanFile(file, false);
    } catch {
      setLoading(false);
      setError(
        'Could not read a barcode from that photo. Try a closer, well-lit photo or type the UPC number below.',
      );
      return;
    } finally {
      try {
        fileScanner.clear();
      } catch {
        // ignore clear errors
      }
    }

    setManualCode(decoded);
    await handleBarcodeLookup(decoded);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Camera className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            Scan Barcode ($0 Open Food Facts)
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            void stopCamera();
            onClose();
          }}
          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          aria-label="Close barcode scanner"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {!isOnline && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
            <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              You are currently offline. Barcode lookup needs internet — try{' '}
              <strong>Label OCR</strong>, <strong>My Meals</strong>, or{' '}
              <strong>Manual Entry</strong> offline.
            </span>
          </div>
        )}

        <div
          id="barcode-reader"
          className={`w-full rounded-xl overflow-hidden bg-slate-900/5 ${
            scanning ? 'min-h-[220px]' : 'hidden'
          }`}
        />
        <div id="barcode-file-reader" className="hidden" />
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void handlePhotoUpload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {loading && (
          <div className="flex items-center justify-center gap-2 py-6 text-teal-700 text-sm font-semibold">
            <Loader2 className="w-5 h-5 animate-spin" />
            Looking up nutrition facts...
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          {!scanning ? (
            <button
              type="button"
              disabled={!isOnline || loading}
              onClick={startCamera}
              className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Camera className="w-4 h-4 shrink-0" />
              Live Scan
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="py-3 px-3 rounded-xl bg-slate-800 text-white text-sm font-semibold"
            >
              Stop Camera
            </button>
          )}
          <button
            type="button"
            disabled={!isOnline || loading}
            onClick={() => uploadInputRef.current?.click()}
            className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-sm font-semibold disabled:opacity-50"
          >
            <ImagePlus className="w-4 h-4 text-teal-700 shrink-0" />
            Upload Photo
          </button>
        </div>

        <div className="border-t border-slate-100 pt-3">
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
            Or type barcode manually (UPC / EAN)
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="e.g., 0041196910759"
              className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="button"
              disabled={!isOnline || loading || !manualCode.trim()}
              onClick={() => void handleBarcodeLookup(manualCode)}
              className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5"
            >
              <Search className="w-4 h-4" />
              Lookup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
