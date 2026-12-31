import { db } from '../db/database';
import type { WeightLog, WeightUnit } from '../db/types';
import { getLocalDateStr } from '../utils/dateUtils';

export const KG_TO_LB = 2.20462262;

export function toLbs(value: number, unit: WeightUnit): number {
  const lbs = unit === 'kg' ? value * KG_TO_LB : value;
  return Math.round(lbs * 10) / 10;
}

export function fromLbs(weightLbs: number, unit: WeightUnit): number {
  const v = unit === 'kg' ? weightLbs / KG_TO_LB : weightLbs;
  return Math.round(v * 10) / 10;
}

export function formatWeight(weightLbs: number, unit: WeightUnit = 'lb'): string {
  return `${fromLbs(weightLbs, unit)} ${unit}`;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseFlexibleDate(raw: string): number | null {
  const clean = raw.trim().replace(/^"|"$/g, '');
  if (!clean) return null;

  // Handle "2026-12-31 07:10:00 -0500" (Apple Health format)
  const appleMatch = clean.match(
    /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s*([+-]\d{2}):?(\d{2})?$/,
  );
  if (appleMatch) {
    const iso = `${appleMatch[1]}T${appleMatch[2]}${appleMatch[3]}:${appleMatch[4] ?? '00'}`;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d.getTime();
  }

  // Handle plain YYYY-MM-DD (avoid UTC shift)
  const ymdMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    const d = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]), 8, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }

  // Handle US "12/31/2026 07:10" or "Dec 31, 2026" or ISO
  const direct = new Date(clean.replace(/,?\s*(\d{2}:\d{2})/, ' $1'));
  if (!Number.isNaN(direct.getTime())) return direct.getTime();

  const fallback = new Date(clean);
  return Number.isNaN(fallback.getTime()) ? null : fallback.getTime();
}

export function parseRenphoCsv(text: string): Omit<WeightLog, 'id'>[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error('CSV appears empty. Export your history CSV from the Renpho app and try again.');
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex(
    (h) =>
      h.includes('time of measurement') ||
      h.includes('date') ||
      h.includes('timestamp') ||
      h === 'time',
  );
  const weightIdx = headers.findIndex((h) => h.includes('weight'));
  const bfIdx = headers.findIndex((h) => h.includes('body fat') || h === 'fat');

  if (dateIdx === -1 || weightIdx === -1) {
    throw new Error(
      'Could not find Date and Weight columns. Make sure you uploaded a Renpho CSV export.',
    );
  }

  const headerIsKg =
    headers[weightIdx].includes('(kg)') || headers[weightIdx].endsWith(' kg');

  const results: Omit<WeightLog, 'id'>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length <= Math.max(dateIdx, weightIdx)) continue;
    const rawDate = cols[dateIdx];
    const rawWeight = cols[weightIdx];
    const ts = parseFlexibleDate(rawDate);
    if (!ts) continue;

    const numMatch = rawWeight.match(/([0-9]+(?:\.[0-9]+)?)/);
    if (!numMatch) continue;
    const val = parseFloat(numMatch[1]);
    if (!Number.isFinite(val) || val < 20 || val > 1000) continue;

    const cellIsKg = /kg/i.test(rawWeight) || headerIsKg;
    const weightLbs = cellIsKg ? toLbs(val, 'kg') : Math.round(val * 10) / 10;

    let bodyFatPct: number | undefined;
    if (bfIdx !== -1 && cols[bfIdx]) {
      const bfMatch = cols[bfIdx].match(/([0-9]+(?:\.[0-9]+)?)/);
      if (bfMatch) {
        const bf = parseFloat(bfMatch[1]);
        if (Number.isFinite(bf) && bf > 1 && bf < 80) {
          bodyFatPct = Math.round(bf * 10) / 10;
        }
      }
    }

    results.push({
      timestamp: ts,
      dateStr: getLocalDateStr(ts),
      weightLbs,
      bodyFatPct,
      source: 'renpho_csv',
    });
  }

  if (results.length === 0) {
    throw new Error('No valid weight rows found in that CSV file.');
  }
  return results;
}

/**
 * Streams large Apple Health export.xml files in 2 MB chunks to stay safe on iOS Safari.
 */
export async function parseAppleHealthXmlStream(
  file: File,
  onProgress: (pct: number) => void,
): Promise<Omit<WeightLog, 'id'>[]> {
  const chunkSize = 2 * 1024 * 1024;
  let offset = 0;
  let carry = '';
  const results: Omit<WeightLog, 'id'>[] = [];
  const total = Math.max(1, file.size);

  const recordRe =
    /<Record[^>]*type="HKQuantityTypeIdentifierBodyMass"[^>]*>/g;
  const startDateRe = /startDate="([^"]+)"/;
  const valueRe = /value="([^"]+)"/;
  const unitRe = /unit="([^"]+)"/;

  while (offset < file.size) {
    const end = Math.min(offset + chunkSize, file.size);
    const sliceText = await file.slice(offset, end).text();
    const combined = carry + sliceText;
    const lastNewline = end < file.size ? combined.lastIndexOf('\n') : combined.length;
    const processable = lastNewline >= 0 ? combined.slice(0, lastNewline) : combined;
    carry = lastNewline >= 0 ? combined.slice(lastNewline + 1) : '';

    recordRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = recordRe.exec(processable)) !== null) {
      const tag = match[0];
      const dateMatch = tag.match(startDateRe);
      const valMatch = tag.match(valueRe);
      const unitMatch = tag.match(unitRe);
      if (!dateMatch || !valMatch) continue;

      const ts = parseFlexibleDate(dateMatch[1]);
      const val = parseFloat(valMatch[1]);
      if (!ts || !Number.isFinite(val) || val <= 0) continue;

      const unit = (unitMatch?.[1] ?? 'lb').toLowerCase();
      const weightLbs = unit === 'kg' ? toLbs(val, 'kg') : Math.round(val * 10) / 10;
      if (weightLbs < 20 || weightLbs > 1000) continue;

      results.push({
        timestamp: ts,
        dateStr: getLocalDateStr(ts),
        weightLbs,
        source: 'apple_health',
      });
    }

    offset = end;
    onProgress(Math.min(100, Math.round((offset / total) * 100)));
  }

  if (results.length === 0) {
    throw new Error(
      'No Apple Health weight records (HKQuantityTypeIdentifierBodyMass) found in that XML file.',
    );
  }
  return results;
}

/**
 * Parses Apple Shortcut / pasted lines like:
 *   "2026-12-31, 145.2"
 *   "2026-12-31:145.2"
 *   "145.2 lb"
 *   "2026-12-30:145.6,2026-12-31:145.2"
 */
export function parseShortcutWeightText(text: string): Omit<WeightLog, 'id'>[] {
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error('Paste at least one weight entry first.');
  }

  // Split by newlines or semicolon; also split comma-delimited date:value pairs
  const tokens = cleaned.includes('\n')
    ? cleaned.split(/\r?\n/)
    : cleaned.includes(':') && cleaned.includes(',')
      ? cleaned.split(',')
      : [cleaned];

  const results: Omit<WeightLog, 'id'>[] = [];
  for (const rawToken of tokens) {
    const line = rawToken.trim();
    if (!line) continue;

    // Pattern 1: "YYYY-MM-DD:145.2" or "YYYY-MM-DD, 145.2" or "YYYY-MM-DD 145.2 kg"
    const dated = line.match(
      /^(\d{4}-\d{2}-\d{2})\s*[:,;\s]\s*([0-9]+(?:\.[0-9]+)?)\s*(kg|lb|lbs)?/i,
    );
    if (dated) {
      const ts = parseFlexibleDate(dated[1]);
      const val = parseFloat(dated[2]);
      const unit: WeightUnit = (dated[3] ?? '').toLowerCase() === 'kg' ? 'kg' : 'lb';
      if (ts && Number.isFinite(val) && val > 20 && val < 1000) {
        results.push({
          timestamp: ts,
          dateStr: getLocalDateStr(ts),
          weightLbs: toLbs(val, unit),
          source: 'shortcut',
        });
      }
      continue;
    }

    // Pattern 2: just a weight value like "145.2" or "65.8 kg"
    const solo = line.match(/^([0-9]+(?:\.[0-9]+)?)\s*(kg|lb|lbs)?$/i);
    if (solo) {
      const val = parseFloat(solo[1]);
      const unit: WeightUnit = (solo[2] ?? '').toLowerCase() === 'kg' ? 'kg' : 'lb';
      const ts = Date.now();
      if (Number.isFinite(val) && val > 20 && val < 1000) {
        results.push({
          timestamp: ts,
          dateStr: getLocalDateStr(ts),
          weightLbs: toLbs(val, unit),
          source: 'shortcut',
        });
      }
    }
  }

  if (results.length === 0) {
    throw new Error(
      'Could not parse any weight entries. Use format like "2026-12-31, 145.2" or "145.2 lb".',
    );
  }
  return results;
}

export async function importWeightRecords(
  records: Omit<WeightLog, 'id'>[],
): Promise<{ added: number; skipped: number }> {
  const existing = await db.weightLogs.toArray();
  const toInsert: Omit<WeightLog, 'id'>[] = [];
  let skipped = 0;

  for (const rec of records) {
    const isDuplicate =
      existing.some(
        (e) =>
          (e.dateStr === rec.dateStr && Math.abs(e.weightLbs - rec.weightLbs) <= 0.05) ||
          Math.abs(e.timestamp - rec.timestamp) <= 5 * 60 * 1000,
      ) ||
      toInsert.some(
        (e) =>
          (e.dateStr === rec.dateStr && Math.abs(e.weightLbs - rec.weightLbs) <= 0.05) ||
          Math.abs(e.timestamp - rec.timestamp) <= 5 * 60 * 1000,
      );

    if (isDuplicate) {
      skipped++;
    } else {
      toInsert.push(rec);
    }
  }

  if (toInsert.length > 0) {
    await db.weightLogs.bulkAdd(toInsert);
  }

  return { added: toInsert.length, skipped };
}
