import Dexie, { type Table } from 'dexie';
import type {
  BodyMeasurement,
  BowelLog,
  FoodLog,
  HealthMetric,
  Medication,
  MedLog,
  SavedMeal,
  UserGoals,
  WaterLog,
  WeightLog,
} from './types';

export class GutTrackerDB extends Dexie {
  foodLogs!: Table<FoodLog, number>;
  savedMeals!: Table<SavedMeal, number>;
  bowelLogs!: Table<BowelLog, number>;
  medications!: Table<Medication, number>;
  medLogs!: Table<MedLog, number>;
  waterLogs!: Table<WaterLog, number>;
  weightLogs!: Table<WeightLog, number>;
  healthMetrics!: Table<HealthMetric, number>;
  bodyMeasurements!: Table<BodyMeasurement, number>;
  userGoals!: Table<UserGoals, string>;

  constructor() {
    super('GutTrackerDB');
    // Keep photoThumb, notes, and tags unindexed to prevent Safari IndexedDB bloat.
    this.version(1).stores({
      foodLogs: '++id, timestamp, dateStr, name, mealType, source',
      savedMeals: '++id, name',
      bowelLogs: '++id, timestamp, dateStr, bristolType',
      medications: '++id, name, scheduleType, active',
      medLogs: '++id, medId, timestamp, dateStr',
      waterLogs: '++id, timestamp, dateStr',
      userGoals: 'key',
    });

    this.version(2).stores({
      foodLogs: '++id, timestamp, dateStr, name, mealType, source',
      savedMeals: '++id, name',
      bowelLogs: '++id, timestamp, dateStr, bristolType',
      medications: '++id, name, scheduleType, active',
      medLogs: '++id, medId, timestamp, dateStr',
      waterLogs: '++id, timestamp, dateStr',
      weightLogs: '++id, timestamp, dateStr, source',
      userGoals: 'key',
    });

    this.version(3).stores({
      foodLogs: '++id, timestamp, dateStr, name, mealType, source',
      savedMeals: '++id, name',
      bowelLogs: '++id, timestamp, dateStr, bristolType',
      medications: '++id, name, scheduleType, active',
      medLogs: '++id, medId, timestamp, dateStr',
      waterLogs: '++id, timestamp, dateStr',
      weightLogs: '++id, timestamp, dateStr, source',
      healthMetrics: '++id, &dateStr',
      userGoals: 'key',
    });

    this.version(4).stores({
      foodLogs: '++id, timestamp, dateStr, name, mealType, source',
      savedMeals: '++id, name',
      bowelLogs: '++id, timestamp, dateStr, bristolType',
      medications: '++id, name, scheduleType, active',
      medLogs: '++id, medId, timestamp, dateStr',
      waterLogs: '++id, timestamp, dateStr',
      weightLogs: '++id, timestamp, dateStr, source',
      healthMetrics: '++id, &dateStr',
      bodyMeasurements: '++id, dateStr',
      userGoals: 'key',
    });
  }
}

export const db = new GutTrackerDB();
