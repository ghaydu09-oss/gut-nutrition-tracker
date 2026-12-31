import type { BowelLog, FoodLog, UserGoals, WaterLog } from '../db/types';

export interface SymptomOption {
  id: string;
  label: string;
  description: string;
}

export const SYMPTOM_OPTIONS: SymptomOption[] = [
  {
    id: 'constipation',
    label: 'Hard or infrequent stools',
    description: 'Type 1–2 or skipping days',
  },
  {
    id: 'loose_stools',
    label: 'Loose or urgent stools',
    description: 'Type 5–7 or frequent trips',
  },
  {
    id: 'bloating',
    label: 'Bloating or fullness',
    description: 'Tightness or swelling after meals',
  },
  {
    id: 'gas',
    label: 'Excess gas',
    description: 'More wind or bubbling than usual',
  },
  {
    id: 'cramping',
    label: 'Mild cramping / discomfort',
    description: 'Achy or spasms before/after BMs',
  },
  {
    id: 'incomplete',
    label: 'Incomplete emptying / straining',
    description: 'Feeling not fully finished',
  },
  {
    id: 'reflux',
    label: 'Heartburn / acid reflux',
    description: 'Burning or sour taste after eating',
  },
  {
    id: 'nausea',
    label: 'Mild nausea / unsettled stomach',
    description: 'Queasy or low appetite',
  },
];

export const RED_FLAG_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'blood', label: 'Blood in stool or black/tarry stools' },
  { id: 'severe_pain', label: 'Severe, sharp, or worsening abdominal pain' },
  { id: 'fever', label: 'Fever or chills' },
  { id: 'weight_loss', label: 'Unexplained rapid weight loss' },
  { id: 'vomiting', label: 'Persistent vomiting or unable to keep fluids down' },
  { id: 'duration', label: 'New symptoms lasting longer than 2 weeks' },
];

export interface GutInsight {
  id: string;
  severity: 'good' | 'info' | 'attention';
  title: string;
  summary: string;
  actions: string[];
}

export interface LogAnalysisContext {
  avgFiber: number;
  fiberGoal: number;
  avgWater: number;
  waterGoal: number;
  avgSugar: number;
  sugarLimit: number;
  daysTracked: number;
}

export function compute7DayContext(params: {
  foods: FoodLog[];
  waters: WaterLog[];
  goals: UserGoals;
}): LogAnalysisContext {
  const { foods, waters, goals } = params;
  const activeDates = new Set<string>();
  foods.forEach((f) => activeDates.add(f.dateStr));
  waters.forEach((w) => activeDates.add(w.dateStr));
  const daysTracked = activeDates.size;
  const denom = Math.max(1, daysTracked);

  const totalFiber = foods.reduce((s, f) => s + f.fiber, 0);
  const totalSugar = foods.reduce((s, f) => s + f.sugar, 0);
  const totalWater = waters.reduce((s, w) => s + w.ounces, 0);

  return {
    avgFiber: Math.round((totalFiber / denom) * 10) / 10,
    fiberGoal: goals.fiberGoal,
    avgWater: Math.round((totalWater / denom) * 10) / 10,
    waterGoal: goals.waterGoal,
    avgSugar: Math.round((totalSugar / denom) * 10) / 10,
    sugarLimit: goals.sugarLimit,
    daysTracked,
  };
}

export function analyzeRecentLogs(params: {
  foods: FoodLog[];
  waters: WaterLog[];
  bowels: BowelLog[];
  goals: UserGoals;
  lastBmTimestamp?: number;
}): { context: LogAnalysisContext; insights: GutInsight[] } {
  const context = compute7DayContext(params);
  const { bowels, lastBmTimestamp } = params;
  const insights: GutInsight[] = [];

  if (lastBmTimestamp) {
    const hoursSince = (Date.now() - lastBmTimestamp) / 3600000;
    if (hoursSince >= 48) {
      const days = Math.floor(hoursSince / 24);
      insights.push({
        id: 'bm-gap',
        severity: 'attention',
        title: `No bowel movement logged in ${days}+ days`,
        summary: `It has been ${Math.round(hoursSince)} hours since your last logged BM.`,
        actions: [
          'Sip warm water or herbal tea (peppermint or ginger) in the morning.',
          'Take a gentle 10–15 minute walk after meals to stimulate gut motility.',
          'Pair fiber with plenty of fluids — avoid piling on dry fiber supplements alone.',
        ],
      });
    }
  }

  if (bowels.length >= 2) {
    const hardCount = bowels.filter((b) => b.bristolType <= 2).length;
    const idealCount = bowels.filter((b) => b.bristolType === 3 || b.bristolType === 4).length;
    const looseCount = bowels.filter((b) => b.bristolType >= 5).length;
    const hardPct = Math.round((hardCount / bowels.length) * 100);
    const idealPct = Math.round((idealCount / bowels.length) * 100);
    const loosePct = Math.round((looseCount / bowels.length) * 100);

    if (hardPct >= 40) {
      insights.push({
        id: 'bristol-hard',
        severity: 'attention',
        title: `${hardPct}% of recent BMs are Type 1–2 (Hard)`,
        summary: 'Stools may be sitting too long in the colon and drying out.',
        actions: [
          'Focus on soluble fiber (oats, chia, kiwi, berries, psyllium) with 8–12 oz water.',
          'Try a small footstool in the bathroom so your knees sit higher than your hips.',
          'If this keeps happening, ask your doctor whether osmotic support (like magnesium or PEG-3350) fits you.',
        ],
      });
    } else if (loosePct >= 40) {
      insights.push({
        id: 'bristol-loose',
        severity: 'info',
        title: `${loosePct}% of recent BMs are Type 5–7 (Loose)`,
        summary: 'Frequent loose stools can dehydrate you or reflect a food trigger.',
        actions: [
          'Replace fluids and electrolytes steadily throughout the day.',
          'Temporarily dial back excess sugar, sugar alcohols, greasy foods, and large amounts of caffeine.',
          'Gentle binding foods (bananas, oats, white rice, toast) can help settle the gut.',
        ],
      });
    } else if (idealPct >= 60) {
      insights.push({
        id: 'bristol-ideal',
        severity: 'good',
        title: `${idealPct}% of recent BMs are Type 3–4 (Ideal)`,
        summary: 'Your stool consistency is mostly in the comfortable, healthy range.',
        actions: ['Keep up your current hydration, fiber, and meal rhythm.'],
      });
    }
  }

  if (context.daysTracked > 0) {
    // High fiber + low water mismatch
    if (context.avgFiber >= context.fiberGoal * 0.8 && context.avgWater < context.waterGoal * 0.7) {
      const gap = Math.round(context.waterGoal - context.avgWater);
      insights.push({
        id: 'fiber-water-mismatch',
        severity: 'attention',
        title: 'Fiber is solid, but water is lagging behind',
        summary: `You averaged ${context.avgFiber}g fiber with only ${context.avgWater} oz water/day (~${gap} oz below goal).`,
        actions: [
          'Fiber without enough water can actually worsen constipation and bloating.',
          `Aim to add roughly ${Math.max(8, gap)} oz of water spread across meals and snacks.`,
        ],
      });
    } else {
      if (context.avgFiber < context.fiberGoal * 0.7) {
        const gap = Math.round((context.fiberGoal - context.avgFiber) * 10) / 10;
        insights.push({
          id: 'low-fiber',
          severity: 'info',
          title: `Average fiber is ${gap}g below your ${context.fiberGoal}g goal`,
          summary: `Over the last ${context.daysTracked} tracked day(s), you averaged ${context.avgFiber}g/day.`,
          actions: [
            'Ramp up slowly — add ~3–5g per day every few days to avoid excess gas or bloating.',
            'Easy wins: 1 tbsp chia seeds (~5g), ½ cup raspberries (~4g), or ½ cup lentils (~8g).',
          ],
        });
      }

      if (context.avgWater < context.waterGoal * 0.75) {
        const gap = Math.round(context.waterGoal - context.avgWater);
        insights.push({
          id: 'low-water',
          severity: 'info',
          title: `Average water is ~${gap} oz below your ${context.waterGoal} oz goal`,
          summary: `Over the last ${context.daysTracked} tracked day(s), you averaged ${context.avgWater} oz/day.`,
          actions: [
            'Pair a glass of water with waking up, each meal, and any fiber/supplement dose.',
            'Keep a marked bottle nearby so you can hit the +12 oz or +16 oz button once every couple hours.',
          ],
        });
      }
    }

    if (context.avgSugar > context.sugarLimit) {
      const over = Math.round((context.avgSugar - context.sugarLimit) * 10) / 10;
      insights.push({
        id: 'high-sugar',
        severity: 'info',
        title: `Average sugar is ${over}g above your ${context.sugarLimit}g limit`,
        summary: `You averaged ${context.avgSugar}g sugar/day over the last ${context.daysTracked} tracked day(s).`,
        actions: [
          'High added sugars (and sugar-free sweeteners like sorbitol/mannitol) can trigger bloating, gas, or loose stools.',
          'Check drinks, yogurts, and sauces with the Barcode or Label OCR scanner.',
        ],
      });
    }
  }

  if (insights.length === 0) {
    insights.push({
      id: 'keep-logging',
      severity: 'info',
      title: 'Keep logging to unlock personalized insights',
      summary:
        'Log a few days of meals, water, and bowel movements (or load sample data in Settings) to see tailored patterns here.',
      actions: [
        'Use the symptom checker below anytime for practical, non-diagnostic relief ideas.',
      ],
    });
  }

  return { context, insights };
}

export interface GuidanceSection {
  title: string;
  category: 'hydration' | 'diet' | 'routine' | 'doctor';
  items: string[];
}

export interface SymptomGuidance {
  hasRedFlag: boolean;
  redFlagBanner?: string;
  sections: GuidanceSection[];
}

export function getSymptomGuidance(
  selectedSymptoms: string[],
  redFlags: string[],
  context: LogAnalysisContext,
): SymptomGuidance {
  const hasRedFlag = redFlags.length > 0;
  const set = new Set(selectedSymptoms);
  const hydration = new Set<string>();
  const diet = new Set<string>();
  const routine = new Set<string>();
  const doctor = new Set<string>();

  if (hasRedFlag) {
    doctor.add(
      'Because you checked one or more red-flag symptoms, contact a healthcare provider promptly (or seek urgent care for severe pain, fainting, high fever, or significant bleeding).',
    );
    doctor.add(
      'Use the Trends tab to export a Doctor Summary PDF showing your fiber, water, meds, and Bristol timeline.',
    );
  }

  const waterGap = Math.max(0, Math.round(context.waterGoal - context.avgWater));
  const fiberGap = Math.max(0, Math.round((context.fiberGoal - context.avgFiber) * 10) / 10);

  if (set.has('constipation') || set.has('incomplete')) {
    if (waterGap > 0 && context.daysTracked > 0) {
      hydration.add(
        `Your 7-day average is ${context.avgWater} oz — try adding ~${waterGap} oz/day to reach your ${context.waterGoal} oz goal and keep stool soft.`,
      );
    } else {
      hydration.add('Drink a full glass (8–12 oz) of warm water or herbal tea shortly after waking.');
    }
    diet.add(
      fiberGap > 0 && context.daysTracked > 0
        ? `You averaged ${context.avgFiber}g fiber (${fiberGap}g under goal). Add soluble fiber gradually (2 green kiwis, oats, chia, berries, or lentils) — always with extra water.`
        : 'Prioritize soluble fiber foods like kiwi, chia seeds, oats, pears, or prunes paired with fluids.',
    );
    routine.add('Use a small footstool in the bathroom to relax pelvic floor muscles and avoid straining.');
    routine.add('Try a consistent 10–15 minute walk after breakfast or dinner to trigger the gastrocolic reflex.');
    doctor.add(
      'If constipation is persistent, ask your doctor about gentle options like polyethylene glycol (Miralax), psyllium, or magnesium.',
    );
  }

  if (set.has('loose_stools')) {
    hydration.add('Replace lost fluids and electrolytes (water + broth, oral rehydration solution, or light salty snacks).');
    diet.add('Pause triggers for 24–48 hours: very greasy/fried meals, large amounts of caffeine, excess sugar, and sugar alcohols (sorbitol, xylitol, maltitol).');
    diet.add('Favor gentle soluble-fiber binders: oats, bananas, white rice, applesauce, toast, and lean protein.');
    if (context.avgSugar > context.sugarLimit && context.daysTracked > 0) {
      diet.add(
        `Note: your 7-day sugar average (${context.avgSugar}g) is above your ${context.sugarLimit}g limit — excess sugar can pull water into the gut.`,
      );
    }
    doctor.add('Check with a clinician if loose stools last more than 2–3 days, wake you at night, or come with dehydration signs.');
  }

  if (set.has('bloating') || set.has('gas')) {
    hydration.add('Sip still water instead of carbonated drinks, and try skipping straws to reduce swallowed air.');
    diet.add('Eat slowly and chew thoroughly. If you ramped up fiber quickly, step back slightly and increase by 3–5g every few days.');
    diet.add('Watch common gas triggers for a few days: beans, cruciferous veggies (raw), onions/garlic, dairy lactose, and artificial sweeteners.');
    routine.add('A gentle 10-minute post-meal walk or warm compress/peppermint tea can help trapped gas move along.');
    doctor.add('If bloating happens daily regardless of food, ask a doctor about food intolerances (lactose/fructose), IBS, or SIBO.');
  }

  if (set.has('cramping')) {
    hydration.add('Stay hydrated with warm fluids (ginger or peppermint tea) rather than ice-cold drinks.');
    diet.add('Stick to smaller, simple, lower-fat meals until discomfort calms down.');
    routine.add('A warm heating pad on the abdomen and gentle stretching or knees-to-chest breathing often ease mild spasms.');
    doctor.add('Track what you ate 2–24 hours beforehand in the Trends view to spot repeat food triggers for your doctor.');
  }

  if (set.has('reflux')) {
    hydration.add('Sip water between meals rather than chugging large amounts during meals.');
    diet.add('Consider pausing spicy, acidic (citrus/tomato), chocolate, peppermint, high-fat, and late-night meals.');
    routine.add('Stay upright for at least 2–3 hours after dinner and elevate your head slightly if nighttime reflux bothers you.');
    doctor.add('Frequent heartburn (2+ times/week) is worth discussing with your doctor to protect your esophagus.');
  }

  if (set.has('nausea')) {
    hydration.add('Take small, frequent sips of cool water, ginger tea, or electrolyte water.');
    diet.add('Try small bland snacks (crackers, toast, banana, rice) so your stomach is neither overly empty nor overly full.');
    routine.add('Rest upright in a cool, well-ventilated room and avoid strong cooking odors.');
    doctor.add('Seek medical advice if nausea persists, prevents drinking fluids, or is paired with severe pain or fever.');
  }

  const sections: GuidanceSection[] = [];
  if (hydration.size) {
    sections.push({
      title: 'Hydration',
      category: 'hydration',
      items: Array.from(hydration),
    });
  }
  if (diet.size) {
    sections.push({
      title: 'Nutrition & Fiber',
      category: 'diet',
      items: Array.from(diet),
    });
  }
  if (routine.size) {
    sections.push({
      title: 'Routine & Movement',
      category: 'routine',
      items: Array.from(routine),
    });
  }
  if (doctor.size) {
    sections.push({
      title: 'Discuss With Your Doctor',
      category: 'doctor',
      items: Array.from(doctor),
    });
  }

  return {
    hasRedFlag,
    redFlagBanner: hasRedFlag
      ? 'You selected a potential red-flag symptom. Please contact a doctor or seek urgent medical care rather than relying on self-care alone.'
      : undefined,
    sections,
  };
}
