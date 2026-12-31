import type { MacroTotals, UserGoals } from '../db/types';
import { compressImageToDataUrl, dataUrlToBase64 } from '../utils/imageUtils';
import {
  extractJsonObject,
  formatProviderError,
  getActiveProviderConfig,
  isAiConfigured,
} from './aiVision';

export type MenuPickTier = 'best' | 'healthify' | 'skip';

export interface MenuRecommendation {
  name: string;
  tier: MenuPickTier;
  score: number;
  why: string;
  healthifyTip?: string;
  gutNote?: string;
  macros: MacroTotals;
}

export interface MenuScanResult {
  restaurantName: string;
  summary: string;
  bestMatches: MenuRecommendation[];
  healthifyPicks: MenuRecommendation[];
  skipPicks: MenuRecommendation[];
}

export interface RemainingBudget {
  fiberRemaining: number;
  sugarRemaining: number;
  carbsRemaining: number;
}

function round1(val: unknown): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? 0));
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 10) / 10) : 0;
}

function normalizePick(raw: unknown, tier: MenuPickTier): MenuRecommendation {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const m = (obj.macros && typeof obj.macros === 'object'
    ? obj.macros
    : obj) as Record<string, unknown>;
  const rawScore = Number(obj.score);
  const score = Number.isFinite(rawScore)
    ? Math.max(1, Math.min(100, Math.round(rawScore)))
    : tier === 'best'
      ? 90
      : tier === 'healthify'
        ? 72
        : 30;

  return {
    name: String(obj.name || 'Menu item'),
    tier,
    score,
    why: String(obj.why || ''),
    healthifyTip:
      typeof obj.healthifyTip === 'string' && obj.healthifyTip.trim()
        ? obj.healthifyTip.trim()
        : undefined,
    gutNote:
      typeof obj.gutNote === 'string' && obj.gutNote.trim()
        ? obj.gutNote.trim()
        : undefined,
    macros: {
      calories: Math.round(round1(m.calories)),
      carbs: round1(m.carbs),
      fiber: round1(m.fiber),
      sugar: round1(m.sugar),
      protein: round1(m.protein),
      fat: round1(m.fat),
    },
  };
}

function buildMenuPrompt(params: {
  restaurantQuery?: string;
  preferencesNote?: string;
  hasImage: boolean;
  remaining: RemainingBudget;
  goals: UserGoals;
}): string {
  const { restaurantQuery, preferencesNote, hasImage, remaining, goals } = params;
  const sourceClause = hasImage
    ? `Analyze this photo of a restaurant menu${restaurantQuery?.trim() ? ` (restaurant: "${restaurantQuery.trim()}")` : ''}.`
    : `Based on the typical menu for "${restaurantQuery?.trim() || 'a casual restaurant'}", give realistic menu picks and estimated nutrition facts.`;

  const prefClause = preferencesNote?.trim()
    ? `User dietary/gut preferences: "${preferencesNote.trim()}".`
    : 'No extra dietary restrictions noted.';

  return `You are a gut-health-aware restaurant menu advisor (similar to MenuFit). ${sourceClause}
${prefClause}

User's remaining daily nutrition budget:
- Fiber still needed today: ${Math.max(0, round1(remaining.fiberRemaining))}g (daily goal ${goals.fiberGoal}g)
- Sugar budget left today: ${Math.max(0, round1(remaining.sugarRemaining))}g (daily limit ${goals.sugarLimit}g)
- Carbs remaining today: ${Math.max(0, round1(remaining.carbsRemaining))}g (daily goal ${goals.carbsGoal}g)

Score dishes based on fiber, low added sugar, gut friendliness, protein, and fitting the remaining budget.
Return ONLY a single valid JSON object (no markdown fences, no commentary) with this exact structure:
{
  "restaurantName": "string",
  "summary": "1 concise sentence summarizing the best ordering strategy for today's remaining budget",
  "bestMatches": [
    {
      "name": "string",
      "score": 92,
      "why": "Short reason why this fits her fiber/sugar/macro budget",
      "gutNote": "Brief gut-friendliness note (e.g., soluble fiber, gentle, watch garlic)",
      "macros": { "calories": 0, "carbs": 0, "fiber": 0, "sugar": 0, "protein": 0, "fat": 0 }
    }
  ],
  "healthifyPicks": [
    {
      "name": "string",
      "score": 76,
      "why": "Why it's decent after tweaking",
      "healthifyTip": "Exact swap to ask the server for (e.g., dressing on side, swap fries for side salad, half rice/extra beans)",
      "gutNote": "Brief gut note",
      "macros": { "calories": 0, "carbs": 0, "fiber": 0, "sugar": 0, "protein": 0, "fat": 0 }
    }
  ],
  "skipPicks": [
    {
      "name": "string",
      "score": 28,
      "why": "Why to skip (e.g., hidden sugars, low fiber, heavy grease/bloat risk)",
      "gutNote": "Brief gut trigger note",
      "macros": { "calories": 0, "carbs": 0, "fiber": 0, "sugar": 0, "protein": 0, "fat": 0 }
    }
  ]
}
Include 3–4 items in bestMatches, 2–3 in healthifyPicks, and 2–3 in skipPicks. Round calories to whole numbers and grams to 1 decimal place.`;
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const json = await res.json();
    return (
      json?.error?.message ||
      json?.message ||
      (typeof json?.error === 'string' ? json.error : '')
    );
  } catch {
    return '';
  }
}

export async function analyzeRestaurantMenu(params: {
  file?: File;
  restaurantQuery?: string;
  preferencesNote?: string;
  remaining: RemainingBudget;
  goals: UserGoals;
}): Promise<MenuScanResult> {
  const { file, restaurantQuery, preferencesNote, remaining, goals } = params;
  if (!file && !restaurantQuery?.trim()) {
    throw new Error('Snap a menu photo or enter a restaurant name first.');
  }
  if (!isAiConfigured()) {
    throw new Error('Configure an AI provider in Settings to scan restaurant menus.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Restaurant menu scanning requires internet.');
  }

  const { provider, settings } = getActiveProviderConfig();
  const cleanKey = settings.apiKey.trim();
  const cleanModel = settings.model.trim() || provider.defaultModel;

  // Higher resolution (1280px) so small menu print stays crisp
  const menuDataUrl = file ? await compressImageToDataUrl(file, 1280, 0.82) : null;
  const prompt = buildMenuPrompt({
    restaurantQuery,
    preferencesNote,
    hasImage: Boolean(menuDataUrl),
    remaining,
    goals,
  });

  try {
    let rawText = '';

    if (provider.id === 'gemini') {
      const parts: Array<Record<string, unknown>> = [{ text: prompt }];
      if (menuDataUrl) {
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: dataUrlToBase64(menuDataUrl),
          },
        });
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.25,
          },
        }),
      });
      if (!res.ok) {
        const detail = await parseErrorDetail(res);
        throw new Error(formatProviderError(res.status, provider.label, detail));
      }
      const data = await res.json();
      rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } else {
      const endpoint =
        provider.id === 'custom' ? (settings.baseUrl ?? '').trim() : provider.endpoint;
      if (!endpoint) {
        throw new Error('Enter a Base URL for your Custom OpenAI-Compatible provider.');
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (cleanKey) headers.Authorization = `Bearer ${cleanKey}`;
      if (provider.id === 'openrouter') {
        headers['HTTP-Referer'] = window.location.origin;
        headers['X-Title'] = 'Gut & Nutrition Tracker';
      }

      const content: unknown = menuDataUrl
        ? [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: menuDataUrl } },
          ]
        : prompt;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cleanModel,
          temperature: 0.25,
          messages: [{ role: 'user', content }],
        }),
      });
      if (!res.ok) {
        const detail = await parseErrorDetail(res);
        throw new Error(formatProviderError(res.status, provider.label, detail));
      }
      const data = await res.json();
      const msgContent = data?.choices?.[0]?.message?.content;
      rawText = Array.isArray(msgContent)
        ? msgContent
            .map((p: { text?: string }) => (typeof p?.text === 'string' ? p.text : ''))
            .join('\n')
        : typeof msgContent === 'string'
          ? msgContent
          : '';
    }

    if (!rawText.trim()) {
      throw new Error(`${provider.label} returned an empty response. Try again.`);
    }

    const parsed = extractJsonObject(rawText) as Record<string, unknown>;
    const bestMatches = Array.isArray(parsed.bestMatches)
      ? parsed.bestMatches.map((item) => normalizePick(item, 'best'))
      : [];
    const healthifyPicks = Array.isArray(parsed.healthifyPicks)
      ? parsed.healthifyPicks.map((item) => normalizePick(item, 'healthify'))
      : [];
    const skipPicks = Array.isArray(parsed.skipPicks)
      ? parsed.skipPicks.map((item) => normalizePick(item, 'skip'))
      : [];

    if (!bestMatches.length && !healthifyPicks.length && !skipPicks.length) {
      throw new Error('Could not find menu recommendations in the AI response. Try again.');
    }

    return {
      restaurantName: String(
        parsed.restaurantName || restaurantQuery?.trim() || 'Restaurant Menu',
      ),
      summary: String(parsed.summary || ''),
      bestMatches,
      healthifyPicks,
      skipPicks,
    };
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(formatProviderError(null, provider.label));
    }
    throw err;
  }
}
