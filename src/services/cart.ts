import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  restaurants,
  type UserRow,
  type VegType,
} from "@/db/schema";
import { computeEtaMinutes } from "@/lib/geo";
import {
  calculateOrderTotals,
  evaluateDishGuardrails,
  HIGH_VALUE_THRESHOLD_INR,
  requiresHighValueConfirmation,
} from "@/lib/guardrails";
import { randomId } from "@/lib/utils";
import { findSafeAlternatives } from "./catalog";
import { CommerceError } from "./errors";

export interface CartView {
  cartId: string;
  userId: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    openHours: string;
    etaMinutes: number;
    distanceKm: number;
  } | null;
  items: Array<{
    dishId: string;
    name: string;
    vegType: VegType;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    unitPrice: number;
    prepMinutes: number;
    quantity: number;
    lineTotal: number;
    notes: string | null;
    eligibleForUser: boolean;
    guardrailReasons: string[];
  }>;
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number;
  userBudget: number;
  overBudget: boolean;
  requiresHighValueConfirmation: boolean;
  highValueThreshold: number;
  allItemsSafe: boolean;
}

export async function ensureCartForUser(userId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({
      id: randomId("cart", 8),
      userId,
      restaurantId: null,
    })
    .onConflictDoNothing({ target: carts.userId })
    .returning();

  if (created) return created;

  const [refetched] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  return refetched;
}

export async function viewCartForUser(user: UserRow): Promise<CartView> {
  const db = getDb();
  const cart = await ensureCartForUser(user.id);

  const rows = await db
    .select({
      item: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0) {
    return {
      cartId: cart.id,
      userId: user.id,
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      taxes: 0,
      total: 0,
      etaMinutes: 0,
      userBudget: user.budget,
      overBudget: false,
      requiresHighValueConfirmation: false,
      highValueThreshold: HIGH_VALUE_THRESHOLD_INR,
      allItemsSafe: true,
    };
  }

  const restaurantId = rows[0].dish.restaurantId;
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const eta = restaurant
    ? computeEtaMinutes(maxPrep, user.lat, user.lng, restaurant.lat, restaurant.lng)
    : { etaMinutes: maxPrep + 15, distanceKm: 3, travelMinutes: 15 };

  const items = rows.map(({ item, dish }) => {
    const guard = restaurant
      ? evaluateDishGuardrails(dish, restaurant, {
          diet: user.diet,
          allergens: user.allergens ?? [],
        })
      : { allowed: true, reasons: [], issues: [] };

    return {
      dishId: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens ?? [],
      unitPrice: dish.price,
      prepMinutes: dish.prepMinutes,
      quantity: item.quantity,
      lineTotal: dish.price * item.quantity,
      notes: item.notes ?? null,
      eligibleForUser: guard.allowed,
      guardrailReasons: guard.reasons,
    };
  });

  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const totals = calculateOrderTotals(subtotal);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  return {
    cartId: cart.id,
    userId: user.id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          isOpen: restaurant.isOpen,
          openHours: restaurant.openHours,
          etaMinutes: eta.etaMinutes,
          distanceKm: eta.distanceKm,
        }
      : null,
    items,
    itemCount,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    taxes: totals.taxes,
    total: totals.total,
    etaMinutes: eta.etaMinutes,
    userBudget: user.budget,
    overBudget: totals.total > user.budget,
    requiresHighValueConfirmation: requiresHighValueConfirmation(totals.total),
    highValueThreshold: HIGH_VALUE_THRESHOLD_INR,
    allItemsSafe: items.every((i) => i.eligibleForUser),
  };
}

export async function addToCartForUser(
  user: UserRow,
  input: {
    dishId: string;
    quantity?: number;
    notes?: string;
    replaceCart?: boolean;
  }
): Promise<CartView> {
  const db = getDb();
  const qty = Math.round(input.quantity ?? 1);
  if (qty < 1 || qty > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 50.", 400);
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, input.dishId))
    .limit(1);

  if (!dish) {
    throw new CommerceError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' was not found.`,
      404
    );
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new CommerceError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant for dish '${input.dishId}' was not found.`,
      404
    );
  }

  // HARD CODE-LEVEL GUARDRAILS (M5): closed restaurant, diet, allergens
  const guard = evaluateDishGuardrails(dish, restaurant, {
    diet: user.diet,
    allergens: user.allergens ?? [],
  });

  if (!guard.allowed) {
    const primaryIssue = guard.issues.find((i) => i.blocking)!;
    const alternatives = await findSafeAlternatives(restaurant, user, dish.id, 4);
    throw new CommerceError(primaryIssue.code, primaryIssue.message, 422, {
      blockedDish: {
        id: dish.id,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
      },
      allViolations: guard.reasons,
      safeAlternatives: alternatives,
    });
  }

  const cart = await ensureCartForUser(user.id);

  // Check single-restaurant cart rule
  if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
    const existingItems = await db
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    if (existingItems.length > 0 && !input.replaceCart) {
      throw new CommerceError(
        "RESTAURANT_CONFLICT",
        `Your cart currently has items from another restaurant (${cart.restaurantId}). Pass replaceCart=true or clear the cart before adding from ${restaurant.name} (${restaurant.id}).`,
        409,
        {
          currentRestaurantId: cart.restaurantId,
          newRestaurantId: restaurant.id,
        }
      );
    }
    if (input.replaceCart) {
      await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    }
  }

  await db
    .update(carts)
    .set({ restaurantId: restaurant.id, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  const [existingItem] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
    .limit(1);

  if (existingItem) {
    const newQty = Math.min(50, existingItem.quantity + qty);
    await db
      .update(cartItems)
      .set({
        quantity: newQty,
        notes: input.notes ?? existingItem.notes,
      })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      id: randomId("ci", 8),
      cartId: cart.id,
      dishId: dish.id,
      quantity: qty,
      notes: input.notes ?? null,
    });
  }

  return viewCartForUser(user);
}

export async function updateCartItemForUser(
  user: UserRow,
  dishId: string,
  quantity: number
): Promise<CartView> {
  const db = getDb();
  const cart = await ensureCartForUser(user.id);
  const qty = Math.round(quantity);

  if (qty <= 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
  } else {
    if (qty > 50) {
      throw new CommerceError("INVALID_QUANTITY", "Quantity cannot exceed 50.", 400);
    }
    const [existing] = await db
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)))
      .limit(1);

    if (!existing) {
      throw new CommerceError("ITEM_NOT_IN_CART", `Dish '${dishId}' is not in your cart.`, 404);
    }
    await db
      .update(cartItems)
      .set({ quantity: qty })
      .where(eq(cartItems.id, existing.id));
  }

  const remaining = await db
    .select({ id: cartItems.id })
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id));

  if (remaining.length === 0) {
    await db
      .update(carts)
      .set({ restaurantId: null, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }

  return viewCartForUser(user);
}

export async function clearCartForUser(user: UserRow): Promise<CartView> {
  const db = getDb();
  const cart = await ensureCartForUser(user.id);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({ restaurantId: null, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));
  return viewCartForUser(user);
}

export function computeCartSnapshotHash(
  cart: CartView,
  deliveryAddress: string
): string {
  const canonical = JSON.stringify({
    restaurantId: cart.restaurant?.id ?? null,
    deliveryAddress: deliveryAddress.trim(),
    items: [...cart.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({
        dishId: i.dishId,
        qty: i.quantity,
        unitPrice: i.unitPrice,
      })),
    total: cart.total,
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}
