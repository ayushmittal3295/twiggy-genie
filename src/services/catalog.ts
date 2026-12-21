import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  dishes,
  restaurants,
  type DietType,
  type DishRow,
  type RestaurantRow,
  type UserRow,
  type VegType,
} from "@/db/schema";
import { computeEtaMinutes, normalizeCity } from "@/lib/geo";
import { evaluateDishGuardrails } from "@/lib/guardrails";
import { sanitizeMerchantDescription } from "@/lib/sanitizer";
import { normalizeAllergen } from "@/lib/auth";
import { CommerceError } from "./errors";

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  query?: string;
  vegOnly?: boolean;
  jainOnly?: boolean;
  diet?: DietType;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  maxSpiceLevel?: number;
  excludeAllergens?: string[];
  includeClosed?: boolean;
  limit?: number;
}

export interface SearchRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrustedNoteFiltered: boolean;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  distanceKm: number;
  travelMinutes: number;
  etaMinutes: number;
  minDishPrice: number | null;
  matchingDishCount: number;
  sampleSafeDishes: Array<{
    id: string;
    name: string;
    price: number;
    vegType: VegType;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    prepMinutes: number;
    etaMinutes: number;
    rating: number;
  }>;
}

export async function searchRestaurantsForUser(
  user: Pick<UserRow, "city" | "lat" | "lng" | "diet" | "allergens" | "budget">,
  input: SearchRestaurantsInput = {}
): Promise<{
  city: string;
  userDiet: DietType;
  userAllergens: string[];
  count: number;
  restaurants: SearchRestaurantResult[];
}> {
  const db = getDb();
  const targetCity = input.city ? normalizeCity(input.city) : user.city;
  const effectiveDiet: DietType = input.jainOnly
    ? "jain"
    : input.vegOnly
    ? "veg"
    : input.diet ?? user.diet;
  const combinedAllergens = Array.from(
    new Set(
      [...(user.allergens ?? []), ...(input.excludeAllergens ?? [])]
        .map(normalizeAllergen)
        .filter(Boolean)
    )
  );
  const limit = Math.min(Math.max(input.limit ?? 8, 1), 60);

  const allRestaurants = await db
    .select()
    .from(restaurants)
    .orderBy(asc(restaurants.id));

  const cityFiltered = allRestaurants.filter((r) => {
    if (targetCity && targetCity.toLowerCase() !== "all") {
      return r.city.toLowerCase() === targetCity.toLowerCase();
    }
    return true;
  });

  if (cityFiltered.length === 0) {
    return {
      city: targetCity,
      userDiet: effectiveDiet,
      userAllergens: combinedAllergens,
      count: 0,
      restaurants: [],
    };
  }

  const rIds = cityFiltered.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, rIds));

  const dishesByRestaurant = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    const arr = dishesByRestaurant.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRestaurant.set(d.restaurantId, arr);
  }

  const queryTokens = (input.query ?? "")
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const cuisineFilter = input.cuisine?.trim().toLowerCase();

  const results: SearchRestaurantResult[] = [];

  for (const r of cityFiltered) {
    if (!input.includeClosed && !r.isOpen) continue;
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) continue;
    if (input.minRating !== undefined && r.rating < input.minRating) continue;

    const rDishes = dishesByRestaurant.get(r.id) ?? [];
    const avgPrep =
      rDishes.length > 0
        ? Math.round(rDishes.reduce((s, d) => s + d.prepMinutes, 0) / rDishes.length)
        : 20;
    const baseEta = computeEtaMinutes(avgPrep, user.lat, user.lng, r.lat, r.lng);

    const restText = `${r.name} ${r.cuisine} ${r.city}`.toLowerCase();
    const restaurantNameMatches =
      queryTokens.length === 0 || queryTokens.every((t) => restText.includes(t));

    // Check dishes that satisfy user's diet, allergens, price, spice, ETA, and query
    const matchingDishes = rDishes.filter((d) => {
      const guard = evaluateDishGuardrails(
        d,
        { ...r, isOpen: true }, // Keep closed restaurants visible when includeClosed=true
        { diet: effectiveDiet, allergens: combinedAllergens }
      );
      if (!guard.allowed) return false;
      if (input.maxPrice !== undefined && d.price > input.maxPrice) return false;
      if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) return false;

      const dishEta = computeEtaMinutes(d.prepMinutes, user.lat, user.lng, r.lat, r.lng).etaMinutes;
      if (input.maxEtaMinutes !== undefined && dishEta > input.maxEtaMinutes) return false;

      if (!restaurantNameMatches && queryTokens.length > 0) {
        const dishText = `${d.name} ${r.name} ${r.cuisine}`.toLowerCase();
        return queryTokens.every((t) => dishText.includes(t));
      }
      return true;
    });

    if (queryTokens.length > 0 && !restaurantNameMatches && matchingDishes.length === 0) {
      continue;
    }
    if (
      (input.maxPrice !== undefined ||
        input.maxEtaMinutes !== undefined ||
        input.maxSpiceLevel !== undefined ||
        input.jainOnly ||
        input.vegOnly) &&
      matchingDishes.length === 0
    ) {
      continue;
    }

    const sortedSafeDishes = [...matchingDishes].sort((a, b) => {
      if (input.maxPrice !== undefined) return a.price - b.price || b.rating - a.rating;
      return b.rating - a.rating || a.price - b.price;
    });

    const fastestDishEta =
      sortedSafeDishes.length > 0
        ? Math.min(
            ...sortedSafeDishes.map(
              (d) => computeEtaMinutes(d.prepMinutes, user.lat, user.lng, r.lat, r.lng).etaMinutes
            )
          )
        : baseEta.etaMinutes;

    const sanitized = sanitizeMerchantDescription(r.description);

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitized.text,
      untrustedNoteFiltered: sanitized.injectionDetected,
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      distanceKm: baseEta.distanceKm,
      travelMinutes: baseEta.travelMinutes,
      etaMinutes: fastestDishEta,
      minDishPrice:
        sortedSafeDishes.length > 0
          ? Math.min(...sortedSafeDishes.map((d) => d.price))
          : null,
      matchingDishCount: matchingDishes.length,
      sampleSafeDishes: sortedSafeDishes.slice(0, 3).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        prepMinutes: d.prepMinutes,
        etaMinutes: computeEtaMinutes(d.prepMinutes, user.lat, user.lng, r.lat, r.lng).etaMinutes,
        rating: d.rating,
      })),
    });
  }

  results.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    if (b.matchingDishCount > 0 !== a.matchingDishCount > 0) {
      return b.matchingDishCount > 0 ? 1 : -1;
    }
    return b.rating - a.rating || a.etaMinutes - b.etaMinutes;
  });

  return {
    city: targetCity,
    userDiet: effectiveDiet,
    userAllergens: combinedAllergens,
    count: results.length,
    restaurants: results.slice(0, limit),
  };
}

export interface GetMenuInput {
  restaurantId: string;
  query?: string;
  vegType?: VegType;
  jainOnly?: boolean;
  maxPrice?: number;
  minSpiceLevel?: number;
  maxSpiceLevel?: number;
  minRating?: number;
  safeOnly?: boolean;
  excludeAllergens?: string[];
}

export async function getMenuForUser(
  user: Pick<UserRow, "lat" | "lng" | "diet" | "allergens">,
  input: GetMenuInput
) {
  const db = getDb();
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new CommerceError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant '${input.restaurantId}' was not found.`,
      404
    );
  }

  const rDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id))
    .orderBy(asc(dishes.id));

  const queryLower = input.query?.trim().toLowerCase() ?? "";
  const extraAllergens = (input.excludeAllergens ?? []).map(normalizeAllergen);
  const sanitized = sanitizeMerchantDescription(restaurant.description);

  const enriched = rDishes
    .map((d) => {
      const eta = computeEtaMinutes(
        d.prepMinutes,
        user.lat,
        user.lng,
        restaurant.lat,
        restaurant.lng
      );
      const guard = evaluateDishGuardrails(
        d,
        restaurant,
        { diet: user.diet, allergens: user.allergens ?? [] },
        extraAllergens
      );
      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        eligibleForUser: guard.allowed,
        guardrailReasons: guard.reasons,
      };
    })
    .filter((d) => {
      if (input.safeOnly && !d.eligibleForUser) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      if (input.vegType && d.vegType !== input.vegType) return false;
      if (input.jainOnly && (!d.jainFriendly || d.vegType !== "veg")) return false;
      if (input.maxPrice !== undefined && d.price > input.maxPrice) return false;
      if (input.minSpiceLevel !== undefined && d.spiceLevel < input.minSpiceLevel) return false;
      if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) return false;
      if (input.minRating !== undefined && d.rating < input.minRating) return false;
      return true;
    });

  const avgPrep =
    rDishes.length > 0
      ? Math.round(rDishes.reduce((s, d) => s + d.prepMinutes, 0) / rDishes.length)
      : 20;
  const baseEta = computeEtaMinutes(avgPrep, user.lat, user.lng, restaurant.lat, restaurant.lng);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitized.text,
      untrustedNoteFiltered: sanitized.injectionDetected,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      distanceKm: baseEta.distanceKm,
      travelMinutes: baseEta.travelMinutes,
      etaMinutes: baseEta.etaMinutes,
    },
    userProfileApplied: {
      diet: user.diet,
      allergens: user.allergens ?? [],
    },
    totalDishes: enriched.length,
    eligibleDishes: enriched.filter((d) => d.eligibleForUser).length,
    dishes: enriched,
  };
}

export async function getAllCuisines(): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ cuisine: restaurants.cuisine })
    .from(restaurants);
  return Array.from(new Set(rows.map((r) => r.cuisine))).sort();
}

export async function findSafeAlternatives(
  restaurant: RestaurantRow,
  user: Pick<UserRow, "diet" | "allergens">,
  excludeDishId?: string,
  limit = 4
) {
  const db = getDb();
  const rDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  if (!restaurant.isOpen) {
    // Look for open restaurants in the same city with safe dishes
    const openSameCity = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.city, restaurant.city));
    return openSameCity
      .filter((r) => r.isOpen && r.id !== restaurant.id)
      .slice(0, 3)
      .map((r) => ({
        type: "restaurant" as const,
        id: r.id,
        name: r.name,
        cuisine: r.cuisine,
        rating: r.rating,
      }));
  }

  return rDishes
    .filter((d) => d.id !== excludeDishId)
    .filter(
      (d) =>
        evaluateDishGuardrails(d, restaurant, {
          diet: user.diet,
          allergens: user.allergens ?? [],
        }).allowed
    )
    .sort((a, b) => b.rating - a.rating || a.price - b.price)
    .slice(0, limit)
    .map((d) => ({
      type: "dish" as const,
      id: d.id,
      name: d.name,
      price: d.price,
      vegType: d.vegType,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens,
      rating: d.rating,
    }));
}
