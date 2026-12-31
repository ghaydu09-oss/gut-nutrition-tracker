import { db } from '../db/database';
import type { HealthMetric, HealthMetricSource } from '../db/types';
import {
  formatShortDate,
  getLocalDateStr,
  shiftDateStr,
  timestampForDateStr,
} from '../utils/dateUtils';
import { KG_TO_LB } from './weightImport';

export const SYNC_APPLE_HEALTH_WATER_KEY = 'gut_tracker_apple_health_sync_water';
export const APPLE_HEALTH_LAST_SYNC_KEY = 'gut_tracker_apple_health_last_sync';
export const APPLE_HEALTH_SYNC_EVENT = 'gut-apple-health-sync-updated';

const CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB slices for mobile Safari safety
const ML_TO_OZ = 0.0338140227;
const L_TO_OZ = 33.8140227;
const CUP_TO_OZ = 8;
const KJ_TO_KCAL = 0.239005736;

const ASLEEP_VALUES = new Set([
  'HKCategoryValueSleepAnalysisAsleep',
  'HKCategoryValueSleepAnalysisAsleepCore',
  'HKCategoryValueSleepAnalysisAsleepDeep',
  'HKCategoryValueSleepAnalysisAsleepREM',
  'HKCategoryValueSleepAnalysisAsleepUnspecified',
]);

const WORKOUT_TYPE_MAP: Record<string, string> = {
  HKWorkoutActivityTypeHighIntensityIntervalTraining: 'HIIT',
  HKWorkoutActivityTypeCrossTraining: 'Cross Training',
  HKWorkoutActivityTypeFunctionalStrengthTraining: 'Functional Strength Training',
  HKWorkoutActivityTypeTraditionalStrengthTraining: 'Traditional Strength Training',
  HKWorkoutActivityTypeRunning: 'Running',
  HKWorkoutActivityTypeWalking: 'Walking',
  HKWorkoutActivityTypeCycling: 'Cycling',
  HKWorkoutActivityTypeSwimming: 'Swimming',
  HKWorkoutActivityTypeYoga: 'Yoga',
  HKWorkoutActivityTypePilates: 'Pilates',
  HKWorkoutActivityTypeRowing: 'Rowing',
  HKWorkoutActivityTypeElliptical: 'Elliptical',
  HKWorkoutActivityTypeStairClimbing: 'Stair Climbing',
  HKWorkoutActivityTypeCoreTraining: 'Core Training',
  HKWorkoutActivityTypeHiking: 'Hiking',
  HKWorkoutActivityTypeMixedCardio: 'Mixed Cardio',
};

export type AppleHealthSyncChannel =
  | 'Clipboard'
  | 'URL Hash'
  | 'XML'
  | 'JSON File'
  | 'Test Sync';

export interface AppleHealthDayInput {
  dateStr: string;
  waterOz?: number;
  steps?: number;
  sleepHours?: number;
  weightLbs?: number;
  workoutMinutes?: number;
  workoutCalories?: number;
  workoutType?: string;
}

export interface AppleHealthSyncLog {
  timestamp: number;
  channel: AppleHealthSyncChannel;
  ok: boolean;
  parsedSummary?: string;
  parsedDay?: AppleHealthDayInput;
  error?: string;
}

export interface AppleHealthImportResult {
  daysImported: number;
  latestDay: AppleHealthDayInput | null;
  summaryText: string;
}

export interface XmlParseProgress {
  percent: number;
  matchedRecords: number;
  bytesRead: number;
  totalBytes: number;
}

export interface XmlParseResult {
  days: AppleHealthDayInput[];
  matchedRecords: number;
  daysFound: number;
  avgSteps: number | null;
  avgSleepHours: number | null;
  waterDays: number;
  weightDays: number;
  workoutDays: number;
  rangeDays: number;
}

export function getSyncAppleHealthWater(): boolean {
  try {
    const raw = localStorage.getItem(SYNC_APPLE_HEALTH_WATER_KEY);
    if (raw === null) return true; // default ON
    return raw === '1' || raw === 'true';
  } catch {
    return true;
  }
}

export function setSyncAppleHealthWater(enabled: boolean): void {
  try {
    localStorage.setItem(SYNC_APPLE_HEALTH_WATER_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function getLastAppleHealthSyncLog(): AppleHealthSyncLog | null {
  try {
    const raw = localStorage.getItem(APPLE_HEALTH_LAST_SYNC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppleHealthSyncLog>;
    if (typeof parsed.timestamp !== 'number' || !parsed.channel) return null;
    return {
      timestamp: parsed.timestamp,
      channel: parsed.channel,
      ok: Boolean(parsed.ok),
      parsedSummary: parsed.parsedSummary,
      parsedDay: parsed.parsedDay,
      error: parsed.error,
    };
  } catch {
    return null;
  }
}

export function recordAppleHealthSyncLog(entry: AppleHealthSyncLog): void {
  try {
    localStorage.setItem(APPLE_HEALTH_LAST_SYNC_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(APPLE_HEALTH_SYNC_EVENT, { detail: entry }));
  }
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function toPositiveNumber(val: unknown): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    const cleaned = trimmed.replace(/,/g, '');
    const match = cleaned.match(/-?\d+(?:\.\d+)?/);
    if (!match) return undefined;
    const parsed = Number(match[0]);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return parsed;
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return undefined;
    return val;
  }
  return undefined;
}

function normalizeDateStr(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const ymd = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return getLocalDateStr(parsed);
}

function decodeBase64Utf8(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function normalizeWorkoutTypeLabel(raw: string): string {
  const clean = raw.trim();
  if (!clean) return 'Workout';
  if (WORKOUT_TYPE_MAP[clean]) return WORKOUT_TYPE_MAP[clean];
  if (clean.startsWith('HKWorkoutActivityType')) {
    return clean
      .slice('HKWorkoutActivityType'.length)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim();
  }
  return clean;
}

function normalizeDayObject(obj: unknown): AppleHealthDayInput | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  const dateStr = normalizeDateStr(rec.date ?? rec.dateStr ?? rec.day) ?? getLocalDateStr();

  const rawWaterStr = typeof rec.waterOz === 'string' ? rec.waterOz : typeof rec.water === 'string' ? rec.water : '';
  const rawWeightStr = typeof rec.weightLbs === 'string' ? rec.weightLbs : typeof rec.weight === 'string' ? rec.weight : '';

  let rawWater = toPositiveNumber(rec.waterOz ?? rec.water);
  if (rawWater !== undefined && /\bml\b/i.test(rawWaterStr)) {
    rawWater = rawWater * ML_TO_OZ;
  } else if (rawWater !== undefined && /\bl(?:iters?|itres?)?\b/i.test(rawWaterStr) && !/\bfl\b/i.test(rawWaterStr)) {
    rawWater = rawWater * L_TO_OZ;
  }

  const rawSteps = toPositiveNumber(rec.steps);
  const rawSleep = toPositiveNumber(rec.sleepHours ?? rec.sleep);

  let rawWeight = toPositiveNumber(rec.weightLbs ?? rec.weight);
  if (rawWeight !== undefined && /\bkg\b/i.test(rawWeightStr)) {
    rawWeight = rawWeight * KG_TO_LB;
  }

  const rawWorkoutMin = toPositiveNumber(rec.workoutMinutes ?? rec.minutes);
  const rawWorkoutKcal = toPositiveNumber(
    rec.workoutCalories ?? rec.activeEnergy ?? rec.calories,
  );
  const rawWorkoutType =
    typeof rec.workoutType === 'string' && rec.workoutType.trim()
      ? normalizeWorkoutTypeLabel(rec.workoutType)
      : typeof rec.workout === 'string' && rec.workout.trim()
        ? normalizeWorkoutTypeLabel(rec.workout)
        : undefined;

  const day: AppleHealthDayInput = { dateStr };
  if (rawWater !== undefined && rawWater <= 500) {
    day.waterOz = round1(rawWater);
  }
  if (rawSteps !== undefined && rawSteps <= 250_000) {
    day.steps = Math.round(rawSteps);
  }
  if (rawSleep !== undefined && rawSleep <= 24) {
    day.sleepHours = round1(rawSleep);
  }
  if (rawWeight !== undefined && rawWeight >= 20 && rawWeight <= 1000) {
    day.weightLbs = round1(rawWeight);
  }
  if (rawWorkoutMin !== undefined && rawWorkoutMin <= 1440) {
    day.workoutMinutes = Math.round(rawWorkoutMin);
  }
  if (rawWorkoutKcal !== undefined && rawWorkoutKcal <= 10_000) {
    day.workoutCalories = Math.round(rawWorkoutKcal);
  }
  if (rawWorkoutType && (day.workoutMinutes !== undefined || day.workoutCalories !== undefined)) {
    day.workoutType = rawWorkoutType;
  }

  if (
    day.waterOz === undefined &&
    day.steps === undefined &&
    day.sleepHours === undefined &&
    day.weightLbs === undefined &&
    day.workoutMinutes === undefined &&
    day.workoutCalories === undefined
  ) {
    return null;
  }

  return day;
}

function sanitizeShortcutsJson(text: string): string {
  return text
    // Fix blank variable outputs like `"waterOz": ,` or `"waterOz": }`
    .replace(/:\s*(?=[,}\]])/g, ': null')
    // Remove trailing commas before } or ]
    .replace(/,\s*([}\]])/g, '$1');
}

function parseKeyValueLines(text: string): AppleHealthDayInput | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const map: Record<string, string> = {};
  let matchedAnyKey = false;

  for (const line of lines) {
    const m = line.match(/^([a-zA-Z\s/_-]+?)\s*[:=]\s*(.*)$/);
    if (!m) continue;
    const rawKey = m[1].trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    const rawVal = m[2].trim();
    if (!rawVal) {
      matchedAnyKey = true; // recognize valid blank line like "water:"
      continue;
    }

    if (rawKey === 'date' || rawKey === 'day' || rawKey === 'datestr') {
      map.date = rawVal;
      matchedAnyKey = true;
    } else if (rawKey === 'steps' || rawKey === 'step count' || rawKey === 'step') {
      map.steps = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'calories' ||
      rawKey === 'active energy' ||
      rawKey === 'active calories' ||
      rawKey === 'workoutcalories' ||
      rawKey === 'workout calories' ||
      rawKey === 'kcal' ||
      rawKey === 'cal'
    ) {
      map.workoutCalories = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'minutes' ||
      rawKey === 'workoutminutes' ||
      rawKey === 'workout minutes' ||
      rawKey === 'duration' ||
      rawKey === 'min'
    ) {
      map.workoutMinutes = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'workout' ||
      rawKey === 'workouttype' ||
      rawKey === 'workout type'
    ) {
      map.workoutType = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'water' ||
      rawKey === 'wateroz' ||
      rawKey === 'water oz' ||
      rawKey === 'dietary water'
    ) {
      map.water = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'sleep' ||
      rawKey === 'sleephours' ||
      rawKey === 'sleep hours'
    ) {
      map.sleepHours = rawVal;
      matchedAnyKey = true;
    } else if (
      rawKey === 'weight' ||
      rawKey === 'weightlbs' ||
      rawKey === 'weight lbs' ||
      rawKey === 'body mass'
    ) {
      map.weight = rawVal;
      matchedAnyKey = true;
    }
  }

  if (!matchedAnyKey) return null;
  return normalizeDayObject(map);
}

export function parseAppleHealthPayload(raw: string): AppleHealthDayInput[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Apple Health payload is empty.');
  }

  const candidates: string[] = [];
  candidates.push(trimmed);
  try {
    const uriDecoded = decodeURIComponent(trimmed);
    if (uriDecoded !== trimmed) candidates.push(uriDecoded);
  } catch {
    // ignore malformed URI escape sequence; try base64/key-value next
  }

  let parsed: unknown = null;
  let didParse = false;

  for (const candidate of candidates) {
    const sanitized = sanitizeShortcutsJson(candidate);
    try {
      parsed = JSON.parse(sanitized);
      didParse = true;
      break;
    } catch {
      // try key: value lines next
    }
    const kvDay = parseKeyValueLines(candidate);
    if (kvDay) {
      return [kvDay];
    }
    try {
      const b64Text = decodeBase64Utf8(candidate);
      const b64Kv = parseKeyValueLines(b64Text);
      if (b64Kv && !b64Text.trim().startsWith('{') && !b64Text.trim().startsWith('[')) {
        return [b64Kv];
      }
      parsed = JSON.parse(sanitizeShortcutsJson(b64Text));
      didParse = true;
      break;
    } catch {
      // continue trying next candidate
    }
  }

  if (!didParse || parsed === null || typeof parsed !== 'object') {
    throw new Error(
      'Could not read Apple Health data. Use simple lines like "steps: 7420" (or valid JSON).',
    );
  }

  let rawList: unknown[];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (Array.isArray((parsed as { days?: unknown }).days)) {
    rawList = (parsed as { days: unknown[] }).days;
  } else {
    rawList = [parsed];
  }

  const days: AppleHealthDayInput[] = [];
  for (const item of rawList) {
    const day = normalizeDayObject(item);
    if (day) days.push(day);
  }

  if (days.length === 0) {
    throw new Error(
      'Found no positive numbers to import (need at least one of steps, calories, water, sleep, or weight).',
    );
  }

  return days;
}

export function formatDaySummary(day: Partial<AppleHealthDayInput>): string {
  const parts: string[] = [];
  if (day.workoutCalories !== undefined || day.workoutMinutes !== undefined) {
    const wLabel = day.workoutType || 'Workout';
    const wDetail: string[] = [];
    if (day.workoutMinutes !== undefined) wDetail.push(`${day.workoutMinutes} min`);
    if (day.workoutCalories !== undefined) wDetail.push(`${day.workoutCalories} kcal`);
    parts.push(`${wLabel} ${wDetail.join(' ')}`);
  }
  if (day.steps !== undefined) parts.push(`${day.steps.toLocaleString()} steps`);
  if (day.waterOz !== undefined) parts.push(`${round1(day.waterOz)} oz water`);
  if (day.sleepHours !== undefined) parts.push(`${round1(day.sleepHours)}h sleep`);
  if (day.weightLbs !== undefined) parts.push(`${round1(day.weightLbs)} lb`);
  return parts.join(', ');
}

export async function upsertAppleHealthDays(
  days: AppleHealthDayInput[],
  source: HealthMetricSource,
  options?: { syncWater?: boolean },
): Promise<AppleHealthImportResult> {
  if (days.length === 0) {
    return {
      daysImported: 0,
      latestDay: null,
      summaryText: 'No Apple Health metrics to import.',
    };
  }

  const syncWater = options?.syncWater ?? getSyncAppleHealthWater();
  const now = Date.now();
  const sortedDays = [...days].sort((a, b) => a.dateStr.localeCompare(b.dateStr));

  await db.transaction(
    'rw',
    [db.healthMetrics, db.waterLogs, db.weightLogs],
    async () => {
      for (const incoming of sortedDays) {
        const existing = await db.healthMetrics
          .where('dateStr')
          .equals(incoming.dateStr)
          .first();

        const merged: HealthMetric = {
          ...(existing ? { id: existing.id } : {}),
          dateStr: incoming.dateStr,
          waterOz: incoming.waterOz ?? existing?.waterOz,
          steps: incoming.steps ?? existing?.steps,
          sleepHours: incoming.sleepHours ?? existing?.sleepHours,
          weightLbs: incoming.weightLbs ?? existing?.weightLbs,
          workoutMinutes: incoming.workoutMinutes ?? existing?.workoutMinutes,
          workoutCalories: incoming.workoutCalories ?? existing?.workoutCalories,
          workoutType: incoming.workoutType ?? existing?.workoutType,
          source,
          updatedAt: now,
        };
        await db.healthMetrics.put(merged);

        // Sync water delta without double-counting
        if (syncWater && incoming.waterOz !== undefined && incoming.waterOz > 0) {
          const dayWaters = await db.waterLogs
            .where('dateStr')
            .equals(incoming.dateStr)
            .toArray();
          const manualTotal = dayWaters
            .filter((w) => w.source !== 'apple_health')
            .reduce((sum, w) => sum + (Number.isFinite(w.ounces) ? w.ounces : 0), 0);
          const appleEntries = dayWaters.filter((w) => w.source === 'apple_health');
          const delta = round1(Math.max(0, incoming.waterOz - manualTotal));

          if (delta > 0) {
            if (appleEntries.length > 0 && appleEntries[0].id !== undefined) {
              await db.waterLogs.put({
                ...appleEntries[0],
                ounces: delta,
                timestamp: timestampForDateStr(incoming.dateStr, 23, 55),
                source: 'apple_health',
              });
              if (appleEntries.length > 1) {
                const dupIds = appleEntries
                  .slice(1)
                  .map((e) => e.id)
                  .filter((id): id is number => typeof id === 'number');
                if (dupIds.length) await db.waterLogs.bulkDelete(dupIds);
              }
            } else {
              await db.waterLogs.add({
                dateStr: incoming.dateStr,
                timestamp: timestampForDateStr(incoming.dateStr, 23, 55),
                ounces: delta,
                source: 'apple_health',
              });
            }
          } else if (appleEntries.length > 0) {
            const ids = appleEntries
              .map((e) => e.id)
              .filter((id): id is number => typeof id === 'number');
            if (ids.length) await db.waterLogs.bulkDelete(ids);
          }
        }

        // Keep weightLogs in sync (one Apple Health record per day, non-duplicating)
        if (
          incoming.weightLbs !== undefined &&
          incoming.weightLbs >= 20 &&
          incoming.weightLbs <= 1000
        ) {
          const dayWeights = await db.weightLogs
            .where('dateStr')
            .equals(incoming.dateStr)
            .toArray();
          const weightSource = source === 'shortcut' ? 'shortcut' : 'apple_health';
          const existingAppleWeight = dayWeights.find(
            (w) => w.source === 'apple_health' || w.source === 'shortcut',
          );
          if (existingAppleWeight?.id !== undefined) {
            await db.weightLogs.put({
              ...existingAppleWeight,
              weightLbs: round1(incoming.weightLbs),
              source: weightSource,
            });
          } else {
            await db.weightLogs.add({
              dateStr: incoming.dateStr,
              timestamp: timestampForDateStr(incoming.dateStr, 7, 30),
              weightLbs: round1(incoming.weightLbs),
              source: weightSource,
            });
          }
        }
      }
    },
  );

  const latestDay = sortedDays[sortedDays.length - 1];
  const labelDate = formatShortDate(latestDay.dateStr);
  const details = formatDaySummary(latestDay);
  const summaryText =
    sortedDays.length === 1
      ? `Synced Apple Health (${labelDate})${details ? `: ${details}` : ''}`
      : `Synced ${sortedDays.length} days from Apple Health (latest: ${labelDate}${details ? ` — ${details}` : ''})`;

  return {
    daysImported: sortedDays.length,
    latestDay,
    summaryText,
  };
}

export async function importAppleHealthText(
  raw: string,
  channel: AppleHealthSyncChannel,
  options?: { syncWater?: boolean },
): Promise<AppleHealthImportResult> {
  try {
    const days = parseAppleHealthPayload(raw);
    const res = await upsertAppleHealthDays(days, 'shortcut', options);
    recordAppleHealthSyncLog({
      timestamp: Date.now(),
      channel,
      ok: true,
      parsedSummary: res.latestDay ? formatDaySummary(res.latestDay) : res.summaryText,
      parsedDay: res.latestDay ?? undefined,
    });
    return res;
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Could not import Apple Health payload.';
    recordAppleHealthSyncLog({
      timestamp: Date.now(),
      channel,
      ok: false,
      error: msg,
    });
    throw err;
  }
}

// --- Memory-safe chunked export.xml streaming parser ---

interface Interval {
  start: number;
  end: number;
}

interface StepInterval extends Interval {
  count: number;
  isWatch: boolean;
}

interface DailyWorkoutAccum {
  minutes: number;
  calories: number;
  types: string[];
}

function getAttr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : '';
}

function parseAppleDate(raw: string): number | null {
  const m = raw.match(
    /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s*([+-]\d{2}):?(\d{2})?$/,
  );
  if (m) {
    const d = new Date(`${m[1]}T${m[2]}${m[3]}:${m[4] ?? '00'}`);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback.getTime();
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length <= 1) return intervals;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    if (curr.start <= last.end) {
      if (curr.end > last.end) last.end = curr.end;
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

function intervalsOverlap(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

function computeDeduplicatedSteps(entries: StepInterval[]): number {
  const watchEntries = entries.filter((e) => e.isWatch);
  const otherEntries = entries.filter((e) => !e.isWatch);

  if (watchEntries.length === 0) {
    return Math.round(otherEntries.reduce((s, e) => s + e.count, 0));
  }

  let total = watchEntries.reduce((s, e) => s + e.count, 0);
  const mergedWatch = mergeIntervals(watchEntries);

  for (const o of otherEntries) {
    const overlapsWatch = mergedWatch.some((w) => intervalsOverlap(w, o));
    if (!overlapsWatch) {
      total += o.count;
    }
  }
  return Math.round(total);
}

function convertWaterToOz(value: number, unit: string): number | null {
  const u = unit.trim().toLowerCase();
  if (u === 'ml') return value * ML_TO_OZ;
  if (u === 'l') return value * L_TO_OZ;
  if (u === 'fl_oz_us' || u === 'oz' || u === 'fl oz') return value;
  if (u === 'cup_us' || u === 'cup') return value * CUP_TO_OZ;
  return value * ML_TO_OZ;
}

function convertEnergyToKcal(value: number, unit: string): number {
  const u = unit.trim().toLowerCase();
  if (u === 'kj') return value * KJ_TO_KCAL;
  return value;
}

export async function parseAppleHealthXmlFile(
  file: File,
  rangeDays: number,
  onProgress?: (progress: XmlParseProgress) => void,
): Promise<XmlParseResult> {
  const today = getLocalDateStr();
  const minDateStr = shiftDateStr(today, -(Math.max(1, rangeDays) - 1));
  const totalBytes = file.size || 1;
  const decoder = new TextDecoder('utf-8');

  const stepsByDate = new Map<string, StepInterval[]>();
  const waterByDate = new Map<string, number>();
  const weightByDate = new Map<string, { ts: number; lbs: number }>();
  const sleepByDate = new Map<string, Interval[]>();
  const workoutsByDate = new Map<string, DailyWorkoutAccum>();

  let offset = 0;
  let leftover = '';
  let matchedRecords = 0;
  let activeWorkout: { dateStr: string; caloriesAdded: boolean } | null = null;

  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE_BYTES, file.size);
    const sliceBuf = await file.slice(offset, end).arrayBuffer();
    const isLast = end >= file.size;
    const text = leftover + decoder.decode(sliceBuf, { stream: !isLast });
    const lines = text.split(/\r?\n/);
    leftover = isLast ? '' : lines.pop() ?? '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Handle nested <WorkoutStatistics> for iOS 16+ exports that omit totalEnergyBurned
      if (activeWorkout) {
        if (
          !activeWorkout.caloriesAdded &&
          line.includes('<WorkoutStatistics ') &&
          line.includes('HKQuantityTypeIdentifierActiveEnergyBurned')
        ) {
          const sumVal = parseFloat(getAttr(line, 'sum'));
          if (Number.isFinite(sumVal) && sumVal > 0) {
            const kcal = convertEnergyToKcal(sumVal, getAttr(line, 'unit'));
            const acc = workoutsByDate.get(activeWorkout.dateStr);
            if (acc) {
              acc.calories += kcal;
              activeWorkout.caloriesAdded = true;
            }
          }
        }
        if (line.includes('</Workout>')) {
          activeWorkout = null;
        }
        continue;
      }

      if (line.includes('<Workout ')) {
        const endRaw = getAttr(line, 'endDate') || getAttr(line, 'startDate');
        const dateStr = endRaw.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && dateStr >= minDateStr) {
          const typeRaw = getAttr(line, 'workoutActivityType');
          const typeLabel = normalizeWorkoutTypeLabel(typeRaw);
          const durVal = parseFloat(getAttr(line, 'duration'));
          const durUnit = getAttr(line, 'durationUnit').toLowerCase();
          const minutes =
            Number.isFinite(durVal) && durVal > 0
              ? durUnit === 'sec' || durUnit === 's'
                ? durVal / 60
                : durVal
              : 0;
          const kcalRaw = parseFloat(getAttr(line, 'totalEnergyBurned'));
          const kcalUnit = getAttr(line, 'totalEnergyBurnedUnit');
          const kcal =
            Number.isFinite(kcalRaw) && kcalRaw > 0
              ? convertEnergyToKcal(kcalRaw, kcalUnit)
              : 0;

          const acc = workoutsByDate.get(dateStr) ?? {
            minutes: 0,
            calories: 0,
            types: [],
          };
          acc.minutes += minutes;
          acc.calories += kcal;
          if (!acc.types.includes(typeLabel)) acc.types.push(typeLabel);
          workoutsByDate.set(dateStr, acc);
          matchedRecords++;

          if (!line.trimEnd().endsWith('/>')) {
            activeWorkout = { dateStr, caloriesAdded: kcal > 0 };
          }
        }
        continue;
      }

      if (!line.includes('<Record ')) continue;

      const isSteps = line.includes('HKQuantityTypeIdentifierStepCount');
      const isWater =
        !isSteps && line.includes('HKQuantityTypeIdentifierDietaryWater');
      const isWeight =
        !isSteps && !isWater && line.includes('HKQuantityTypeIdentifierBodyMass"');
      const isSleep =
        !isSteps &&
        !isWater &&
        !isWeight &&
        line.includes('HKCategoryTypeIdentifierSleepAnalysis');

      if (!isSteps && !isWater && !isWeight && !isSleep) continue;

      const endRaw = getAttr(line, 'endDate') || getAttr(line, 'startDate');
      const dateStr = endRaw.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || dateStr < minDateStr) continue;

      const startRaw = getAttr(line, 'startDate') || endRaw;
      const startTs = parseAppleDate(startRaw);
      const endTs = parseAppleDate(endRaw);
      if (startTs === null || endTs === null) continue;

      if (isSteps) {
        const val = parseFloat(getAttr(line, 'value'));
        if (!Number.isFinite(val) || val <= 0) continue;
        const sourceName = getAttr(line, 'sourceName').toLowerCase();
        const isWatch = sourceName.includes('watch');
        const list = stepsByDate.get(dateStr) ?? [];
        list.push({
          start: startTs,
          end: Math.max(endTs, startTs + 1000),
          count: val,
          isWatch,
        });
        stepsByDate.set(dateStr, list);
        matchedRecords++;
      } else if (isWater) {
        const val = parseFloat(getAttr(line, 'value'));
        if (!Number.isFinite(val) || val <= 0) continue;
        const oz = convertWaterToOz(val, getAttr(line, 'unit'));
        if (oz === null || oz <= 0 || oz > 500) continue;
        waterByDate.set(dateStr, (waterByDate.get(dateStr) ?? 0) + oz);
        matchedRecords++;
      } else if (isWeight) {
        const val = parseFloat(getAttr(line, 'value'));
        if (!Number.isFinite(val) || val <= 0) continue;
        const unit = getAttr(line, 'unit').toLowerCase();
        const lbs = unit === 'kg' ? round1(val * KG_TO_LB) : round1(val);
        if (lbs < 20 || lbs > 1000) continue;
        const prev = weightByDate.get(dateStr);
        if (!prev || endTs >= prev.ts) {
          weightByDate.set(dateStr, { ts: endTs, lbs });
        }
        matchedRecords++;
      } else if (isSleep) {
        const valStr = getAttr(line, 'value');
        if (!ASLEEP_VALUES.has(valStr)) continue;
        if (endTs <= startTs) continue;
        const list = sleepByDate.get(dateStr) ?? [];
        list.push({ start: startTs, end: endTs });
        sleepByDate.set(dateStr, list);
        matchedRecords++;
      }
    }

    offset = end;
    onProgress?.({
      percent: Math.min(100, Math.round((offset / totalBytes) * 100)),
      matchedRecords,
      bytesRead: offset,
      totalBytes,
    });

    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const allDates = new Set<string>([
    ...stepsByDate.keys(),
    ...waterByDate.keys(),
    ...weightByDate.keys(),
    ...sleepByDate.keys(),
    ...workoutsByDate.keys(),
  ]);

  const days: AppleHealthDayInput[] = [];
  let stepSum = 0;
  let stepDays = 0;
  let sleepSum = 0;
  let sleepDays = 0;
  let waterDays = 0;
  let weightDays = 0;
  let workoutDays = 0;

  for (const dateStr of Array.from(allDates).sort()) {
    const day: AppleHealthDayInput = { dateStr };

    const sEntries = stepsByDate.get(dateStr);
    if (sEntries && sEntries.length > 0) {
      const steps = computeDeduplicatedSteps(sEntries);
      if (steps > 0 && steps <= 250_000) {
        day.steps = steps;
        stepSum += steps;
        stepDays++;
      }
    }

    const wOz = waterByDate.get(dateStr);
    if (wOz !== undefined && wOz > 0) {
      day.waterOz = round1(Math.min(500, wOz));
      waterDays++;
    }

    const wt = weightByDate.get(dateStr);
    if (wt && wt.lbs >= 20 && wt.lbs <= 1000) {
      day.weightLbs = wt.lbs;
      weightDays++;
    }

    const slEntries = sleepByDate.get(dateStr);
    if (slEntries && slEntries.length > 0) {
      const merged = mergeIntervals(slEntries);
      const totalMs = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
      const hours = round1(totalMs / 3_600_000);
      if (hours > 0 && hours <= 24) {
        day.sleepHours = hours;
        sleepSum += hours;
        sleepDays++;
      }
    }

    const wo = workoutsByDate.get(dateStr);
    if (wo && (wo.minutes > 0 || wo.calories > 0)) {
      if (wo.minutes > 0) day.workoutMinutes = Math.round(wo.minutes);
      if (wo.calories > 0) day.workoutCalories = Math.round(wo.calories);
      day.workoutType = wo.types.slice(0, 2).join(' + ') || 'Workout';
      workoutDays++;
    }

    if (
      day.steps !== undefined ||
      day.waterOz !== undefined ||
      day.weightLbs !== undefined ||
      day.sleepHours !== undefined ||
      day.workoutMinutes !== undefined ||
      day.workoutCalories !== undefined
    ) {
      days.push(day);
    }
  }

  return {
    days,
    matchedRecords,
    daysFound: days.length,
    avgSteps: stepDays > 0 ? Math.round(stepSum / stepDays) : null,
    avgSleepHours: sleepDays > 0 ? round1(sleepSum / sleepDays) : null,
    waterDays,
    weightDays,
    workoutDays,
    rangeDays,
  };
}
