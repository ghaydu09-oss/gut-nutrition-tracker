import { createWorker } from 'tesseract.js';
import type { MacroTotals } from '../db/types';

export interface OcrScanResult {
  rawText: string;
  macros: MacroTotals;
  matchedFields: number;
}

function normalizeOcrNumber(token: string): number {
  const cleaned = token
    .replace(/[Oo]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/,/g, '.')
    .replace(/[^0-9.]/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Math.round(val * 10) / 10 : 0;
}

function extractFirstMatch(text: string, patterns: RegExp[], maxReasonable: number): number | null {
  for (const re of patterns) {
    const match = text.match(re);
    if (match && match[1]) {
      const value = normalizeOcrNumber(match[1]);
      if (value >= 0 && value <= maxReasonable) {
        return value;
      }
    }
  }
  return null;
}

export function parseNutritionFactsText(rawText: string): {
  macros: MacroTotals;
  matchedFields: number;
} {
  // Normalize common line breaks and OCR noise while keeping line structure
  const normalized = rawText
    .replace(/\r/g, '\n')
    .replace(/[^\S\n]+/g, ' ');

  const calories = extractFirstMatch(
    normalized,
    [
      /calories[\s:=-]*([0-9Oo lI|]{1,4})/i,
      /calones[\s:=-]*([0-9Oo]{1,4})/i,
      /energy[\s:=-]*([0-9Oo]{2,4})\s*k?cal/i,
    ],
    2500,
  );

  const fat = extractFirstMatch(
    normalized,
    [
      /total\s*fat[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /^\s*fat[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g\b/im,
    ],
    200,
  );

  const carbs = extractFirstMatch(
    normalized,
    [
      /total\s*carb(?:ohydrate)?s?[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /carb(?:ohydrate)?s?[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g\b/i,
    ],
    350,
  );

  const fiber = extractFirstMatch(
    normalized,
    [
      /dietary\s*fib(?:er|re)[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /total\s*fib(?:er|re)[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /\bfib(?:er|re)[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g\b/i,
    ],
    120,
  );

  const sugar = extractFirstMatch(
    normalized,
    [
      /total\s*sugars?[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /(?<!added\s)sugars?[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g\b/i,
    ],
    200,
  );

  const protein = extractFirstMatch(
    normalized,
    [
      /proteins?[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
      /proteln[\s:=-]*([0-9OoIl]+(?:[.,][0-9Oo]+)?)\s*g?\b/i,
    ],
    200,
  );

  const values = [calories, fat, carbs, fiber, sugar, protein];
  const matchedFields = values.filter((v) => v !== null).length;

  return {
    matchedFields,
    macros: {
      calories: Math.round(calories ?? 0),
      fat: fat ?? 0,
      carbs: carbs ?? 0,
      fiber: fiber ?? 0,
      sugar: sugar ?? 0,
      protein: protein ?? 0,
    },
  };
}

export async function scanNutritionLabel(
  file: File,
  onProgress: (pct: number, status: string) => void,
): Promise<OcrScanResult> {
  onProgress(5, 'Initializing offline OCR engine...');
  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      if (typeof msg.progress === 'number') {
        const pct = Math.max(5, Math.min(98, Math.round(msg.progress * 100)));
        const label =
          msg.status === 'recognizing text'
            ? 'Reading Nutrition Facts panel...'
            : msg.status === 'loading language traineddata'
              ? 'Loading English OCR model (cached offline after first use)...'
              : 'Preparing OCR scanner...';
        onProgress(pct, label);
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(file);
    onProgress(100, 'Done');
    const parsed = parseNutritionFactsText(text);
    return {
      rawText: text.trim(),
      macros: parsed.macros,
      matchedFields: parsed.matchedFields,
    };
  } finally {
    await worker.terminate();
  }
}
