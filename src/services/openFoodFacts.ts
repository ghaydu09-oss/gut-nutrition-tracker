import type { MacroTotals } from '../db/types';

export interface BarcodeProductResult {
  barcode: string;
  name: string;
  brand?: string;
  servingLabel: string;
  basisNote: string;
  macros: MacroTotals;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export async function lookupBarcode(barcode: string): Promise<BarcodeProductResult> {
  const cleanCode = barcode.trim();
  if (!cleanCode) {
    throw new Error('Please enter or scan a valid barcode.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Barcode lookup requires an internet connection.');
  }

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Open Food Facts returned status ${response.status}.`);
  }

  const json = await response.json();
  if (!json || json.status !== 1 || !json.product) {
    throw new Error(`No product found for barcode ${cleanCode}. Try Label OCR or Manual entry.`);
  }

  const product = json.product;
  const nutriments = (product.nutriments ?? {}) as Record<string, unknown>;

  const hasServing =
    num(nutriments['energy-kcal_serving']) !== null ||
    num(nutriments['carbohydrates_serving']) !== null ||
    num(nutriments['fat_serving']) !== null ||
    num(nutriments['proteins_serving']) !== null;

  const pick = (baseKey: string): number => {
    const servingVal = num(nutriments[`${baseKey}_serving`]);
    const per100Val = num(nutriments[`${baseKey}_100g`]);
    if (hasServing && servingVal !== null) return round1(Math.max(0, servingVal));
    if (per100Val !== null) return round1(Math.max(0, per100Val));
    return 0;
  };

  let calories = pick('energy-kcal');
  if (calories === 0) {
    const kj = hasServing
      ? num(nutriments['energy_serving']) ?? num(nutriments['energy_100g'])
      : num(nutriments['energy_100g']);
    if (kj !== null && kj > 0) {
      calories = Math.round(kj / 4.184);
    }
  } else {
    calories = Math.round(calories);
  }

  const brand = typeof product.brands === 'string' ? product.brands.split(',')[0].trim() : '';
  const rawName =
    typeof product.product_name === 'string' && product.product_name.trim()
      ? product.product_name.trim()
      : `Product ${cleanCode}`;
  const name = brand && !rawName.toLowerCase().includes(brand.toLowerCase())
    ? `${brand} ${rawName}`
    : rawName;

  const servingLabel = hasServing
    ? typeof product.serving_size === 'string' && product.serving_size.trim()
      ? product.serving_size.trim()
      : '1 serving'
    : '100g (adjust servings as needed)';

  const basisNote = hasServing
    ? `Scanned barcode ${cleanCode} (per serving: ${servingLabel}).`
    : `Scanned barcode ${cleanCode} (per 100g fallback — serving data unavailable).`;

  return {
    barcode: cleanCode,
    name,
    brand,
    servingLabel,
    basisNote,
    macros: {
      calories,
      carbs: pick('carbohydrates'),
      fiber: pick('fiber'),
      sugar: pick('sugars'),
      protein: pick('proteins'),
      fat: pick('fat'),
    },
  };
}
