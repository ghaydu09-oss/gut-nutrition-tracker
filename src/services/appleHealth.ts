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

const CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB slices for mobile Safari safety
const ML_TO_OZ = 0.0338140227;
const L_TO_OZ = 33.8140227;
const CUP_TO_OZ = 8;

const ASLEEP_VALUES = new Set([
  'HKCategoryValueSleepAnalysisAsleep',
  'HKCategoryValueSleepAnalysisAsleepCore',
  'HKCategoryValueSleepAnalysisAsleepDeep',
  'HKCategoryValueSleepAnalysisAsleepREM',
  'HKCategoryValueSleepAnalysisAsleepUnspecified',
]);

export interface AppleHealthDayInput {
  dateStr: string;
  waterOz?: number;
  steps?: number;
  sleepHours?: number;
  weightLbs?: number;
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

function normalizeDayObject(obj: unknown): AppleHealthDayInput | null {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  const dateStr = normalizeDateStr(rec.date ?? rec.dateStr);
  if (!dateStr) return null;

  const rawWater = toPositiveNumber(rec.waterOz ?? rec.water);
  const rawSteps = toPositiveNumber(rec.steps);
  const rawSleep = toPositiveNumber(rec.sleepHours ?? rec.sleep);
  const rawWeight = toPositiveNumber(rec.weightLbs ?? rec.weight);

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

  if (
    day.waterOz === undefined &&
    day.steps === undefined &&
    day.sleepHours === undefined &&
    day.weightLbs === undefined
  ) {
    return null;
  }

  return day;
}

export function parseAppleHealthPayload(raw: string): AppleHealthDayInput[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Apple Health payload is empty.');
  }

  const candidates: string[] = [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    candidates.push(trimmed);
  }
  try {
    const uriDecoded = decodeURIComponent(trimmed);
    if (uriDecoded !== trimmed) candidates.push(uriDecoded);
  } catch {
    // ignore malformed URI escape sequence; try base64 next
  }
  candidates.push(trimmed);

  let parsed: unknown = null;
  let didParse = false;

  for (const candidate of candidates) {
    try {
      parsed = JSON.parse(candidate);
      didParse = true;
      break;
    } catch {
      // try base64 decode on this candidate
    }
    try {
      const b64Text = decodeBase64Utf8(candidate);
      parsed = JSON.parse(b64Text);
      didParse = true;
      break;
    } catch {
      // continue trying next candidate
    }
  }

  if (!didParse || parsed === null || typeof parsed !== 'object') {
    throw new Error(
      'Could not decode Apple Health payload. Expected JSON or Base64-encoded JSON.',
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
      'No valid Apple Health metrics found (expected date plus positive waterOz, steps, sleepHours, or weightLbs).',
    );
  }

  return days;
}

export function formatDaySummary(day: AppleHealthDayInput): string {
  const parts: string[] = [];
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
              // Remove any stray duplicate apple_health rows if present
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
      ? `Synced Apple Health data for ${labelDate}${details ? ` (${details})` : ''}`
      : `Synced ${sortedDays.length} days from Apple Health (latest: ${labelDate}${details ? ` — ${details}` : ''})`;

  return {
    daysImported: sortedDays.length,
    latestDay,
    summaryText,
  };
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

function getAttr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : '';
}

function parseAppleDate(raw: string): number | null {
  // Format: "2026-12-31 07:10:00 -0500"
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

  let offset = 0;
  let leftover = '';
  let matchedRecords = 0;

  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE_BYTES, file.size);
    const sliceBuf = await file.slice(offset, end).arrayBuffer();
    const isLast = end >= file.size;
    const text = leftover + decoder.decode(sliceBuf, { stream: !isLast });
    const lines = text.split(/\r?\n/);
    leftover = isLast ? '' : lines.pop() ?? '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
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
        list.push({ start: startTs, end: Math.max(endTs, startTs + 1000), count: val, isWatch });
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

    // Yield to browser UI thread between chunks so progress bar paints smoothly
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const allDates = new Set<string>([
    ...stepsByDate.keys(),
    ...waterByDate.keys(),
    ...weightByDate.keys(),
    ...sleepByDate.keys(),
  ]);

  const days: AppleHealthDayInput[] = [];
  let stepSum = 0;
  let stepDays = 0;
  let sleepSum = 0;
  let sleepDays = 0;
  let waterDays = 0;
  let weightDays = 0;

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

    if (
      day.steps !== undefined ||
      day.waterOz !== undefined ||
      day.weightLbs !== undefined ||
      day.sleepHours !== undefined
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
    rangeDays,
  };
}
