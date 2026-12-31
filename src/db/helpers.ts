import { db } from './database';
import type {
  BackupPayload,
  BodyMeasurement,
  BowelLog,
  BristolType,
  FoodLog,
  HealthMetric,
  MealType,
  MedLog,
  SavedMeal,
  UserGoals,
  WaterLog,
  WeightLog,
} from './types';
import { getLocalDateStr, shiftDateStr, timestampForDateStr } from '../utils/dateUtils';

export const DEFAULT_GOALS: UserGoals = {
  key: 'default',
  fiberGoal: 25,
  sugarLimit: 30,
  carbsGoal: 150,
  waterGoal: 64,
  weightUnit: 'lb',
  goalMode: 'gut_maintain',
  baseCalories: 1800,
  dailySurplusKcal: 250,
  proteinGoal: 115,
  fatGoal: 55,
  baseCarbs: 200,
  workoutEatBackPct: 100,
};

export async function ensureDefaultGoals(): Promise<UserGoals> {
  const existing = await db.userGoals.get('default');
  if (existing) return existing;
  await db.userGoals.put(DEFAULT_GOALS);
  return DEFAULT_GOALS;
}

export async function exportBackupJson(): Promise<BackupPayload> {
  const [
    foodLogs,
    savedMeals,
    bowelLogs,
    medications,
    medLogs,
    waterLogs,
    weightLogs,
    healthMetrics,
    bodyMeasurements,
    userGoals,
  ] = await Promise.all([
    db.foodLogs.toArray(),
    db.savedMeals.toArray(),
    db.bowelLogs.toArray(),
    db.medications.toArray(),
    db.medLogs.toArray(),
    db.waterLogs.toArray(),
    db.weightLogs.toArray(),
    db.healthMetrics.toArray(),
    db.bodyMeasurements.toArray(),
    db.userGoals.toArray(),
  ]);

  return {
    app: 'GutTracker',
    version: 4,
    exportedAt: new Date().toISOString(),
    data: {
      foodLogs,
      savedMeals,
      bowelLogs,
      medications,
      medLogs,
      waterLogs,
      weightLogs,
      healthMetrics,
      bodyMeasurements,
      userGoals,
    },
  };
}

export async function importBackupJson(payload: BackupPayload): Promise<void> {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !payload.data ||
    !Array.isArray(payload.data.foodLogs) ||
    !Array.isArray(payload.data.bowelLogs) ||
    !Array.isArray(payload.data.medications) ||
    !Array.isArray(payload.data.waterLogs)
  ) {
    throw new Error('Invalid backup file format. Expected a GutTracker JSON export.');
  }

  await db.transaction(
    'rw',
    [
      db.foodLogs,
      db.savedMeals,
      db.bowelLogs,
      db.medications,
      db.medLogs,
      db.waterLogs,
      db.weightLogs,
      db.healthMetrics,
      db.bodyMeasurements,
      db.userGoals,
    ],
    async () => {
      await Promise.all([
        db.foodLogs.clear(),
        db.savedMeals.clear(),
        db.bowelLogs.clear(),
        db.medications.clear(),
        db.medLogs.clear(),
        db.waterLogs.clear(),
        db.weightLogs.clear(),
        db.healthMetrics.clear(),
        db.bodyMeasurements.clear(),
        db.userGoals.clear(),
      ]);

      if (payload.data.foodLogs.length) {
        await db.foodLogs.bulkPut(payload.data.foodLogs);
      }
      if (Array.isArray(payload.data.savedMeals) && payload.data.savedMeals.length) {
        await db.savedMeals.bulkPut(payload.data.savedMeals);
      }
      if (payload.data.bowelLogs.length) {
        await db.bowelLogs.bulkPut(payload.data.bowelLogs);
      }
      if (payload.data.medications.length) {
        await db.medications.bulkPut(payload.data.medications);
      }
      if (Array.isArray(payload.data.medLogs) && payload.data.medLogs.length) {
        await db.medLogs.bulkPut(payload.data.medLogs);
      }
      if (payload.data.waterLogs.length) {
        await db.waterLogs.bulkPut(payload.data.waterLogs);
      }
      if (Array.isArray(payload.data.weightLogs) && payload.data.weightLogs.length) {
        await db.weightLogs.bulkPut(payload.data.weightLogs);
      }
      if (Array.isArray(payload.data.healthMetrics) && payload.data.healthMetrics.length) {
        await db.healthMetrics.bulkPut(payload.data.healthMetrics);
      }
      if (Array.isArray(payload.data.bodyMeasurements) && payload.data.bodyMeasurements.length) {
        await db.bodyMeasurements.bulkPut(payload.data.bodyMeasurements);
      }
      if (Array.isArray(payload.data.userGoals) && payload.data.userGoals.length) {
        await db.userGoals.bulkPut(payload.data.userGoals);
      } else {
        await db.userGoals.put(DEFAULT_GOALS);
      }
    },
  );
}

export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.foodLogs,
      db.savedMeals,
      db.bowelLogs,
      db.medications,
      db.medLogs,
      db.waterLogs,
      db.weightLogs,
      db.healthMetrics,
      db.bodyMeasurements,
      db.userGoals,
    ],
    async () => {
      await Promise.all([
        db.foodLogs.clear(),
        db.savedMeals.clear(),
        db.bowelLogs.clear(),
        db.medications.clear(),
        db.medLogs.clear(),
        db.waterLogs.clear(),
        db.weightLogs.clear(),
        db.healthMetrics.clear(),
        db.bodyMeasurements.clear(),
        db.userGoals.clear(),
      ]);
      await db.userGoals.put(DEFAULT_GOALS);
    },
  );
}

export async function loadSampleData(): Promise<void> {
  await clearAllData();
  const today = getLocalDateStr();

  const savedMeals: SavedMeal[] = [
    {
      name: 'Oatmeal w/ Chia & Blueberries',
      calories: 320,
      carbs: 48,
      fiber: 11,
      sugar: 9,
      protein: 10,
      fat: 9,
    },
    {
      name: 'Grilled Chicken Lentil Bowl',
      calories: 490,
      carbs: 42,
      fiber: 12,
      sugar: 4,
      protein: 42,
      fat: 14,
    },
    {
      name: 'Greek Yogurt & Flaxseed',
      calories: 210,
      carbs: 14,
      fiber: 4,
      sugar: 7,
      protein: 20,
      fat: 8,
    },
    {
      name: 'Salmon, Quinoa & Broccoli',
      calories: 560,
      carbs: 38,
      fiber: 8,
      sugar: 3,
      protein: 40,
      fat: 26,
    },
    {
      name: 'Apple & Almond Butter',
      calories: 260,
      carbs: 28,
      fiber: 6,
      sugar: 19,
      protein: 6,
      fat: 15,
    },
  ];

  await db.savedMeals.bulkAdd(savedMeals);

  const magId = await db.medications.add({
    name: 'Magnesium Glycinate',
    dosage: '400mg',
    scheduleType: 'daily',
    active: true,
    notes: 'Take in the evening with water',
    micronutrients: ['Magnesium 400mg'],
  });
  const fiberId = await db.medications.add({
    name: 'Psyllium Husk Fiber',
    dosage: '5g',
    scheduleType: 'daily',
    active: true,
    notes: 'Mix in at least 12 oz water',
    nutritionPerDose: { fiber: 4, sugar: 0, carbs: 5, calories: 20 },
  });
  const probId = await db.medications.add({
    name: 'Daily Probiotic',
    dosage: '1 cap',
    scheduleType: 'daily',
    active: true,
    notes: 'Morning with breakfast',
    micronutrients: ['Probiotic'],
  });
  const miralaxId = await db.medications.add({
    name: 'Miralax',
    dosage: '17g',
    scheduleType: 'as_needed',
    active: true,
    notes: 'Dissolve in 8 oz drink if constipated',
  });
  await db.medications.add({
    name: 'Docusate Sodium',
    dosage: '100mg',
    scheduleType: 'as_needed',
    active: true,
    notes: 'Stool softener as needed',
  });

  // 14-day pattern showing low fiber/water early -> hard BMs -> remedy -> improved ideal BMs
  const dayProfiles: Array<{
    fiberScale: number;
    waterOz: number[];
    sugarAdd: number;
    takeMiralax?: boolean;
    missedDaily?: boolean;
    bms: Array<{ hour: number; minute: number; type: BristolType; tags: string[]; notes?: string }>;
  }> = [
    // day -13 (low fiber, low water)
    { fiberScale: 0.45, waterOz: [8, 12, 8, 8], sugarAdd: 18, bms: [{ hour: 8, minute: 30, type: 2, tags: ['Straining'], notes: 'Dry and firm' }] },
    // day -12 (low fiber, low water, missed daily)
    { fiberScale: 0.4, waterOz: [8, 12, 12], sugarAdd: 22, missedDaily: true, bms: [] },
    // day -11 (constipated, took Miralax)
    { fiberScale: 0.55, waterOz: [12, 12, 12, 8], sugarAdd: 14, takeMiralax: true, bms: [{ hour: 19, minute: 15, type: 1, tags: ['Straining', 'Incomplete', 'Bloating'], notes: 'Needed Miralax after 2 days' }] },
    // day -10 (hydration improves)
    { fiberScale: 0.85, waterOz: [16, 12, 16, 12, 8], sugarAdd: 8, bms: [{ hour: 9, minute: 10, type: 3, tags: ['Easy / Complete'], notes: 'Much easier after hydration' }] },
    // day -9 (good fiber & water)
    { fiberScale: 1.0, waterOz: [16, 16, 16, 12, 12], sugarAdd: 4, bms: [{ hour: 7, minute: 45, type: 4, tags: ['Easy / Complete'] }] },
    // day -8 (good fiber & water)
    { fiberScale: 1.05, waterOz: [16, 12, 16, 12, 12], sugarAdd: 2, bms: [{ hour: 8, minute: 5, type: 4, tags: ['Easy / Complete'] }] },
    // day -7 (higher sugar day)
    { fiberScale: 0.75, waterOz: [12, 12, 12, 12], sugarAdd: 26, bms: [{ hour: 14, minute: 20, type: 5, tags: ['Gas', 'Bloating'], notes: 'After sugary lunch' }] },
    // day -6 (slightly loose morning, settles)
    { fiberScale: 0.7, waterOz: [16, 12, 12, 12], sugarAdd: 10, bms: [{ hour: 7, minute: 20, type: 6, tags: ['Gas', 'Abdominal Pain'] }] },
    // day -5 (low fiber travel day)
    { fiberScale: 0.5, waterOz: [8, 12, 12, 8], sugarAdd: 16, missedDaily: true, bms: [] },
    // day -4 (hard BM, increases fiber & water)
    { fiberScale: 0.9, waterOz: [16, 16, 12, 12, 8], sugarAdd: 6, takeMiralax: true, bms: [{ hour: 17, minute: 40, type: 2, tags: ['Straining', 'Incomplete'] }] },
    // day -3 (steady fiber & water)
    { fiberScale: 1.0, waterOz: [16, 16, 16, 12, 12], sugarAdd: 4, bms: [{ hour: 8, minute: 15, type: 3, tags: ['Easy / Complete'] }] },
    // day -2 (great day)
    { fiberScale: 1.1, waterOz: [16, 16, 16, 16, 8], sugarAdd: 0, bms: [{ hour: 7, minute: 55, type: 4, tags: ['Easy / Complete'] }] },
    // day -1 (great day)
    { fiberScale: 1.0, waterOz: [16, 16, 12, 12, 12], sugarAdd: 3, bms: [{ hour: 8, minute: 10, type: 4, tags: ['Easy / Complete'] }] },
    // day 0 (today)
    { fiberScale: 0.95, waterOz: [16, 12, 16], sugarAdd: 2, bms: [{ hour: 7, minute: 50, type: 4, tags: ['Easy / Complete'], notes: 'Feeling great today' }] },
  ];

  const foodRows: FoodLog[] = [];
  const waterRows: WaterLog[] = [];
  const bowelRows: BowelLog[] = [];
  const medRows: MedLog[] = [];

  const mealTemplates: Array<{ mealType: MealType; hour: number; minute: number; name: string; cal: number; c: number; f: number; s: number; p: number; fat: number; source: FoodLog['source'] }> = [
    { mealType: 'Breakfast', hour: 8, minute: 0, name: 'Oatmeal w/ Chia & Blueberries', cal: 320, c: 48, f: 11, s: 9, p: 10, fat: 9, source: 'favorite' },
    { mealType: 'Lunch', hour: 12, minute: 30, name: 'Grilled Chicken Lentil Bowl', cal: 490, c: 42, f: 12, s: 4, p: 42, fat: 14, source: 'ai_photo' },
    { mealType: 'Snack', hour: 15, minute: 30, name: 'Greek Yogurt & Flaxseed', cal: 210, c: 14, f: 4, s: 7, p: 20, fat: 8, source: 'barcode' },
    { mealType: 'Dinner', hour: 18, minute: 45, name: 'Salmon, Quinoa & Broccoli', cal: 560, c: 38, f: 8, s: 3, p: 40, fat: 26, source: 'manual' },
  ];

  for (let idx = 0; idx < dayProfiles.length; idx++) {
    const offset = idx - (dayProfiles.length - 1);
    const dateStr = shiftDateStr(today, offset);
    const profile = dayProfiles[idx];
    const isToday = offset === 0;

    // Meals
    const mealsToAdd = isToday ? mealTemplates.slice(0, 2) : mealTemplates;
    mealsToAdd.forEach((m, mIdx) => {
      const f = Math.round(m.f * profile.fiberScale * 10) / 10;
      const s = mIdx === 1 ? m.s + profile.sugarAdd : m.s;
      foodRows.push({
        dateStr,
        timestamp: timestampForDateStr(dateStr, m.hour, m.minute),
        name: m.name,
        mealType: m.mealType,
        source: m.source,
        calories: Math.round(m.cal + (mIdx === 1 ? profile.sugarAdd * 4 : 0)),
        carbs: Math.round(m.c + (mIdx === 1 ? profile.sugarAdd : 0)),
        fiber: f,
        sugar: s,
        protein: m.p,
        fat: m.fat,
      });
    });

    // Water logs
    profile.waterOz.forEach((oz, wIdx) => {
      waterRows.push({
        dateStr,
        timestamp: timestampForDateStr(dateStr, 8 + wIdx * 2, 15),
        ounces: oz,
      });
    });

    // Med logs
    if (!profile.missedDaily) {
      medRows.push({
        medId: probId,
        medName: 'Daily Probiotic',
        dosage: '1 cap',
        dateStr,
        timestamp: timestampForDateStr(dateStr, 8, 5),
        quantity: 1,
        micronutrientsSnapshot: ['Probiotic'],
      });
      medRows.push({
        medId: fiberId,
        medName: 'Psyllium Husk Fiber',
        dosage: '5g',
        dateStr,
        timestamp: timestampForDateStr(dateStr, 12, 15),
        quantity: 1,
        nutritionSnapshot: { fiber: 4, sugar: 0, carbs: 5, calories: 20 },
      });
      if (!isToday) {
        medRows.push({
          medId: magId,
          medName: 'Magnesium Glycinate',
          dosage: '400mg',
          dateStr,
          timestamp: timestampForDateStr(dateStr, 21, 0),
          quantity: 1,
          micronutrientsSnapshot: ['Magnesium 400mg'],
        });
      }
    }
    if (profile.takeMiralax) {
      medRows.push({
        medId: miralaxId,
        medName: 'Miralax',
        dosage: '17g',
        dateStr,
        timestamp: timestampForDateStr(dateStr, 19, 30),
      });
    }

    // Bowel logs
    for (const bm of profile.bms) {
      bowelRows.push({
        dateStr,
        timestamp: timestampForDateStr(dateStr, bm.hour, bm.minute),
        bristolType: bm.type,
        tags: bm.tags,
        notes: bm.notes,
      });
    }
  }

  await db.foodLogs.bulkAdd(foodRows);
  await db.waterLogs.bulkAdd(waterRows);
  await db.bowelLogs.bulkAdd(bowelRows);
  await db.medLogs.bulkAdd(medRows);

  // 14 days of realistic morning weights (Renpho CSV sample)
  const sampleWeights = [
    152.6, 152.8, 153.1, 152.5, 152.0, 151.7, 151.9,
    152.2, 152.0, 151.6, 151.2, 150.9, 150.8, 150.5,
  ];
  const weightRows: WeightLog[] = sampleWeights.map((w, idx) => {
    const offset = idx - (sampleWeights.length - 1);
    const dateStr = shiftDateStr(today, offset);
    return {
      dateStr,
      timestamp: timestampForDateStr(dateStr, 7, 10),
      weightLbs: w,
      bodyFatPct: Math.round((28.4 - idx * 0.05) * 10) / 10,
      source: 'renpho_csv',
    };
  });
  await db.weightLogs.bulkAdd(weightRows);

  // 14 days of Apple Health steps & sleep (lower steps/sleep on constipated days)
  const sampleSteps = [
    4120, 3850, 4490, 7210, 8640, 9120, 6830,
    6450, 3920, 7540, 8280, 9450, 8710, 7420,
  ];
  const sampleSleep = [
    5.8, 5.5, 6.1, 7.2, 7.8, 7.6, 6.8,
    6.4, 5.9, 7.1, 7.5, 8.0, 7.4, 7.2,
  ];
  const sampleWorkouts: Record<number, { type: string; minutes: number; kcal: number }> = {
    1: { type: 'Cross Training', minutes: 45, kcal: 360 },
    3: { type: 'Functional Strength Training', minutes: 50, kcal: 310 },
    5: { type: 'HIIT', minutes: 40, kcal: 390 },
    8: { type: 'Traditional Strength Training', minutes: 45, kcal: 280 },
    10: { type: 'Cross Training', minutes: 50, kcal: 410 },
    13: { type: 'HIIT', minutes: 45, kcal: 380 },
  };
  const healthRows: HealthMetric[] = sampleSteps.map((steps, idx) => {
    const offset = idx - (sampleSteps.length - 1);
    const dateStr = shiftDateStr(today, offset);
    const wo = sampleWorkouts[idx];
    return {
      dateStr,
      steps,
      sleepHours: sampleSleep[idx],
      weightLbs: sampleWeights[idx],
      ...(wo
        ? {
            workoutType: wo.type,
            workoutMinutes: wo.minutes,
            workoutCalories: wo.kcal,
          }
        : {}),
      source: 'shortcut',
      updatedAt: Date.now(),
    };
  });
  await db.healthMetrics.bulkPut(healthRows);

  // Sample body measurements (baseline -> midpoint -> latest)
  const sampleMeasurements: BodyMeasurement[] = [
    {
      dateStr: shiftDateStr(today, -13),
      weightLbs: sampleWeights[0],
      waistIn: 27.5,
      hipsGlutesIn: 37.25,
      thighIn: 21.5,
      armIn: 11.0,
      chestShouldersIn: 34.5,
      notes: 'Starting baseline',
      timestamp: timestampForDateStr(shiftDateStr(today, -13), 7, 20),
    },
    {
      dateStr: shiftDateStr(today, -6),
      weightLbs: sampleWeights[7],
      waistIn: 27.5,
      hipsGlutesIn: 37.5,
      thighIn: 21.75,
      armIn: 11.1,
      chestShouldersIn: 34.75,
      timestamp: timestampForDateStr(shiftDateStr(today, -6), 7, 20),
    },
    {
      dateStr: today,
      weightLbs: sampleWeights[13],
      waistIn: 27.4,
      hipsGlutesIn: 38.0,
      thighIn: 22.0,
      armIn: 11.25,
      chestShouldersIn: 35.0,
      notes: 'Feeling stronger on squats',
      timestamp: timestampForDateStr(today, 7, 20),
    },
  ];
  await db.bodyMeasurements.bulkAdd(sampleMeasurements);
}
