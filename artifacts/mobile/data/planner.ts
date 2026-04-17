import type {
  Household,
  Meal,
  MealSlot,
  Member,
  PlannedMeal,
} from "./types";

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

// Score how well a meal fits a member.
const scoreForMember = (meal: Meal, member: Member): number => {
  // Disqualify on dietary forbidden tags.
  for (const tag of meal.forbiddenTags) {
    if (member.dietary.includes(tag)) return -100;
  }
  // Disqualify if a disliked food is in ingredients.
  for (const dislike of member.dislikes) {
    if (
      meal.ingredients.some((i) => i.toLowerCase().includes(dislike.toLowerCase()))
    ) {
      return -100;
    }
    // also check meal name
    if (meal.name.toLowerCase().includes(dislike.toLowerCase())) return -100;
  }
  let score = 1;
  for (const like of member.likes) {
    if (meal.name.toLowerCase().includes(like.toLowerCase())) score += 2;
    if (
      meal.ingredients.some((i) => i.toLowerCase().includes(like.toLowerCase()))
    ) {
      score += 1;
    }
    if (meal.tags.some((t) => t.toLowerCase().includes(like.toLowerCase()))) {
      score += 1;
    }
  }
  if (member.dietary.includes("low-carb") && meal.lowCarb) score += 2;
  if (member.dietary.includes("kid-friendly") && meal.tags.includes("kid-friendly"))
    score += 2;
  return score;
};

export const householdScore = (meal: Meal, household: Household): number => {
  let total = 0;
  let satisfied = 0;
  for (const m of household.members) {
    const s = scoreForMember(meal, m);
    if (s <= -100) return -100; // someone can't eat it
    total += s;
    if (s > 0) satisfied++;
  }
  // Bonus for satisfying everyone
  return total + satisfied * 0.5;
};

export const compatibility = (
  meal: Meal,
  household: Household,
): { satisfied: number; conflicts: Member[] } => {
  const conflicts: Member[] = [];
  let satisfied = 0;
  for (const m of household.members) {
    const s = scoreForMember(meal, m);
    if (s <= -100) conflicts.push(m);
    else if (s > 0) satisfied++;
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

  for (let day = 0; day < 7; day++) {
    for (const slot of SLOTS) {
      const existing = plan.find((p) => p.day === day && p.slot === slot);
      if (existing) continue;
      const candidates = household.meals
        .filter((m) => m.slot === slot)
        .filter((m) => {
          if (effort === "low") return m.effort !== "high";
          return true;
        })
        .map((m) => ({
          meal: m,
          score:
            householdScore(m, household) -
            (usedRecently.includes(m.id) ? 3 : 0) -
            (usedRecently.slice(-2).includes(m.id) ? 5 : 0),
        }))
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
