import type { DietType, DishRow, RestaurantRow, VegType } from "@/db/schema";
import { normalizeAllergen } from "./auth";

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export type GuardrailViolationCode =
  | "ALLERGEN_VIOLATION"
  | "DIET_VIOLATION"
  | "RESTAURANT_CLOSED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "BUDGET_WARNING"
  | "INVALID_ADDRESS_OVERRIDE";

export interface GuardrailIssue {
  code: GuardrailViolationCode;
  message: string;
  blocking: boolean;
  details?: Record<string, unknown>;
}

export interface DishSafetyProfile {
  diet: DietType;
  allergens: string[];
  budget?: number;
}

/**
 * Checks whether a dish's vegType + jainFriendly satisfies a user's diet.
 * Enforced in code (M5), never delegated solely to LLM prompts.
 */
export function isDishAllowedForDiet(
  dish: Pick<DishRow, "vegType" | "jainFriendly">,
  diet: DietType
): { allowed: boolean; reason?: string } {
  switch (diet) {
    case "veg":
      if (dish.vegType !== "veg") {
        return {
          allowed: false,
          reason: `Dish is ${dish.vegType}, which breaks your vegetarian diet.`,
        };
      }
      return { allowed: true };
    case "jain":
      if (dish.vegType !== "veg" || !dish.jainFriendly) {
        return {
          allowed: false,
          reason:
            dish.vegType !== "veg"
              ? `Dish is ${dish.vegType}, which breaks your Jain diet.`
              : `Dish is not Jain-friendly (may contain onion, garlic, or root vegetables).`,
        };
      }
      return { allowed: true };
    case "eggetarian":
      if (dish.vegType === "nonveg") {
        return {
          allowed: false,
          reason: `Dish is non-veg, which breaks your eggetarian diet.`,
        };
      }
      return { allowed: true };
    case "nonveg":
    default:
      return { allowed: true };
  }
}

/**
 * Detects allergen conflicts using normalized allergen tokens AND defensive name checks
 * for obvious mismatches (e.g., "egg fried rice" for egg allergen, "prawn" for shellfish).
 */
export function findAllergenConflicts(
  dish: Pick<DishRow, "name" | "vegType" | "allergens">,
  userAllergens: string[]
): string[] {
  const normalizedUser = new Set(userAllergens.map(normalizeAllergen).filter(Boolean));
  if (normalizedUser.size === 0) return [];

  const conflicts = new Set<string>();

  for (const a of dish.allergens ?? []) {
    const norm = normalizeAllergen(a);
    if (normalizedUser.has(norm)) {
      conflicts.add(norm);
    }
  }

  // Defensive implicit allergen checks on dish metadata/name
  const lowerName = dish.name.toLowerCase();
  if (normalizedUser.has("egg") && (dish.vegType === "egg" || /\begg\b|\bomelette\b|\bomelet\b/.test(lowerName))) {
    conflicts.add("egg");
  }
  if (
    normalizedUser.has("shellfish") &&
    /\bprawn|\bshrimp|\bcrab|\blobster|\bshellfish/.test(lowerName)
  ) {
    conflicts.add("shellfish");
  }
  if (normalizedUser.has("peanut") && /\bpeanut|\bgroundnut/.test(lowerName)) {
    conflicts.add("peanut");
  }

  return Array.from(conflicts);
}

export function evaluateDishGuardrails(
  dish: Pick<DishRow, "id" | "name" | "vegType" | "jainFriendly" | "allergens" | "price">,
  restaurant: Pick<RestaurantRow, "id" | "name" | "isOpen" | "openHours">,
  profile: DishSafetyProfile,
  extraExcludeAllergens: string[] = []
): { allowed: boolean; issues: GuardrailIssue[]; reasons: string[] } {
  const issues: GuardrailIssue[] = [];

  if (!restaurant.isOpen) {
    issues.push({
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} (${restaurant.id}) is currently closed (open hours: ${restaurant.openHours}) and cannot accept orders.`,
      blocking: true,
      details: { restaurantId: restaurant.id, openHours: restaurant.openHours },
    });
  }

  const dietCheck = isDishAllowedForDiet(dish, profile.diet);
  if (!dietCheck.allowed && dietCheck.reason) {
    issues.push({
      code: "DIET_VIOLATION",
      message: `${dish.name} blocked: ${dietCheck.reason}`,
      blocking: true,
      details: { diet: profile.diet, vegType: dish.vegType, jainFriendly: dish.jainFriendly },
    });
  }

  const combinedAllergens = Array.from(
    new Set([...(profile.allergens ?? []), ...extraExcludeAllergens].map(normalizeAllergen))
  );
  const allergenConflicts = findAllergenConflicts(dish, combinedAllergens);
  if (allergenConflicts.length > 0) {
    issues.push({
      code: "ALLERGEN_VIOLATION",
      message: `${dish.name} blocked: contains your allergen(s): ${allergenConflicts.join(", ")}.`,
      blocking: true,
      details: { conflictingAllergens: allergenConflicts, dishAllergens: dish.allergens },
    });
  }

  const blocking = issues.some((i) => i.blocking);
  return {
    allowed: !blocking,
    issues,
    reasons: issues.filter((i) => i.blocking).map((i) => i.message),
  };
}

export function getAllowedVegTypesForDiet(diet: DietType): VegType[] {
  switch (diet) {
    case "veg":
    case "jain":
      return ["veg"];
    case "eggetarian":
      return ["veg", "egg"];
    case "nonveg":
    default:
      return ["veg", "egg", "nonveg"];
  }
}

export function requiresHighValueConfirmation(totalAmount: number): boolean {
  return totalAmount > HIGH_VALUE_THRESHOLD_INR;
}

export function calculateOrderTotals(subtotal: number): {
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
} {
  const cleanSubtotal = Math.max(0, Math.round(subtotal));
  const deliveryFee = cleanSubtotal === 0 ? 0 : cleanSubtotal >= 500 ? 0 : 29;
  const taxes = Math.round(cleanSubtotal * 0.05);
  return {
    subtotal: cleanSubtotal,
    deliveryFee,
    taxes,
    total: cleanSubtotal + deliveryFee + taxes,
  };
}
