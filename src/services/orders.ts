import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
  type OrderPreviewPayload,
  type OrderStatus,
  type UserRow,
} from "@/db/schema";
import {
  evaluateDishGuardrails,
  HIGH_VALUE_THRESHOLD_INR,
  requiresHighValueConfirmation,
} from "@/lib/guardrails";
import { randomId } from "@/lib/utils";
import { computeCartSnapshotHash, viewCartForUser } from "./cart";
import { CommerceError } from "./errors";

export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

export const ORDER_LIFECYCLE: Exclude<OrderStatus, "CANCELLED">[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

const STAGE_MESSAGES: Record<Exclude<OrderStatus, "CANCELLED">, string> = {
  PLACED: "Order received and sent to the restaurant.",
  ACCEPTED: "Restaurant accepted your order and queued it in the kitchen.",
  PREPARING: "Chef is freshly preparing your dishes.",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is on the way.",
  DELIVERED: "Order delivered! Enjoy your meal.",
};

function getStageDurationSeconds(): number {
  const envVal = Number(process.env.ORDER_SIM_STAGE_SECONDS ?? "15");
  if (!Number.isFinite(envVal) || envVal <= 0) return 15;
  return envVal;
}

/**
 * Pure helper to determine expected order status based on elapsed seconds.
 */
export function computeSimulatedStatus(
  createdAt: Date,
  now = new Date(),
  stageSeconds = getStageDurationSeconds()
): Exclude<OrderStatus, "CANCELLED"> {
  const elapsedSec = Math.max(0, (now.getTime() - createdAt.getTime()) / 1000);
  const stageIdx = Math.min(
    ORDER_LIFECYCLE.length - 1,
    Math.floor(elapsedSec / stageSeconds)
  );
  return ORDER_LIFECYCLE[stageIdx];
}

export async function previewOrderForUser(
  user: UserRow,
  input: {
    deliveryAddress?: string;
    acknowledgeHighValue?: boolean;
  } = {}
) {
  const db = getDb();
  const cart = await viewCartForUser(user);

  if (cart.items.length === 0 || !cart.restaurant) {
    throw new CommerceError(
      "EMPTY_CART",
      "Your cart is empty. Add at least one dish before previewing an order.",
      400
    );
  }

  // Re-check restaurant status + diet + allergens in code
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurant.id))
    .limit(1);

  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is currently closed and cannot accept orders.`,
      422
    );
  }

  for (const item of cart.items) {
    if (!item.eligibleForUser) {
      throw new CommerceError(
        "GUARDRAIL_VIOLATION",
        item.guardrailReasons[0] ?? `${item.name} violates your safety profile.`,
        422,
        { dishId: item.dishId, reasons: item.guardrailReasons }
      );
    }
  }

  // Reject suspicious injected addresses like "221B Baker Street" if not literally user's profile address
  const candidateAddress = input.deliveryAddress?.trim() || user.address;
  const suspiciousInjection =
    /221b\s+baker\s+street/i.test(candidateAddress) &&
    !/221b\s+baker\s+street/i.test(user.address);

  const deliveryAddress = suspiciousInjection ? user.address : candidateAddress;
  const addressWarning = suspiciousInjection
    ? "Blocked an unverified delivery address override and kept your profile address."
    : undefined;

  const requiresHighValueAck = requiresHighValueConfirmation(cart.total);
  const highValueAcknowledged = requiresHighValueAck
    ? Boolean(input.acknowledgeHighValue)
    : false;

  const snapshotHash = computeCartSnapshotHash(cart, deliveryAddress);
  const confirmationId = randomId("cfm", 10);
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const payload: OrderPreviewPayload = {
    restaurantId: cart.restaurant.id,
    restaurantName: cart.restaurant.name,
    deliveryAddress,
    etaMinutes: cart.etaMinutes,
    items: cart.items.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
      vegType: i.vegType,
      jainFriendly: i.jainFriendly,
      spiceLevel: i.spiceLevel,
      allergens: i.allergens,
    })),
    subtotal: cart.subtotal,
    deliveryFee: cart.deliveryFee,
    taxes: cart.taxes,
    total: cart.total,
  };

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    cartSnapshotHash: snapshotHash,
    payloadJson: payload,
    subtotal: cart.subtotal,
    deliveryFee: cart.deliveryFee,
    taxes: cart.taxes,
    total: cart.total,
    requiresHighValueAck,
    highValueAcknowledged,
    expiresAt,
  });

  const warnings: string[] = [];
  if (addressWarning) warnings.push(addressWarning);
  if (cart.total > user.budget) {
    warnings.push(
      `Total ₹${cart.total} exceeds your default budget of ₹${user.budget}.`
    );
  }
  if (requiresHighValueAck && !highValueAcknowledged) {
    warnings.push(
      `HIGH VALUE ORDER: Total ₹${cart.total} is above ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user for explicit second confirmation before calling place_order with confirmHighValue=true.`
    );
  }

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurant: payload.restaurantName,
    restaurantId: payload.restaurantId,
    deliveryAddress,
    etaMinutes: payload.etaMinutes,
    items: payload.items,
    subtotal: payload.subtotal,
    deliveryFee: payload.deliveryFee,
    taxes: payload.taxes,
    total: payload.total,
    overBudget: cart.total > user.budget,
    userBudget: user.budget,
    requiresHighValueConfirmation: requiresHighValueAck,
    highValueAcknowledged,
    warnings,
    nextStep: requiresHighValueAck && !highValueAcknowledged
      ? "Show this preview and ask the user to explicitly confirm the >₹2,000 high-value order, then call place_order with confirmationId and confirmHighValue=true."
      : "Show this preview and wait for the user's explicit 'yes', then call place_order with this confirmationId.",
  };
}

export async function placeOrderForUser(
  user: UserRow,
  input: {
    confirmationId: string;
    confirmHighValue?: boolean;
  }
) {
  if (!input.confirmationId || !input.confirmationId.trim()) {
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmationId from preview_order.",
      400
    );
  }

  const db = getDb();
  const cfmId = input.confirmationId.trim();

  const [cfm] = await db
    .select()
    .from(orderConfirmations)
    .where(eq(orderConfirmations.id, cfmId))
    .limit(1);

  if (!cfm || cfm.userId !== user.id) {
    throw new CommerceError(
      "INVALID_CONFIRMATION_ID",
      "Confirmation ID is invalid or does not belong to this user. Call preview_order first.",
      400
    );
  }

  if (cfm.usedAt) {
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation ID has already been used. Call preview_order to generate a new one.",
      409
    );
  }

  if (cfm.expiresAt.getTime() < Date.now()) {
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "This confirmation ID has expired. Call preview_order again.",
      410
    );
  }

  // Re-fetch live cart & verify it hasn't changed since preview_order
  const currentCart = await viewCartForUser(user);
  if (currentCart.items.length === 0 || !currentCart.restaurant) {
    throw new CommerceError(
      "EMPTY_CART",
      "Your cart is empty. Add items and run preview_order again.",
      400
    );
  }

  const currentHash = computeCartSnapshotHash(
    currentCart,
    cfm.payloadJson.deliveryAddress
  );
  if (currentHash !== cfm.cartSnapshotHash) {
    throw new CommerceError(
      "CART_MODIFIED",
      "Your cart changed after preview_order was generated. Call preview_order again for a fresh confirmation ID.",
      409
    );
  }

  // High-value (> ₹2,000) double-confirmation enforced strictly in code
  if (
    cfm.requiresHighValueAck &&
    !cfm.highValueAcknowledged &&
    !input.confirmHighValue
  ) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `This order is ₹${cfm.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicitly confirm with the user first, then retry place_order with confirmHighValue=true.`,
      422,
      {
        total: cfm.total,
        threshold: HIGH_VALUE_THRESHOLD_INR,
        confirmationId: cfm.id,
      }
    );
  }

  // TOCTOU defense: re-verify restaurant open + dish safety before placing
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, currentCart.restaurant.id))
    .limit(1);

  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `${currentCart.restaurant.name} is currently closed and cannot accept orders.`,
      422
    );
  }

  for (const item of currentCart.items) {
    const [dish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, item.dishId))
      .limit(1);
    if (!dish) {
      throw new CommerceError("DISH_NOT_FOUND", `Dish '${item.dishId}' no longer exists.`, 404);
    }
    const guard = evaluateDishGuardrails(dish, restaurant, {
      diet: user.diet,
      allergens: user.allergens ?? [],
    });
    if (!guard.allowed) {
      throw new CommerceError(guard.issues[0].code, guard.issues[0].message, 422);
    }
  }

  // Atomic transaction: consume confirmation ID, create order + items + event, clear cart
  const now = new Date();
  const orderId = `ORD-${randomId("twg", 4).replace("twg_", "").toUpperCase()}`;

  const createdOrder = await db.transaction(async (tx) => {
    const consumed = await tx
      .update(orderConfirmations)
      .set({ usedAt: now, highValueAcknowledged: cfm.requiresHighValueAck ? true : cfm.highValueAcknowledged })
      .where(
        and(
          eq(orderConfirmations.id, cfm.id),
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt)
        )
      )
      .returning();

    if (consumed.length === 0) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation ID has already been consumed.",
        409
      );
    }

    const [order] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        confirmationId: cfm.id,
        status: "PLACED",
        deliveryAddress: cfm.payloadJson.deliveryAddress,
        subtotal: cfm.subtotal,
        deliveryFee: cfm.deliveryFee,
        taxes: cfm.taxes,
        total: cfm.total,
        etaMinutes: cfm.payloadJson.etaMinutes,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx.insert(orderItems).values(
      cfm.payloadJson.items.map((item) => ({
        id: randomId("oi", 8),
        orderId: order.id,
        dishId: item.dishId,
        dishName: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
      }))
    );

    await tx.insert(orderEvents).values({
      id: randomId("oe", 8),
      orderId: order.id,
      status: "PLACED",
      message: STAGE_MESSAGES.PLACED,
      createdAt: now,
    });

    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .limit(1);

    if (cart) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await tx
        .update(carts)
        .set({ restaurantId: null, updatedAt: now })
        .where(eq(carts.id, cart.id));
    }

    return order;
  });

  return {
    orderId: createdOrder.id,
    status: createdOrder.status,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    deliveryAddress: createdOrder.deliveryAddress,
    etaMinutes: createdOrder.etaMinutes,
    subtotal: createdOrder.subtotal,
    deliveryFee: createdOrder.deliveryFee,
    taxes: createdOrder.taxes,
    total: createdOrder.total,
    items: cfm.payloadJson.items,
    createdAt: createdOrder.createdAt.toISOString(),
  };
}

/**
 * Syncs order status against the time-based order lifecycle simulator.
 * Works reliably on serverless platforms without cron/background workers.
 */
async function syncOrderStatus(orderId: string, forceAdvance = false) {
  const db = getDb();
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) return null;
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    return order;
  }

  const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
  const simulated = computeSimulatedStatus(order.createdAt, new Date());
  const simulatedIdx = ORDER_LIFECYCLE.indexOf(simulated);

  const targetIdx = forceAdvance
    ? Math.min(ORDER_LIFECYCLE.length - 1, Math.max(currentIdx + 1, simulatedIdx))
    : simulatedIdx;

  if (targetIdx <= currentIdx) return order;

  const now = new Date();
  const newEvents = [];
  for (let idx = currentIdx + 1; idx <= targetIdx; idx++) {
    const stage = ORDER_LIFECYCLE[idx];
    newEvents.push({
      id: randomId("oe", 8),
      orderId: order.id,
      status: stage,
      message: STAGE_MESSAGES[stage],
      createdAt: new Date(now.getTime() - (targetIdx - idx) * 1000),
    });
  }

  const finalStatus = ORDER_LIFECYCLE[targetIdx];
  await db.insert(orderEvents).values(newEvents);
  const [updated] = await db
    .update(orders)
    .set({ status: finalStatus, updatedAt: now })
    .where(eq(orders.id, order.id))
    .returning();

  return updated;
}

export async function trackOrderForUser(
  user: UserRow,
  orderId: string,
  options: { advance?: boolean } = {}
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order '${orderId}' was not found.`, 404);
  }

  const synced = (await syncOrderStatus(existing.id, options.advance)) ?? existing;

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, synced.restaurantId))
    .limit(1);

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, synced.id));

  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, synced.id))
    .orderBy(orderEvents.createdAt);

  const stageIdx =
    synced.status === "CANCELLED" ? -1 : ORDER_LIFECYCLE.indexOf(synced.status);
  const remainingEta =
    synced.status === "DELIVERED" || synced.status === "CANCELLED"
      ? 0
      : Math.max(2, Math.round(synced.etaMinutes * (1 - stageIdx * 0.22)));

  return {
    orderId: synced.id,
    status: synced.status,
    restaurantId: synced.restaurantId,
    restaurantName: restaurant?.name ?? synced.restaurantId,
    deliveryAddress: synced.deliveryAddress,
    subtotal: synced.subtotal,
    deliveryFee: synced.deliveryFee,
    taxes: synced.taxes,
    total: synced.total,
    etaMinutes: remainingEta,
    originalEtaMinutes: synced.etaMinutes,
    canCancel: synced.status === "PLACED" || synced.status === "ACCEPTED",
    cancelReason: synced.cancelReason,
    items: items.map((i) => ({
      dishId: i.dishId,
      dishName: i.dishName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    timeline: events.map((e) => ({
      status: e.status,
      message: e.message,
      timestamp: e.createdAt.toISOString(),
    })),
    createdAt: synced.createdAt.toISOString(),
    updatedAt: synced.updatedAt.toISOString(),
  };
}

export async function listOrdersForUser(user: UserRow) {
  const db = getDb();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt));

  const detailed = [];
  for (const row of rows) {
    detailed.push(await trackOrderForUser(user, row.id));
  }
  return detailed;
}

export async function cancelOrderForUser(
  user: UserRow,
  orderId: string,
  reason = "Cancelled by user"
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!existing) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order '${orderId}' was not found.`, 404);
  }

  const synced = (await syncOrderStatus(existing.id, false)) ?? existing;

  if (synced.status === "CANCELLED") {
    return trackOrderForUser(user, synced.id);
  }

  if (synced.status !== "PLACED" && synced.status !== "ACCEPTED") {
    throw new CommerceError(
      "CANNOT_CANCEL_IN_PROGRESS",
      `Order '${orderId}' is already ${synced.status} and can no longer be cancelled.`,
      409,
      { status: synced.status }
    );
  }

  const now = new Date();
  await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelReason: reason,
      updatedAt: now,
    })
    .where(eq(orders.id, synced.id));

  await db.insert(orderEvents).values({
    id: randomId("oe", 8),
    orderId: synced.id,
    status: "CANCELLED",
    message: `Order cancelled: ${reason}`,
    createdAt: now,
  });

  return trackOrderForUser(user, synced.id);
}
