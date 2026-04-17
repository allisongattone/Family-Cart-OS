import type {
  Household,
  Meal,
  MealSlot,
  Member,
  PlannedMeal,
} from "./types";

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

// Hard conflict (member literally cannot eat it) vs soft mismatch (just doesn't love it).
const memberConflict = (meal: Meal, member: Member): boolean => {
  for (const tag of meal.forbiddenTags) {
    if (member.dietary.includes(tag)) return true;
  }
  for (const dislike of member.dislikes) {
    const d = dislike.toLowerCase();
    if (meal.ingredients.some((i) => i.toLowerCase().includes(d))) return true;
    if (meal.name.toLowerCase().includes(d)) return true;
  }
  return false;
};

// Score how well a meal fits a member (only when there is no hard conflict).
const likeScoreForMember = (meal: Meal, member: Member): number => {
  let score = 1;
  for (const like of member.likes) {
    const l = like.toLowerCase();
    if (meal.name.toLowerCase().includes(l)) score += 2;
    if (meal.ingredients.some((i) => i.toLowerCase().includes(l))) score += 1;
    if (meal.tags.some((t) => t.toLowerCase().includes(l))) score += 1;
  }
  if (member.dietary.includes("low-carb") && meal.lowCarb) score += 2;
  if (
    member.dietary.includes("kid-friendly") &&
    meal.tags.includes("kid-friendly")
  )
    score += 2;
  return score;
};

// Pantry availability: meals that re-use what's already in stock are cheaper to plan.
const pantryAvailability = (meal: Meal, household: Household): number => {
  if (meal.ingredients.length === 0) return 0;
  let inStock = 0;
  for (const ing of meal.ingredients) {
    const item = household.pantry.find(
      (p) => p.name.toLowerCase() === ing.toLowerCase(),
    );
    if (item && item.stock > item.lowThreshold) inStock++;
  }
  return inStock / meal.ingredients.length;
};

export const householdScore = (
  meal: Meal,
  household: Household,
  remainingBudget = Infinity,
): number => {
  let total = 0;
  let satisfied = 0;
  let conflicts = 0;
  for (const m of household.members) {
    if (memberConflict(meal, m)) {
      // Soft penalty: prefer meals that satisfy everyone, but don't auto-disqualify.
      // Members with a fallback list tolerate a miss more easily.
      conflicts++;
      total -= m.fallbacks.length > 0 ? 4 : 8;
      continue;
    }
    const s = likeScoreForMember(meal, m);
    total += s;
    if (s > 0) satisfied++;
  }
  // Strongly favor maximum-satisfaction options
  total += satisfied * 1.5 - conflicts * 0.5;
  // Pantry availability bonus
  total += pantryAvailability(meal, household) * 3;
  // Budget penalty: discourage expensive meals when budget is tight.
  if (Number.isFinite(remainingBudget) && remainingBudget > 0) {
    const ratio = meal.estimatedCost / Math.max(1, remainingBudget);
    if (ratio > 0.15) total -= (ratio - 0.15) * 20;
  }
  return total;
};

export const compatibility = (
  meal: Meal,
  household: Household,
): { satisfied: number; conflicts: Member[] } => {
  const conflicts: Member[] = [];
  let satisfied = 0;
  for (const m of household.members) {
    if (memberConflict(meal, m)) {
      conflicts.push(m);
      continue;
    }
    if (likeScoreForMember(meal, m) > 0) satisfied++;
  }
  return { satisfied, conflicts };
};

// Generate a 7-day plan for breakfast/lunch/dinner.
export const generatePlan = (
  household: Household,
  effort: "low" | "medium" | "high" = "medium",
  preserve: PlannedMeal[] = [],
): PlannedMeal[] => {
  const plan: PlannedMeal[] = [...preserve.filter((p) => p.pinned)];
  const usedRecently: string[] = [];

  // Track remaining budget so the planner spreads spend across the week.
  const totalBudget = household.weeklyBudget;
  let spent = 0;
  for (const p of plan) {
    const m = household.meals.find((mm) => mm.id === p.mealId);
    if (m) spent += m.estimatedCost;
  }

  for (let day = 0; day < 7; day++) {
    for (const slot of SLOTS) {
      const existing = plan.find((p) => p.day === day && p.slot === slot);
      if (existing) continue;
      // Roughly even per-slot budget for the remaining slots.
      const remainingSlots =
        (7 - day) * SLOTS.length - SLOTS.indexOf(slot);
      const perSlotBudget = Math.max(
        2,
        (totalBudget - spent) / Math.max(1, remainingSlots),
      );
      const candidates = household.meals
        .filter((m) => m.slot === slot)
        .filter((m) => {
          if (effort === "low") return m.effort !== "high";
          return true;
        })
        .map((m) => {
          let score =
            householdScore(m, household, perSlotBudget) -
            (usedRecently.includes(m.id) ? 3 : 0) -
            (usedRecently.slice(-2).includes(m.id) ? 5 : 0);
          // Low-effort planning prefers microwave-friendly options.
          if (effort === "low" && m.microwaveable) score += 2;
          return { meal: m, score };
        })
        .filter((c) => c.score > -50)
        .sort((a, b) => b.score - a.score);

      if (candidates.length === 0) continue;
      // pick best with a touch of variety
      const top = candidates.slice(0, Math.min(3, candidates.length));
      const pick = top[Math.floor(Math.random() * top.length)]!;
      plan.push({
        id: `pl_${day}_${slot}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        day,
        slot,
        mealId: pick.meal.id,
        pinned: false,
      });
      usedRecently.push(pick.meal.id);
      if (usedRecently.length > 4) usedRecently.shift();
      spent += pick.meal.estimatedCost;
    }
  }
  return plan.sort((a, b) =>
    a.day === b.day ? SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) : a.day - b.day,
  );
};

export const planEstimatedCost = (
  plan: PlannedMeal[],
  meals: Meal[],
): number => {
  let total = 0;
  for (const p of plan) {
    const meal = meals.find((m) => m.id === p.mealId);
    if (meal) total += meal.estimatedCost;
  }
  return total;
};

export const missingIngredients = (
  plan: PlannedMeal[],
  household: Household,
): string[] => {
  const needed = new Set<string>();
  for (const p of plan) {
    const meal = household.meals.find((m) => m.id === p.mealId);
    if (!meal) continue;
    for (const ing of meal.ingredients) needed.add(ing);
  }
  const missing: string[] = [];
  for (const ing of needed) {
    const item = household.pantry.find(
      (p) => p.name.toLowerCase() === ing.toLowerCase(),
    );
    if (!item || item.stock <= item.lowThreshold) missing.push(ing);
  }
  return missing;
};
