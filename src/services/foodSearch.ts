import type { MacroTotals } from '../db/types';

export interface FoodSearchItem {
  code: string;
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

export async function searchFoods(
  query: string,
  signal?: AbortSignal,
): Promise<FoodSearchItem[]> {
  const clean = query.trim();
  if (!clean) {
    throw new Error('Type a food or brand name to search.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Food search requires an internet connection.');
  }

  const params = new URLSearchParams({
    search_terms: clean,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: '15',
    fields: 'code,product_name,brands,serving_size,nutriments',
  });

  const url = `https://world.openfoodfacts.org/cgi/search.pl?${params.toString()}`;
  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    throw new Error(`Open Food Facts search returned HTTP ${res.status}.`);
  }

  const data = (await res.json()) as {
    products?: Array<Record<string, unknown>>;
  };
  const products = Array.isArray(data.products) ? data.products : [];

  const results: FoodSearchItem[] = [];
  for (const product of products) {
    const rawName =
      typeof product.product_name === 'string' ? product.product_name.trim() : '';
    if (!rawName) continue;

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
      if (kj !== null && kj > 0) calories = Math.round(kj / 4.184);
    } else {
      calories = Math.round(calories);
    }

    const carbs = pick('carbohydrates');
    const fiber = pick('fiber');
    const sugar = pick('sugars');
    const protein = pick('proteins');
    const fat = pick('fat');

    if (calories === 0 && carbs === 0 && protein === 0 && fat === 0) continue;

    const brand =
      typeof product.brands === 'string' ? product.brands.split(',')[0].trim() : '';
    const name =
      brand && !rawName.toLowerCase().includes(brand.toLowerCase())
        ? `${brand} ${rawName}`
        : rawName;

    const servingLabel = hasServing
      ? typeof product.serving_size === 'string' && product.serving_size.trim()
        ? product.serving_size.trim()
        : '1 serving'
      : '100g (adjust servings)';

    const code = typeof product.code === 'string' ? product.code : rawName;
    const basisNote = hasServing
      ? `Found via Open Food Facts search (per serving: ${servingLabel}).`
      : `Found via Open Food Facts search (per 100g fallback — adjust servings as needed).`;

    results.push({
      code,
      name,
      brand: brand || undefined,
      servingLabel,
      basisNote,
      macros: { calories, carbs, fiber, sugar, protein, fat },
    });
  }

  return results;
}
