import type { GoalMode, HealthMetric, UserGoals } from '../db/types';
import { safeNum } from './supplementNutrition';

export interface ResolvedMuscleGoals {
  goalMode: GoalMode;
  baseCalories: number;
  dailySurplusKcal: number;
  proteinGoal: number;
  fatGoal: number;
  baseCarbs: number;
  workoutEatBackPct: number;
}

export interface DailyFuelTargets extends ResolvedMuscleGoals {
  isMuscleMode: boolean;
  workoutCalories: number;
  workoutMinutes: number;
  workoutType: string | null;
  workoutBonusKcal: number;
  workoutBonusCarbs: number;
  todayCalorieTarget: number;
  todayCarbTarget: number;
}

export function resolveMuscleGoals(goals: UserGoals): ResolvedMuscleGoals {
  const eatBackRaw = safeNum(goals.workoutEatBackPct) || 100;
  return {
    goalMode: goals.goalMode === 'muscle_gain' ? 'muscle_gain' : 'gut_maintain',
    baseCalories: Math.max(800, Math.round(safeNum(goals.baseCalories) || 1800)),
    dailySurplusKcal: Math.max(0, Math.round(goals.dailySurplusKcal ?? 250)),
    proteinGoal: Math.max(20, Math.round(safeNum(goals.proteinGoal) || 115)),
    fatGoal: Math.max(15, Math.round(safeNum(goals.fatGoal) || 55)),
    baseCarbs: Math.max(20, Math.round(safeNum(goals.baseCarbs) || 200)),
    workoutEatBackPct: Math.min(100, Math.max(50, Math.round(eatBackRaw))),
  };
}

export function computeDailyFuelTargets(
  goals: UserGoals,
  healthMetric?: HealthMetric | null,
): DailyFuelTargets {
  const resolved = resolveMuscleGoals(goals);
  const workoutCalories = Math.max(0, Math.round(safeNum(healthMetric?.workoutCalories)));
  const workoutMinutes = Math.max(0, Math.round(safeNum(healthMetric?.workoutMinutes)));
  const workoutType = healthMetric?.workoutType?.trim() || null;
  const workoutBonusKcal = Math.round(
    workoutCalories * (resolved.workoutEatBackPct / 100),
  );
  const workoutBonusCarbs = Math.round(workoutBonusKcal / 4);
  const todayCalorieTarget =
    resolved.baseCalories + resolved.dailySurplusKcal + workoutBonusKcal;
  const todayCarbTarget = resolved.baseCarbs + workoutBonusCarbs;

  return {
    ...resolved,
    isMuscleMode: resolved.goalMode === 'muscle_gain',
    workoutCalories,
    workoutMinutes,
    workoutType,
    workoutBonusKcal,
    workoutBonusCarbs,
    todayCalorieTarget,
    todayCarbTarget,
  };
}

export function formatProteinPacing(
  consumedProtein: number,
  proteinGoal: number,
): string {
  const remaining = Math.round(proteinGoal - consumedProtein);
  if (remaining <= 0) {
    return 'Protein floor hit!';
  }
  if (remaining <= 15) {
    return `${remaining}g left — a quick snack or Greek yogurt`;
  }
  if (remaining <= 32) {
    return `${remaining}g left today — ~1 meal or protein shake`;
  }
  if (remaining <= 60) {
    return `${remaining}g left today — ~2 meals or 1 meal + shake`;
  }
  const meals = Math.max(2, Math.ceil(remaining / 28));
  return `${remaining}g left today — ~${meals} protein-forward meals`;
}
