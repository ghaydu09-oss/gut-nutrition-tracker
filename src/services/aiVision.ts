import type { AiMealEstimate, AiMealItem, MacroTotals } from '../db/types';
import { compressImageToDataUrl, dataUrlToBase64 } from '../utils/imageUtils';

export type AiProviderId = 'openrouter' | 'groq' | 'gemini' | 'custom';

export interface AiProviderMeta {
  id: AiProviderId;
  label: string;
  endpoint: string;
  defaultModel: string;
  requiresKey: boolean;
  hint: string;
}

export interface AiProviderSettings {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export interface AiConfig {
  activeProvider: AiProviderId;
  providers: Record<AiProviderId, AiProviderSettings>;
}

export const AI_CONFIG_STORAGE = 'gut_tracker_ai_config';
const LEGACY_GEMINI_KEY = 'gut_tracker_gemini_key';
const LEGACY_GEMINI_MODEL = 'gut_tracker_gemini_model';

export const AI_PROVIDERS: Record<AiProviderId, AiProviderMeta> = {
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (Free)',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'openrouter/free',
    requiresKey: true,
    hint: 'Free router model that automatically picks an available free model.',
  },
  groq: {
    id: 'groq',
    label: 'Groq (Free)',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'qwen/qwen3.8-27b',
    requiresKey: true,
    hint: 'Fast OpenAI-compatible inference. Verify the model supports vision.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini (Free)',
    endpoint:
      'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    defaultModel: 'gemini-2.5-flash',
    requiresKey: true,
    hint: 'Direct Gemini REST API with strict JSON schema output.',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    endpoint: '',
    defaultModel: 'llama3.2-vision',
    requiresKey: false,
    hint: 'Works with any OpenAI-compatible endpoint (e.g., Ollama, LM Studio, proxy).',
  },
};

export const AI_PROVIDER_LIST: AiProviderMeta[] = [
  AI_PROVIDERS.openrouter,
  AI_PROVIDERS.groq,
  AI_PROVIDERS.gemini,
  AI_PROVIDERS.custom,
];

function defaultConfig(): AiConfig {
  return {
    activeProvider: 'openrouter',
    providers: {
      openrouter: { apiKey: '', model: AI_PROVIDERS.openrouter.defaultModel },
      groq: { apiKey: '', model: AI_PROVIDERS.groq.defaultModel },
      gemini: { apiKey: '', model: AI_PROVIDERS.gemini.defaultModel },
      custom: {
        apiKey: '',
        model: AI_PROVIDERS.custom.defaultModel,
        baseUrl: 'http://localhost:11434/v1/chat/completions',
      },
    },
  };
}

export function getAiConfig(): AiConfig {
  const base = defaultConfig();
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AiConfig>;
      const active: AiProviderId =
        parsed.activeProvider && parsed.activeProvider in AI_PROVIDERS
          ? parsed.activeProvider
          : base.activeProvider;

      for (const id of Object.keys(AI_PROVIDERS) as AiProviderId[]) {
        const stored = parsed.providers?.[id];
        if (stored) {
          base.providers[id] = {
            apiKey: typeof stored.apiKey === 'string' ? stored.apiKey : '',
            model:
              typeof stored.model === 'string' && stored.model.trim()
                ? stored.model.trim()
                : AI_PROVIDERS[id].defaultModel,
            ...(id === 'custom'
              ? {
                  baseUrl:
                    typeof stored.baseUrl === 'string'
                      ? stored.baseUrl
                      : base.providers.custom.baseUrl,
                }
              : {}),
          };
        }
      }
      base.activeProvider = active;
      return base;
    }

    // Migrate legacy single-provider Gemini keys if present
    const legacyKey = localStorage.getItem(LEGACY_GEMINI_KEY)?.trim() ?? '';
    const legacyModel = localStorage.getItem(LEGACY_GEMINI_MODEL)?.trim() ?? '';
    if (legacyKey) {
      base.activeProvider = 'gemini';
      base.providers.gemini = {
        apiKey: legacyKey,
        model: legacyModel || AI_PROVIDERS.gemini.defaultModel,
      };
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

export function saveAiConfig(config: AiConfig): void {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function getActiveProviderConfig(): {
  provider: AiProviderMeta;
  settings: AiProviderSettings;
} {
  const config = getAiConfig();
  return {
    provider: AI_PROVIDERS[config.activeProvider],
    settings: config.providers[config.activeProvider],
  };
}

export function isAiConfigured(): boolean {
  const { provider, settings } = getActiveProviderConfig();
  if (provider.id === 'custom') {
    return Boolean(settings.baseUrl?.trim() && settings.model.trim());
  }
  return Boolean(settings.apiKey.trim());
}

function round1(val: unknown): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? 0));
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 10) / 10) : 0;
}

export function sumAiItems(items: AiMealItem[]): MacroTotals {
  return items.reduce<MacroTotals>(
    (acc, item) => ({
      calories: Math.round(acc.calories + (Number(item.calories) || 0)),
      carbs: Math.round((acc.carbs + (Number(item.carbs) || 0)) * 10) / 10,
      fiber: Math.round((acc.fiber + (Number(item.fiber) || 0)) * 10) / 10,
      sugar: Math.round((acc.sugar + (Number(item.sugar) || 0)) * 10) / 10,
      protein: Math.round((acc.protein + (Number(item.protein) || 0)) * 10) / 10,
      fat: Math.round((acc.fat + (Number(item.fat) || 0)) * 10) / 10,
    }),
    { calories: 0, carbs: 0, fiber: 0, sugar: 0, protein: 0, fat: 0 },
  );
}

/**
 * Strips markdown fences and extracts the first balanced JSON object.
 */
export function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenceStripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(fenceStripped);
  } catch {
    // Fallback: locate the first balanced { ... } respecting string escapes
  }

  let startIdx = -1;
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = 0; i < fenceStripped.length; i++) {
    const ch = fenceStripped[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && startIdx !== -1) {
        const candidate = fenceStripped.slice(startIdx, i + 1);
        return JSON.parse(candidate);
      }
    }
  }

  throw new Error(
    'The AI model did not return valid JSON. Try again or switch models in Settings.',
  );
}

export function formatProviderError(
  status: number | null,
  providerLabel: string,
  detail?: string,
): string {
  if (status === 401 || status === 403) {
    return `Invalid API key for ${providerLabel}. Double-check your key in Settings.`;
  }
  if (status === 429) {
    return `Free-tier rate or daily limit reached on ${providerLabel}. Switch providers in Settings or use Barcode / Label OCR.`;
  }
  if (status === null) {
    return `Network or CORS error contacting ${providerLabel}. Check your connection, Base URL, or browser CORS access.`;
  }
  return `${providerLabel} returned HTTP ${status}${detail ? `: ${detail}` : ''}.`;
}

function buildMealPrompt(userNote: string): string {
  const noteClause = userNote.trim()
    ? `User note about ingredients/swaps: "${userNote.trim()}". Prioritize this note in your estimate.`
    : 'No additional user note provided.';

  return `You are a careful nutrition estimator. Analyze this meal photo and estimate realistic nutrition facts, paying close attention to dietary fiber, total sugars, and total carbohydrates. ${noteClause}

Return ONLY a single valid JSON object (no markdown fences, no extra commentary) with this exact structure:
{
  "mealName": "string",
  "items": [
    {
      "name": "string",
      "portion": "string",
      "calories": 0,
      "carbs": 0,
      "fiber": 0,
      "sugar": 0,
      "protein": 0,
      "fat": 0
    }
  ],
  "totals": {
    "calories": 0,
    "carbs": 0,
    "fiber": 0,
    "sugar": 0,
    "protein": 0,
    "fat": 0
  },
  "confidence": "Low | Medium | High",
  "notes": "Brief assumptions (e.g., hidden oils, dressing, tortilla size)"
}
Round calories to whole numbers and grams to 1 decimal place.`;
}

function normalizeEndpoint(providerId: AiProviderId, baseUrl?: string): string {
  if (providerId === 'custom') {
    const clean = (baseUrl ?? '').trim();
    if (!clean) {
      throw new Error('Enter a Base URL for your Custom OpenAI-Compatible provider.');
    }
    return clean;
  }
  return AI_PROVIDERS[providerId].endpoint;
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

export async function testAiConnection(
  providerId: AiProviderId,
  apiKey: string,
  model: string,
  baseUrl?: string,
): Promise<string> {
  const provider = AI_PROVIDERS[providerId];
  const cleanKey = apiKey.trim();
  const cleanModel = model.trim() || provider.defaultModel;

  if (provider.requiresKey && !cleanKey) {
    throw new Error(`Enter an API key for ${provider.label} first.`);
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Connect to the internet to test this provider.');
  }

  try {
    if (providerId === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with exactly: OK' }] }],
          generationConfig: { maxOutputTokens: 10 },
        }),
      });
      if (!res.ok) {
        const detail = await parseErrorDetail(res);
        throw new Error(formatProviderError(res.status, provider.label, detail));
      }
      return `Connected to ${provider.label} (${cleanModel})`;
    }

    const endpoint = normalizeEndpoint(providerId, baseUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cleanKey) {
      headers.Authorization = `Bearer ${cleanKey}`;
    }
    if (providerId === 'openrouter') {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'Gut & Nutrition Tracker';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cleanModel,
        messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
        max_tokens: 10,
      }),
    });
    if (!res.ok) {
      const detail = await parseErrorDetail(res);
      throw new Error(formatProviderError(res.status, provider.label, detail));
    }
    return `Connected to ${provider.label} (${cleanModel})`;
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(formatProviderError(null, provider.label));
    }
    throw err;
  }
}

function normalizeEstimate(parsed: Partial<AiMealEstimate>): AiMealEstimate {
  const items: AiMealItem[] = Array.isArray(parsed.items)
    ? parsed.items.map((item) => ({
        name: String(item.name || 'Food item'),
        portion: String(item.portion || '1 serving'),
        calories: Math.round(round1(item.calories)),
        carbs: round1(item.carbs),
        fiber: round1(item.fiber),
        sugar: round1(item.sugar),
        protein: round1(item.protein),
        fat: round1(item.fat),
      }))
    : [];

  const totals =
    items.length > 0
      ? sumAiItems(items)
      : {
          calories: Math.round(round1(parsed.totals?.calories)),
          carbs: round1(parsed.totals?.carbs),
          fiber: round1(parsed.totals?.fiber),
          sugar: round1(parsed.totals?.sugar),
          protein: round1(parsed.totals?.protein),
          fat: round1(parsed.totals?.fat),
        };

  return {
    mealName: String(parsed.mealName || 'Estimated Meal'),
    items,
    totals,
    confidence: String(parsed.confidence || 'Medium'),
    notes: String(parsed.notes || ''),
  };
}

export async function analyzeMealPhoto(
  file: File,
  userNote: string,
): Promise<{ estimate: AiMealEstimate; photoThumb: string }> {
  const { provider, settings } = getActiveProviderConfig();
  const cleanKey = settings.apiKey.trim();
  const cleanModel = settings.model.trim() || provider.defaultModel;

  if (provider.requiresKey && !cleanKey) {
    throw new Error(
      `No API key configured for ${provider.label}. Add one in Settings to use AI Photo Estimation.`,
    );
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. AI Photo Estimation requires an internet connection.');
  }

  // Compress locally: max 1024px JPEG 0.8 for API, 300px JPEG 0.7 for IndexedDB
  const [aiDataUrl, photoThumb] = await Promise.all([
    compressImageToDataUrl(file, 1024, 0.8),
    compressImageToDataUrl(file, 300, 0.7),
  ]);

  const prompt = buildMealPrompt(userNote);

  try {
    if (provider.id === 'gemini') {
      const base64Image = dataUrlToBase64(aiDataUrl);
      const nutritionSchema = {
        type: 'OBJECT',
        properties: {
          calories: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          fiber: { type: 'NUMBER' },
          sugar: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
        },
        required: ['calories', 'carbs', 'fiber', 'sugar', 'protein', 'fat'],
      };
      const responseSchema = {
        type: 'OBJECT',
        properties: {
          mealName: { type: 'STRING' },
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                portion: { type: 'STRING' },
                calories: { type: 'NUMBER' },
                carbs: { type: 'NUMBER' },
                fiber: { type: 'NUMBER' },
                sugar: { type: 'NUMBER' },
                protein: { type: 'NUMBER' },
                fat: { type: 'NUMBER' },
              },
              required: [
                'name',
                'portion',
                'calories',
                'carbs',
                'fiber',
                'sugar',
                'protein',
                'fat',
              ],
            },
          },
          totals: nutritionSchema,
          confidence: { type: 'STRING' },
          notes: { type: 'STRING' },
        },
        required: ['mealName', 'items', 'totals', 'confidence', 'notes'],
      };

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64Image,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema,
            temperature: 0.2,
          },
        }),
      });
      if (!res.ok) {
        const detail = await parseErrorDetail(res);
        throw new Error(formatProviderError(res.status, provider.label, detail));
      }
      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText || typeof rawText !== 'string') {
        throw new Error('Gemini returned an empty response. Try a clearer photo.');
      }
      const parsed = extractJsonObject(rawText) as Partial<AiMealEstimate>;
      return { photoThumb, estimate: normalizeEstimate(parsed) };
    }

    // OpenAI-compatible adapter (OpenRouter, Groq, Custom)
    const endpoint = normalizeEndpoint(provider.id, settings.baseUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (cleanKey) {
      headers.Authorization = `Bearer ${cleanKey}`;
    }
    if (provider.id === 'openrouter') {
      headers['HTTP-Referer'] = window.location.origin;
      headers['X-Title'] = 'Gut & Nutrition Tracker';
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cleanModel,
        temperature: 0.2,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: {
                  url: aiDataUrl,
                },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      const detail = await parseErrorDetail(res);
      throw new Error(formatProviderError(res.status, provider.label, detail));
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    const rawText = Array.isArray(content)
      ? content
          .map((part: { text?: string }) => (typeof part?.text === 'string' ? part.text : ''))
          .join('\n')
      : typeof content === 'string'
        ? content
        : '';

    if (!rawText.trim()) {
      throw new Error(
        `${provider.label} returned an empty response. Try a clearer photo or another model.`,
      );
    }

    const parsed = extractJsonObject(rawText) as Partial<AiMealEstimate>;
    return { photoThumb, estimate: normalizeEstimate(parsed) };
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(formatProviderError(null, provider.label));
    }
    throw err;
  }
}
