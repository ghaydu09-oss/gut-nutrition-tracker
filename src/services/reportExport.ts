import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db } from '../db/database';
import { DEFAULT_GOALS } from '../db/helpers';
import { getDatesBetween, formatTime } from '../utils/dateUtils';
import { computeDailyFuelTargets } from '../utils/muscleFuel';
import {
  formatNutritionBadge,
  safeNum,
  sumMedLogNutrition,
} from '../utils/supplementNutrition';
import { getBristolInfo } from '../components/BristolIcons';

const DISCLAIMER =
  'For personal tracking and informational purposes only. Not medical advice.';

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function gatherRangeData(startDateStr: string, endDateStr: string) {
  const dates = getDatesBetween(startDateStr, endDateStr);
  const [foods, bowels, meds, medLogs, waters, weights, healthMetrics, bodyMeasurements, goalsRow] =
    await Promise.all([
      db.foodLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.bowelLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.medications.toArray(),
      db.medLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.waterLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.weightLogs.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.healthMetrics.where('dateStr').between(startDateStr, endDateStr, true, true).toArray(),
      db.bodyMeasurements.orderBy('dateStr').toArray(),
      db.userGoals.get('default'),
    ]);
  const goals = goalsRow ?? DEFAULT_GOALS;

  foods.sort((a, b) => a.timestamp - b.timestamp);
  bowels.sort((a, b) => a.timestamp - b.timestamp);
  medLogs.sort((a, b) => a.timestamp - b.timestamp);
  waters.sort((a, b) => a.timestamp - b.timestamp);
  weights.sort((a, b) => a.timestamp - b.timestamp);

  const daily = dates.map((dateStr) => {
    const dayFoods = foods.filter((f) => f.dateStr === dateStr);
    const dayWaters = waters.filter((w) => w.dateStr === dateStr);
    const dayBowels = bowels.filter((b) => b.dateStr === dateStr);
    const dayMeds = medLogs.filter((m) => m.dateStr === dateStr);
    const hm = healthMetrics.find((h) => h.dateStr === dateStr);
    const supp = sumMedLogNutrition(dayMeds);
    const foodFiber = round1(dayFoods.reduce((s, f) => s + safeNum(f.fiber), 0));
    const suppFiber = supp.fiber;

    return {
      dateStr,
      calories: Math.round(
        dayFoods.reduce((s, f) => s + safeNum(f.calories), 0) + supp.calories,
      ),
      carbs: round1(dayFoods.reduce((s, f) => s + safeNum(f.carbs), 0) + supp.carbs),
      foodFiber,
      suppFiber,
      fiber: round1(foodFiber + suppFiber),
      sugar: round1(dayFoods.reduce((s, f) => s + safeNum(f.sugar), 0) + supp.sugar),
      protein: round1(dayFoods.reduce((s, f) => s + safeNum(f.protein), 0)),
      fat: round1(dayFoods.reduce((s, f) => s + safeNum(f.fat), 0)),
      waterOz: round1(dayWaters.reduce((s, w) => s + safeNum(w.ounces), 0)),
      steps: hm?.steps ?? null,
      sleepHours: hm?.sleepHours ?? null,
      bmCount: dayBowels.length,
      bmTypes: dayBowels.map((b) => `T${b.bristolType}`).join(', ') || '—',
      medCount: dayMeds.length,
      hasLogs: dayFoods.length > 0 || dayWaters.length > 0 || dayBowels.length > 0 || dayMeds.length > 0,
    };
  });

  const stepValues = healthMetrics
    .map((h) => h.steps)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const sleepValues = healthMetrics
    .map((h) => h.sleepHours)
    .filter((v): v is number => typeof v === 'number' && v > 0);

  const activeDays = daily.filter((d) => d.hasLogs);
  const denom = Math.max(1, activeDays.length);
  const totalBms = bowels.length;
  const hardCount = bowels.filter((b) => b.bristolType <= 2).length;
  const idealCount = bowels.filter((b) => b.bristolType === 3 || b.bristolType === 4).length;
  const looseCount = bowels.filter((b) => b.bristolType >= 5).length;

  const latestWeight = weights.length > 0 ? weights[weights.length - 1].weightLbs : null;
  const firstWeight = weights.length >= 2 ? weights[0].weightLbs : null;
  const weightDelta =
    latestWeight !== null && firstWeight !== null
      ? round1(latestWeight - firstWeight)
      : null;

  const summary = {
    daysInRange: dates.length,
    daysTracked: activeDays.length,
    avgFoodFiber: round1(activeDays.reduce((s, d) => s + d.foodFiber, 0) / denom),
    avgSuppFiber: round1(activeDays.reduce((s, d) => s + d.suppFiber, 0) / denom),
    avgFiber: round1(activeDays.reduce((s, d) => s + d.fiber, 0) / denom),
    avgSugar: round1(activeDays.reduce((s, d) => s + d.sugar, 0) / denom),
    avgCarbs: round1(activeDays.reduce((s, d) => s + d.carbs, 0) / denom),
    avgCalories: Math.round(activeDays.reduce((s, d) => s + d.calories, 0) / denom),
    avgWater: round1(activeDays.reduce((s, d) => s + d.waterOz, 0) / denom),
    totalBms,
    pctHard: totalBms ? Math.round((hardCount / totalBms) * 100) : 0,
    pctIdeal: totalBms ? Math.round((idealCount / totalBms) * 100) : 0,
    pctLoose: totalBms ? Math.round((looseCount / totalBms) * 100) : 0,
    latestWeight,
    weightDelta,
    avgSteps: stepValues.length
      ? Math.round(stepValues.reduce((s, v) => s + v, 0) / stepValues.length)
      : null,
    avgSleepHours: sleepValues.length
      ? round1(sleepValues.reduce((s, v) => s + v, 0) / sleepValues.length)
      : null,
  };

  return {
    dates,
    foods,
    bowels,
    meds,
    medLogs,
    waters,
    weights,
    healthMetrics,
    bodyMeasurements,
    goals,
    daily,
    summary,
  };
}

export async function exportDoctorPdf(
  startDateStr: string,
  endDateStr: string,
): Promise<void> {
  const { daily, bowels, meds, summary, goals, healthMetrics, bodyMeasurements } =
    await gatherRangeData(startDateStr, endDateStr);

  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;

  // Title banner
  doc.setFillColor(15, 118, 110); // teal-700
  doc.rect(0, 0, pageWidth, 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('Gut & Nutrition Tracker — Doctor Summary', margin, 34);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Report Period: ${startDateStr} to ${endDateStr} (${summary.daysInRange} days, ${summary.daysTracked} tracked)  |  Generated: ${new Date().toLocaleDateString()}`,
    margin,
    54,
  );

  doc.setTextColor(15, 23, 42);
  let y = 98;

  // Summary Stats Table
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Summary Statistics', margin, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      [
        'Avg Daily Fiber',
        summary.avgSuppFiber > 0
          ? `${summary.avgFiber} g (${summary.avgFoodFiber}g food + ${summary.avgSuppFiber}g supp)`
          : `${summary.avgFiber} g`,
        'Total Bowel Movements',
        `${summary.totalBms}`,
      ],
      ['Avg Daily Sugar', `${summary.avgSugar} g`, 'Type 1–2 (Hard / Constipated)', `${summary.pctHard}%`],
      ['Avg Daily Carbs', `${summary.avgCarbs} g`, 'Type 3–4 (Ideal / Normal)', `${summary.pctIdeal}%`],
      ['Avg Daily Water', `${summary.avgWater} oz`, 'Type 5–7 (Loose / Diarrhea)', `${summary.pctLoose}%`],
      ['Avg Daily Calories', `${summary.avgCalories} kcal`, 'Days With Logs', `${summary.daysTracked} / ${summary.daysInRange}`],
      [
        'Latest Weight',
        summary.latestWeight !== null ? `${summary.latestWeight} lb` : '—',
        'Period Weight Change',
        summary.weightDelta !== null
          ? `${summary.weightDelta > 0 ? '+' : ''}${summary.weightDelta} lb`
          : '—',
      ],
      ...(summary.avgSteps !== null || summary.avgSleepHours !== null
        ? [
            [
              'Avg Daily Steps',
              summary.avgSteps !== null ? summary.avgSteps.toLocaleString() : '—',
              'Avg Nightly Sleep',
              summary.avgSleepHours !== null ? `${summary.avgSleepHours} h` : '—',
            ],
          ]
        : []),
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], fontSize: 9 },
    styles: { fontSize: 9, cellPadding: 5 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252] },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252] },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 100) + 22;

  // Training & Body Progress summary (included whenever workouts or measurements exist)
  const hasWorkoutOrMeasurements =
    bodyMeasurements.length > 0 ||
    healthMetrics.some(
      (h) => (h.workoutMinutes ?? 0) > 0 || (h.workoutCalories ?? 0) > 0,
    );
  if (hasWorkoutOrMeasurements) {
    if (y > pageHeight - 130) {
      doc.addPage();
      y = 48;
    }
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('Training & Body Progress', margin, y);
    y += 8;

    let workoutDays = 0;
    let totalWorkoutMin = 0;
    let workoutFuelHits = 0;
    let proteinHits = 0;
    let trackedCount = 0;
    for (const d of daily) {
      const hm = healthMetrics.find((h) => h.dateStr === d.dateStr);
      const targets = computeDailyFuelTargets(goals, hm);
      if (d.hasLogs) {
        trackedCount++;
        if (d.protein >= targets.proteinGoal) proteinHits++;
      }
      if (targets.workoutMinutes > 0 || targets.workoutCalories > 0) {
        workoutDays++;
        totalWorkoutMin += targets.workoutMinutes;
        if (d.calories >= targets.todayCalorieTarget) workoutFuelHits++;
      }
    }

    const fmtMeasureDelta = (
      key: 'hipsGlutesIn' | 'waistIn' | 'thighIn' | 'armIn' | 'chestShouldersIn',
    ) => {
      const list = bodyMeasurements.filter(
        (m) => typeof m[key] === 'number' && (m[key] as number) > 0,
      );
      if (!list.length) return '—';
      const first = list[0][key] as number;
      const last = list[list.length - 1][key] as number;
      const delta = round1(last - first);
      return list.length >= 2
        ? `${last}" (${delta >= 0 ? '+' : ''}${delta}")`
        : `${last}"`;
    };

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['Training / Fuel Metric', 'Result', 'Body Measurement', 'Latest (vs. Start)']],
      body: [
        [
          'Workouts Logged',
          `${workoutDays} (${totalWorkoutMin} min)`,
          'Hips / Glutes',
          fmtMeasureDelta('hipsGlutesIn'),
        ],
        [
          'Protein Floor Hit',
          `${proteinHits} / ${trackedCount} tracked days`,
          'Waist',
          fmtMeasureDelta('waistIn'),
        ],
        [
          'Workout Fuel Target Hit',
          `${workoutFuelHits} / ${workoutDays} workout days`,
          'Thigh / Arm / Chest',
          `${fmtMeasureDelta('thighIn')} | ${fmtMeasureDelta('armIn')} | ${fmtMeasureDelta('chestShouldersIn')}`,
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [5, 150, 105], fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 4.5 },
      columnStyles: {
        0: { fontStyle: 'bold', fillColor: [248, 250, 252] },
        2: { fontStyle: 'bold', fillColor: [248, 250, 252] },
      },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 80) + 22;
  }

  // Active Medications & Supplements
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Active Medications & Supplements', margin, y);
  y += 8;

  const activeMeds = meds.filter((m) => m.active);
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Name', 'Dosage', 'Schedule', 'Nutrition / Micros', 'Notes']],
    body: activeMeds.length
      ? activeMeds.map((m) => {
          const extras: string[] = [];
          if (m.isMultivitamin) extras.push('Multivitamin');
          const nBadge = formatNutritionBadge(m.nutritionPerDose);
          if (nBadge) extras.push(`${nBadge}/dose`);
          if (m.micronutrients?.length) extras.push(m.micronutrients.join(', '));
          return [
            m.name,
            m.dosage || '—',
            m.scheduleType === 'daily' ? 'Daily' : 'As Needed',
            extras.join(' | ') || '—',
            m.notes || '—',
          ];
        })
      : [['No active medications or supplements recorded', '', '', '', '']],
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 80) + 22;

  // Daily Nutrition & Water Totals
  if (y > pageHeight - 140) {
    doc.addPage();
    y = 48;
  }
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('3. Daily Nutrition, Water & BM Totals', margin, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Date', 'Fiber (g)', 'Sugar (g)', 'Carbs (g)', 'Cal', 'Water (oz)', 'BMs', 'Bristol']],
    body: daily.map((d) => [
      d.dateStr,
      d.suppFiber > 0 ? `${d.fiber} (${d.foodFiber}+${d.suppFiber}s)` : `${d.fiber}`,
      `${d.sugar}`,
      `${d.carbs}`,
      `${d.calories}`,
      `${d.waterOz}`,
      `${d.bmCount}`,
      d.bmTypes,
    ]),
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 120) + 22;

  // Chronological Bowel Movement Log
  if (y > pageHeight - 120) {
    doc.addPage();
    y = 48;
  }
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('4. Bowel Movement Log', margin, y);
  y += 8;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Date', 'Time', 'Bristol Type', 'Symptoms', 'Notes']],
    body: bowels.length
      ? bowels.map((b) => {
          const info = getBristolInfo(b.bristolType);
          return [
            b.dateStr,
            formatTime(b.timestamp),
            `Type ${b.bristolType} (${info.label})`,
            b.tags.length ? b.tags.join(', ') : '—',
            b.notes || '—',
          ];
        })
      : [['No bowel movements logged in this date range', '', '', '', '']],
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 4 },
    columnStyles: {
      3: { cellWidth: 120 },
      4: { cellWidth: 140 },
    },
  });

  // Disclaimer footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, pageHeight - 34, pageWidth - margin, pageHeight - 34);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(100, 116, 139);
    doc.text(DISCLAIMER, margin, pageHeight - 20);
    doc.setFont('helvetica', 'normal');
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 20, {
      align: 'right',
    });
  }

  doc.save(`gut-tracker-report-${startDateStr}-to-${endDateStr}.pdf`);
}

export async function exportCsvReport(
  startDateStr: string,
  endDateStr: string,
): Promise<void> {
  const { daily, foods, bowels, medLogs, waters, weights } = await gatherRangeData(
    startDateStr,
    endDateStr,
  );

  const lines: string[] = [];
  lines.push(
    [
      'record_type',
      'date',
      'time',
      'name_or_type',
      'calories',
      'carbs_g',
      'fiber_g',
      'sugar_g',
      'protein_g',
      'fat_g',
      'water_oz',
      'steps',
      'sleep_h',
      'bristol_type',
      'tags_or_dosage',
      'source_or_schedule',
      'notes',
    ].join(','),
  );

  for (const d of daily) {
    lines.push(
      [
        'DAILY_SUMMARY',
        d.dateStr,
        '',
        'Totals',
        d.calories,
        d.carbs,
        d.fiber,
        d.sugar,
        d.protein,
        d.fat,
        d.waterOz,
        d.steps ?? '',
        d.sleepHours ?? '',
        d.bmTypes,
        `BMs:${d.bmCount}`,
        `Meds:${d.medCount}`,
        '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const f of foods) {
    lines.push(
      [
        'FOOD',
        f.dateStr,
        formatTime(f.timestamp),
        f.name,
        f.calories,
        f.carbs,
        f.fiber,
        f.sugar,
        f.protein,
        f.fat,
        '',
        '',
        '',
        '',
        f.mealType,
        f.source,
        f.notes ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const b of bowels) {
    lines.push(
      [
        'BOWEL',
        b.dateStr,
        formatTime(b.timestamp),
        getBristolInfo(b.bristolType).label,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        b.bristolType,
        b.tags.join('; '),
        '',
        b.notes ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const m of medLogs) {
    const qty = safeNum(m.quantity) || 1;
    const snap = m.nutritionSnapshot;
    const microParts: string[] = [];
    if (m.isMultivitamin) microParts.push('Multivitamin');
    if (m.micronutrientsSnapshot?.length) {
      microParts.push(...m.micronutrientsSnapshot);
    }
    lines.push(
      [
        'MEDICATION',
        m.dateStr,
        formatTime(m.timestamp),
        qty > 1 ? `${m.medName} x${qty}` : m.medName,
        snap ? safeNum(snap.calories) : '',
        snap ? safeNum(snap.carbs) : '',
        snap ? safeNum(snap.fiber) : '',
        snap ? safeNum(snap.sugar) : '',
        '',
        '',
        '',
        '',
        '',
        '',
        m.dosage,
        `qty:${qty}`,
        microParts.join('; '),
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const w of waters) {
    lines.push(
      [
        'WATER',
        w.dateStr,
        formatTime(w.timestamp),
        'Water',
        '',
        '',
        '',
        '',
        '',
        '',
        w.ounces,
        '',
        '',
        '',
        '',
        w.source ?? '',
        '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  for (const wt of weights) {
    lines.push(
      [
        'WEIGHT',
        wt.dateStr,
        formatTime(wt.timestamp),
        `${wt.weightLbs} lb`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        wt.bodyFatPct ? `BF:${wt.bodyFatPct}%` : '',
        wt.source,
        wt.notes ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gut-tracker-data-${startDateStr}-to-${endDateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
