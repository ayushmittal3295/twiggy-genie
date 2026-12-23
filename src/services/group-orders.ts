import crypto from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  groupOrderItems,
  groupOrders,
  restaurants,
  users,
  type DietType,
  type GroupOrderStatus,
  type UserRow,
  type VegType,
} from "@/db/schema";
import { normalizeAllergen } from "@/lib/auth";
import {
  calculateOrderTotals,
  evaluateDishGuardrails,
  HIGH_VALUE_THRESHOLD_INR,
  requiresHighValueConfirmation,
} from "@/lib/guardrails";
import { sanitizeMerchantDescription } from "@/lib/sanitizer";
import { randomId } from "@/lib/utils";
import { ensureCartForUser } from "./cart";
import { findSafeAlternatives } from "./catalog";
import { CommerceError } from "./errors";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateGroupCode(): string {
  const bytes = crypto.randomBytes(6);
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

export interface GroupParticipantSummary {
  participantName: string;
  diet: DietType;
  allergens: string[];
  itemCount: number;
  subtotal: number;
  estimatedShare: number;
  items: Array<{
    itemId: string;
    dishId: string;
    dishName: string;
    vegType: VegType;
    jainFriendly: boolean;
    allergens: string[];
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    notes: string | null;
  }>;
}

export interface GroupOrderDetail {
  id: string;
  code: string;
  title: string;
  status: GroupOrderStatus;
  hostUserId: string;
  hostName: string;
  createdAt: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    untrustedNoteFiltered: boolean;
    rating: number;
    openHours: string;
    isOpen: boolean;
  };
  menu: Array<{
    id: string;
    name: string;
    vegType: VegType;
    jainFriendly: boolean;
    spiceLevel: number;
    allergens: string[];
    price: number;
    prepMinutes: number;
    rating: number;
  }>;
  participants: GroupParticipantSummary[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  requiresHighValueConfirmation: boolean;
  highValueThreshold: number;
}

export async function createGroupOrderForHost(
  host: UserRow,
  input: { restaurantId: string; title?: string }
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

  if (!restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot host a group order.`,
      422
    );
  }

  const code = generateGroupCode();
  const cleanTitle = input.title?.trim() || `${host.name.split(" ")[0]}'s Group Order`;

  const [created] = await db
    .insert(groupOrders)
    .values({
      id: randomId("grp", 8),
      code,
      hostUserId: host.id,
      restaurantId: restaurant.id,
      title: cleanTitle.slice(0, 80),
      status: "OPEN",
    })
    .returning();

  return {
    id: created.id,
    code: created.code,
    title: created.title,
    status: created.status,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    sharePath: `/group/${created.code}`,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function listGroupOrdersForHost(host: UserRow) {
  const db = getDb();
  const rows = await db
    .select({
      group: groupOrders,
      restaurantName: restaurants.name,
      restaurantCity: restaurants.city,
      restaurantCuisine: restaurants.cuisine,
    })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.hostUserId, host.id))
    .orderBy(desc(groupOrders.createdAt));

  const results = [];
  for (const row of rows) {
    const items = await db
      .select({
        quantity: groupOrderItems.quantity,
        price: dishes.price,
        participantName: groupOrderItems.participantName,
      })
      .from(groupOrderItems)
      .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
      .where(eq(groupOrderItems.groupOrderId, row.group.id));

    const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
    const totals = calculateOrderTotals(subtotal);
    const participantCount = new Set(
      items.map((i) => i.participantName.trim().toLowerCase())
    ).size;

    results.push({
      id: row.group.id,
      code: row.group.code,
      title: row.group.title,
      status: row.group.status,
      restaurantId: row.group.restaurantId,
      restaurantName: row.restaurantName,
      restaurantCity: row.restaurantCity,
      restaurantCuisine: row.restaurantCuisine,
      participantCount,
      itemCount: items.reduce((s, i) => s + i.quantity, 0),
      total: totals.total,
      sharePath: `/group/${row.group.code}`,
      createdAt: row.group.createdAt.toISOString(),
    });
  }

  return results;
}

export async function getGroupOrderByCode(codeRaw: string): Promise<GroupOrderDetail> {
  const db = getDb();
  const code = codeRaw.trim().toUpperCase();

  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order '${code}' was not found.`, 404);
  }

  const [host] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, group.hostUserId))
    .limit(1);

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", "Restaurant not found.", 404);
  }

  const menuRows = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id))
    .orderBy(asc(dishes.id));

  const itemRows = await db
    .select({
      item: groupOrderItems,
      dish: dishes,
    })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id))
    .orderBy(asc(groupOrderItems.createdAt));

  // Group items by participant (case-insensitive key)
  const participantMap = new Map<string, GroupParticipantSummary>();
  for (const { item, dish } of itemRows) {
    const key = item.participantName.trim().toLowerCase();
    const existing = participantMap.get(key) ?? {
      participantName: item.participantName.trim(),
      diet: item.participantDiet,
      allergens: item.participantAllergens ?? [],
      itemCount: 0,
      subtotal: 0,
      estimatedShare: 0,
      items: [],
    };
    const lineTotal = dish.price * item.quantity;
    existing.itemCount += item.quantity;
    existing.subtotal += lineTotal;
    existing.items.push({
      itemId: item.id,
      dishId: dish.id,
      dishName: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens ?? [],
      unitPrice: dish.price,
      quantity: item.quantity,
      lineTotal,
      notes: item.notes ?? null,
    });
    participantMap.set(key, existing);
  }

  const participants = Array.from(participantMap.values());
  const subtotal = participants.reduce((s, p) => s + p.subtotal, 0);
  const totals = calculateOrderTotals(subtotal);
  const itemCount = participants.reduce((s, p) => s + p.itemCount, 0);

  // Pro-rate delivery fee & GST fairly by each friend's subtotal share
  const extras = totals.deliveryFee + totals.taxes;
  for (const p of participants) {
    const ratio = subtotal > 0 ? p.subtotal / subtotal : 0;
    p.estimatedShare = Math.round(p.subtotal + extras * ratio);
  }

  const sanitized = sanitizeMerchantDescription(restaurant.description);

  return {
    id: group.id,
    code: group.code,
    title: group.title,
    status: group.status,
    hostUserId: group.hostUserId,
    hostName: host?.name ?? "Host",
    createdAt: group.createdAt.toISOString(),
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
    },
    menu: menuRows.map((d) => ({
      id: d.id,
      name: d.name,
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prepMinutes,
      rating: d.rating,
    })),
    participants,
    itemCount,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    taxes: totals.taxes,
    total: totals.total,
    requiresHighValueConfirmation: requiresHighValueConfirmation(totals.total),
    highValueThreshold: HIGH_VALUE_THRESHOLD_INR,
  };
}

export async function addGroupOrderItem(
  codeRaw: string,
  input: {
    participantName: string;
    participantDiet: DietType;
    participantAllergens: string[];
    dishId: string;
    quantity?: number;
    notes?: string;
  }
): Promise<GroupOrderDetail> {
  const db = getDb();
  const code = codeRaw.trim().toUpperCase();
  const participantName = input.participantName.trim();
  if (!participantName) {
    throw new CommerceError("INVALID_NAME", "Please enter your name before adding a dish.", 400);
  }

  const qty = Math.round(input.quantity ?? 1);
  if (qty < 1 || qty > 25) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be between 1 and 25.", 400);
  }

  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order '${code}' was not found.`, 404);
  }

  if (group.status !== "OPEN") {
    throw new CommerceError(
      "GROUP_CLOSED",
      `This group order is already ${group.status} and cannot accept new items.`,
      409
    );
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);

  const [dish] = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.id, input.dishId), eq(dishes.restaurantId, group.restaurantId)))
    .limit(1);

  if (!restaurant || !dish) {
    throw new CommerceError(
      "DISH_NOT_FOUND",
      `Dish '${input.dishId}' was not found on this group order's menu.`,
      404
    );
  }

  const cleanAllergens = Array.from(
    new Set((input.participantAllergens ?? []).map(normalizeAllergen).filter(Boolean))
  );

  // HARD CODE-LEVEL GUARDRAIL per individual friend!
  const guard = evaluateDishGuardrails(dish, restaurant, {
    diet: input.participantDiet,
    allergens: cleanAllergens,
  });

  if (!guard.allowed) {
    const primary = guard.issues.find((i) => i.blocking)!;
    const alternatives = await findSafeAlternatives(
      restaurant,
      { diet: input.participantDiet, allergens: cleanAllergens },
      dish.id,
      3
    );
    throw new CommerceError(
      primary.code,
      `Blocked for ${participantName}: ${primary.message}`,
      422,
      {
        participantName,
        safeAlternatives: alternatives,
      }
    );
  }

  await db.insert(groupOrderItems).values({
    id: randomId("gi", 8),
    groupOrderId: group.id,
    participantName: participantName.slice(0, 60),
    participantDiet: input.participantDiet,
    participantAllergens: cleanAllergens,
    dishId: dish.id,
    quantity: qty,
    notes: input.notes?.trim().slice(0, 200) || null,
  });

  await db
    .update(groupOrders)
    .set({ updatedAt: new Date() })
    .where(eq(groupOrders.id, group.id));

  return getGroupOrderByCode(code);
}

export async function removeGroupOrderItem(
  codeRaw: string,
  itemId: string
): Promise<GroupOrderDetail> {
  const db = getDb();
  const code = codeRaw.trim().toUpperCase();

  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order '${code}' was not found.`, 404);
  }

  if (group.status !== "OPEN") {
    throw new CommerceError(
      "GROUP_CLOSED",
      `This group order is already ${group.status}.`,
      409
    );
  }

  await db
    .delete(groupOrderItems)
    .where(and(eq(groupOrderItems.id, itemId), eq(groupOrderItems.groupOrderId, group.id)));

  await db
    .update(groupOrders)
    .set({ updatedAt: new Date() })
    .where(eq(groupOrders.id, group.id));

  return getGroupOrderByCode(code);
}

/**
 * Host-only action: aggregates all group items into the host's cart for final
 * preview_order -> place_order checkout (preserving all confirmationId rules!).
 */
export async function importGroupOrderToHostCart(host: UserRow, codeRaw: string) {
  const db = getDb();
  const code = codeRaw.trim().toUpperCase();

  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.code, code))
    .limit(1);

  if (!group) {
    throw new CommerceError("GROUP_NOT_FOUND", `Group order '${code}' was not found.`, 404);
  }

  if (group.hostUserId !== host.id) {
    throw new CommerceError(
      "FORBIDDEN",
      "Only the group order host can import items to checkout.",
      403
    );
  }

  if (group.status !== "OPEN") {
    throw new CommerceError(
      "GROUP_CLOSED",
      `This group order is already ${group.status}.`,
      409
    );
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);

  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${restaurant?.name ?? "Restaurant"} is currently closed and cannot accept orders.`,
      422
    );
  }

  const rows = await db
    .select({ item: groupOrderItems, dish: dishes })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id));

  if (rows.length === 0) {
    throw new CommerceError(
      "EMPTY_GROUP_ORDER",
      "No items have been added to this group order yet.",
      400
    );
  }

  // Merge duplicate dish IDs across participants & note who ordered each
  const merged = new Map<string, { quantity: number; names: Set<string>; warnings: string[] }>();
  const hostWarnings: string[] = [];

  for (const { item, dish } of rows) {
    const entry = merged.get(dish.id) ?? {
      quantity: 0,
      names: new Set<string>(),
      warnings: [],
    };
    entry.quantity += item.quantity;
    entry.names.add(item.participantName);

    const guardVsHost = evaluateDishGuardrails(dish, restaurant, {
      diet: host.diet,
      allergens: host.allergens ?? [],
    });
    if (!guardVsHost.allowed) {
      hostWarnings.push(
        `${dish.name} (for ${item.participantName}) differs from host's ${host.diet} / allergen profile.`
      );
    }
    merged.set(dish.id, entry);
  }

  const cart = await ensureCartForUser(host.id);
  const now = new Date();

  await db.transaction(async (tx) => {
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ restaurantId: restaurant.id, updatedAt: now })
      .where(eq(carts.id, cart.id));

    for (const [dishId, info] of merged.entries()) {
      await tx.insert(cartItems).values({
        id: randomId("ci", 8),
        cartId: cart.id,
        dishId,
        quantity: Math.min(50, info.quantity),
        notes: `Group ${code}: ${Array.from(info.names).join(", ")}`.slice(0, 220),
      });
    }

    await tx
      .update(groupOrders)
      .set({ status: "IMPORTED", updatedAt: now })
      .where(eq(groupOrders.id, group.id));
  });

  return {
    imported: true,
    code,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    uniqueDishes: merged.size,
    totalItems: rows.reduce((s, r) => s + r.item.quantity, 0),
    hostProfileWarnings: hostWarnings,
  };
}
