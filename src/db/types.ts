export type FoodSource = 'manual' | 'barcode' | 'ocr' | 'ai_photo' | 'favorite' | 'search';

export type MealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack';

export type BristolType = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type MedScheduleType = 'daily' | 'as_needed';

export type WeightSource = 'manual' | 'apple_health' | 'renpho_csv' | 'shortcut';

export type WeightUnit = 'lb' | 'kg';

export type GoalMode = 'gut_maintain' | 'muscle_gain';

export type HealthMetricSource = 'shortcut' | 'xml_export' | 'manual';

export interface HealthMetric {
  id?: number;
  dateStr: string;
  waterOz?: number;
  steps?: number;
  sleepHours?: number;
  weightLbs?: number;
  workoutMinutes?: number;
  workoutCalories?: number;
  workoutType?: string;
  source: HealthMetricSource;
  updatedAt: number;
}

export interface BodyMeasurement {
  id?: number;
  dateStr: string;
  weightLbs?: number;
  waistIn?: number;
  hipsGlutesIn?: number;
  thighIn?: number;
  armIn?: number;
  chestShouldersIn?: number;
  notes?: string;
  timestamp: number;
}

export interface MacroTotals {
  calories: number;
  carbs: number;
  fiber: number;
  sugar: number;
  protein: number;
  fat: number;
}

export interface FoodLog extends MacroTotals {
  id?: number;
  timestamp: number;
  dateStr: string;
  name: string;
  mealType: MealType;
  source: FoodSource;
  photoThumb?: string;
  notes?: string;
}

export interface SavedMeal extends MacroTotals {
  id?: number;
  name: string;
}

export interface BowelLog {
  id?: number;
  timestamp: number;
  dateStr: string;
  bristolType: BristolType;
  tags: string[];
  notes?: string;
}

export interface SupplementNutrition {
  fiber: number;
  sugar: number;
  carbs: number;
  calories: number;
}

export interface Medication {
  id?: number;
  name: string;
  dosage: string;
  scheduleType: MedScheduleType;
  active: boolean;
  notes?: string;
  nutritionPerDose?: SupplementNutrition;
  isMultivitamin?: boolean;
  micronutrients?: string[];
}

export interface MedLog {
  id?: number;
  medId: number;
  medName: string;
  dosage: string;
  timestamp: number;
  dateStr: string;
  quantity?: number;
  nutritionSnapshot?: SupplementNutrition;
  isMultivitamin?: boolean;
  micronutrientsSnapshot?: string[];
}

export interface WaterLog {
  id?: number;
  timestamp: number;
  dateStr: string;
  ounces: number;
  source?: 'manual' | 'apple_health';
}

export interface WeightLog {
  id?: number;
  timestamp: number;
  dateStr: string;
  weightLbs: number;
  bodyFatPct?: number;
  source: WeightSource;
  notes?: string;
}

export interface UserGoals {
  key: string;
  fiberGoal: number;
  sugarLimit: number;
  carbsGoal: number;
  waterGoal: number;
  weightUnit?: WeightUnit;
  goalMode?: GoalMode;
  baseCalories?: number;
  dailySurplusKcal?: number;
  proteinGoal?: number;
  fatGoal?: number;
  baseCarbs?: number;
  workoutEatBackPct?: number;
}

export interface AiMealItem extends MacroTotals {
  name: string;
  portion: string;
}

export interface AiMealEstimate {
  mealName: string;
  items: AiMealItem[];
  totals: MacroTotals;
  confidence: string;
  notes: string;
}

export interface BackupPayload {
  app: 'GutTracker';
  version: 1 | 2 | 3 | 4;
  exportedAt: string;
  data: {
    foodLogs: FoodLog[];
    savedMeals: SavedMeal[];
    bowelLogs: BowelLog[];
    medications: Medication[];
    medLogs: MedLog[];
    waterLogs: WaterLog[];
    weightLogs?: WeightLog[];
    healthMetrics?: HealthMetric[];
    bodyMeasurements?: BodyMeasurement[];
    userGoals: UserGoals[];
  };
}

export interface DraftFoodReview {
  existingId?: number;
  name: string;
  mealType: MealType;
  source: FoodSource;
  timestamp: number;
  baseMacros: MacroTotals;
  servings: number;
  photoThumb?: string;
  notes: string;
  aiItems?: AiMealItem[];
  aiConfidence?: string;
  ocrRawText?: string;
  servingLabel?: string;
}
