import { db } from '../db/database';
import type { Medication, MedScheduleType } from '../db/types';

export interface ParsedMedicationDraft {
  id: string;
  name: string;
  dosage: string;
  scheduleType: MedScheduleType;
  notes: string;
  selected: boolean;
  isDuplicate: boolean;
}

const NOISE_LINE_RE =
  /^(?:current medications?|medication list|active medications?|prescriptions?|supplements?|allergies|printed on|date printed|page\s+\d+|patient name|prescribed by|pharmacy|dosage|instructions|notes|name\s+dosage)\b/i;

const AS_NEEDED_RE =
  /\b(?:prn|as[\s-]*needed|if[\s-]*needed|when[\s-]*needed|occasionally|for constipation|for pain|for nausea|for reflux|for heartburn|for gas|for bloat(?:ing)?|rescue)\b/i;

const DOSAGE_RE =
  /\b(\d+(?:\.\d+)?(?:\s*[-/]\s*\d+(?:\.\d+)?)?\s*(?:mcg|mg|g|kg|ml|mL|L|IU|units?|billion\s*cfu|million\s*cfu|cfu|tab(?:let)?s?|cap(?:sule)?s?|softgels?|gummies|gummy|packets?|scoops?|drops?|puffs?|sprays?|%)(?:\s*\/\s*\d+(?:\.\d+)?\s*(?:ml|mL|g|mg))?)\b/i;

let uidCounter = 1;
function makeId(): string {
  return `med-draft-${Date.now()}-${uidCounter++}`;
}

export function normalizeMedName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function cleanLine(raw: string): string {
  return raw
    .replace(/^[\s•·▪◦●○■□▸►\-*–—]+/, '')
    .replace(/^\s*\d+[.)]\s*/, '')
    .replace(/\t+/g, ' · ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function extractTextFromFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) {
    throw new Error(
      'Legacy .doc files cannot be read directly in the browser. Save it as .docx or copy & paste the text list instead.',
    );
  }

  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.md') ||
    file.type === 'text/plain' ||
    file.type === 'text/csv'
  ) {
    return file.text();
  }

  if (
    lowerName.endsWith('.docx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const mammoth = await import('mammoth');
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value || '';
  }

  if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    const [pdfjs, workerUrlMod] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjs.getDocument({ data: bytes });
    const pdf = await loadingTask.promise;

    const pagesText: string[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const rows: Array<{ y: number; items: Array<{ x: number; text: string }> }> = [];

      for (const rawItem of content.items) {
        if (!('str' in rawItem) || !rawItem.str.trim()) continue;
        const x = Array.isArray(rawItem.transform) ? rawItem.transform[4] : 0;
        const y = Array.isArray(rawItem.transform) ? rawItem.transform[5] : 0;
        const existingRow = rows.find((r) => Math.abs(r.y - y) <= 4);
        if (existingRow) {
          existingRow.items.push({ x, text: rawItem.str });
        } else {
          rows.push({ y, items: [{ x, text: rawItem.str }] });
        }
      }

      rows.sort((a, b) => b.y - a.y);
      const lines = rows.map((r) =>
        r.items
          .sort((a, b) => a.x - b.x)
          .map((i) => i.text.trim())
          .join(' '),
      );
      pagesText.push(lines.join('\n'));
    }

    return pagesText.join('\n');
  }

  throw new Error(
    'Unsupported file type. Please upload a .pdf, .docx, or .txt/.csv file.',
  );
}

export function parseMedicationListText(
  rawText: string,
  existingMeds: Medication[],
): ParsedMedicationDraft[] {
  const existingNames = new Set(existingMeds.map((m) => normalizeMedName(m.name)));
  const seenInBatch = new Set<string>();

  const lines = rawText.split(/\r?\n/);
  const drafts: ParsedMedicationDraft[] = [];

  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    if (!line || line.length < 2) continue;
    if (/^[-_=*~|·.]+$/.test(line)) continue;
    if (NOISE_LINE_RE.test(line)) continue;

    const scheduleType: MedScheduleType = AS_NEEDED_RE.test(line)
      ? 'as_needed'
      : 'daily';

    const dosageMatch = line.match(DOSAGE_RE);
    let dosage = '';
    let name = '';
    let notes = '';

    if (dosageMatch && dosageMatch.index !== undefined) {
      dosage = dosageMatch[1].replace(/\s+/g, ' ').trim();
      const before = line.slice(0, dosageMatch.index);
      const after = line.slice(dosageMatch.index + dosageMatch[0].length);
      name = before
        .replace(/[\s\-–—,:;(|·]+$/, '')
        .replace(/^\s*[,:;|\-–—]+/, '')
        .trim();
      notes = after
        .replace(/^[\s\-–—,:;)|·]+/, '')
        .replace(/[)\s]+$/, '')
        .trim();
    } else {
      // Split on common delimiters ("Name - instructions" or "Name, instructions")
      const parts = line.split(/\s+(?:[-–—|·])\s+|\s*[,;]\s*/);
      name = (parts[0] ?? '').trim();
      notes = parts.slice(1).join(' · ').trim();
    }

    if (!name) {
      name = line;
    }

    // Drop trailing stray parentheses or punctuation in name
    name = name.replace(/^["']|["']$/g, '').replace(/[\s,:;]+$/, '').trim();
    if (name.length < 2 || name.length > 100) continue;

    const normName = normalizeMedName(name);
    if (seenInBatch.has(normName)) continue;
    seenInBatch.add(normName);

    const isDuplicate = existingNames.has(normName);

    drafts.push({
      id: makeId(),
      name,
      dosage,
      scheduleType,
      notes,
      selected: !isDuplicate,
      isDuplicate,
    });
  }

  return drafts;
}

export async function importSelectedMedications(
  drafts: ParsedMedicationDraft[],
): Promise<number> {
  const toAdd = drafts
    .filter((d) => d.selected && d.name.trim().length > 0)
    .map<Omit<Medication, 'id'>>((d) => ({
      name: d.name.trim(),
      dosage: d.dosage.trim(),
      scheduleType: d.scheduleType,
      active: true,
      notes: d.notes.trim() || undefined,
    }));

  if (toAdd.length === 0) return 0;
  await db.medications.bulkAdd(toAdd);
  return toAdd.length;
}
