import type { Medication, MedLog, SupplementNutrition } from '../db/types';

export const MICRONUTRIENT_PRESETS = [
  'Iron',
  'Magnesium',
  'Probiotic',
  'Vitamin D',
  'B12',
  'Calcium',
  'Electrolytes',
] as const;

export function safeNum(val: unknown): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? 0));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function hasSupplementNutrition(n?: SupplementNutrition): boolean {
  if (!n) return false;
  return (
    safeNum(n.fiber) > 0 ||
    safeNum(n.sugar) > 0 ||
    safeNum(n.carbs) > 0 ||
    safeNum(n.calories) > 0
  );
}

export function scaleSupplementNutrition(
  perDose: SupplementNutrition | undefined,
  quantity: number,
): SupplementNutrition | undefined {
  if (!hasSupplementNutrition(perDose)) return undefined;
  const qty = Math.max(0.25, safeNum(quantity) || 1);
  return {
    fiber: round1(safeNum(perDose?.fiber) * qty),
    sugar: round1(safeNum(perDose?.sugar) * qty),
    carbs: round1(safeNum(perDose?.carbs) * qty),
    calories: Math.round(safeNum(perDose?.calories) * qty),
  };
}

export function buildMedLogEntry(
  med: Medication & { id: number },
  params: { timestamp: number; dateStr: string; quantity?: number },
): Omit<MedLog, 'id'> {
  const quantity = Math.max(0.25, safeNum(params.quantity) || 1);
  const nutritionSnapshot = scaleSupplementNutrition(med.nutritionPerDose, quantity);
  const micronutrientsSnapshot =
    Array.isArray(med.micronutrients) && med.micronutrients.length > 0
      ? [...med.micronutrients]
      : undefined;

  return {
    medId: med.id,
    medName: med.name,
    dosage: med.dosage,
    timestamp: params.timestamp,
    dateStr: params.dateStr,
    quantity,
    ...(nutritionSnapshot ? { nutritionSnapshot } : {}),
    ...(med.isMultivitamin ? { isMultivitamin: true } : {}),
    ...(micronutrientsSnapshot ? { micronutrientsSnapshot } : {}),
  };
}

export function sumMedLogNutrition(medLogs: MedLog[]): SupplementNutrition {
  return medLogs.reduce<SupplementNutrition>(
    (acc, log) => {
      const snap = log.nutritionSnapshot;
      if (!snap) return acc;
      return {
        fiber: round1(acc.fiber + safeNum(snap.fiber)),
        sugar: round1(acc.sugar + safeNum(snap.sugar)),
        carbs: round1(acc.carbs + safeNum(snap.carbs)),
        calories: Math.round(acc.calories + safeNum(snap.calories)),
      };
    },
    { fiber: 0, sugar: 0, carbs: 0, calories: 0 },
  );
}

export function extractLoggedMicronutrients(medLogs: MedLog[]): {
  hasMultivitamin: boolean;
  tags: string[];
} {
  let hasMultivitamin = false;
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const log of medLogs) {
    if (log.isMultivitamin) hasMultivitamin = true;
    if (Array.isArray(log.micronutrientsSnapshot)) {
      for (const raw of log.micronutrientsSnapshot) {
        const clean = raw.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          tags.push(clean);
        }
      }
    }
  }

  return { hasMultivitamin, tags };
}

export function formatNutritionBadge(n?: SupplementNutrition): string {
  if (!hasSupplementNutrition(n)) return '';
  const parts: string[] = [];
  if (safeNum(n?.fiber) > 0) parts.push(`${round1(safeNum(n?.fiber))}g fiber`);
  if (safeNum(n?.sugar) > 0) parts.push(`${round1(safeNum(n?.sugar))}g sugar`);
  if (safeNum(n?.carbs) > 0 && parts.length < 2)
    parts.push(`${round1(safeNum(n?.carbs))}g carbs`);
  if (safeNum(n?.calories) > 0 && parts.length < 2)
    parts.push(`${Math.round(safeNum(n?.calories))} cal`);
  return parts.join(' · ');
}
