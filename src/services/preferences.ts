import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { orderItems, orders, restaurants, type UserRow } from "@/db/schema";

export interface PreferenceMemory {
  totalOrders: number;
  favoriteRestaurants: Array<{
    restaurantId: string;
    restaurantName: string;
    orderCount: number;
  }>;
  usualDishes: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    timesOrdered: number;
    lastUnitPrice: number;
  }>;
  averageOrderTotal: number;
}

/**
 * G2: Preference memory derived from a user's past non-cancelled orders.
 */
export async function getUserPreferenceMemory(
  user: Pick<UserRow, "id">
): Promise<PreferenceMemory> {
  const db = getDb();
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt));

  const completed = userOrders.filter((o) => o.status !== "CANCELLED");
  if (completed.length === 0) {
    return {
      totalOrders: 0,
      favoriteRestaurants: [],
      usualDishes: [],
      averageOrderTotal: 0,
    };
  }

  const rIds = Array.from(new Set(completed.map((o) => o.restaurantId)));
  const rRows = await db
    .select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants)
    .where(inArray(restaurants.id, rIds));
  const rNameMap = new Map(rRows.map((r) => [r.id, r.name]));

  const restCounts = new Map<string, number>();
  for (const o of completed) {
    restCounts.set(o.restaurantId, (restCounts.get(o.restaurantId) ?? 0) + 1);
  }

  const orderIds = completed.map((o) => o.id);
  const orderToRest = new Map(completed.map((o) => [o.id, o.restaurantId]));
  const items = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds));

  const dishStats = new Map<
    string,
    { dishId: string; dishName: string; restaurantId: string; count: number; lastPrice: number }
  >();
  for (const item of items) {
    const restId = orderToRest.get(item.orderId) ?? "";
    const existing = dishStats.get(item.dishId);
    if (existing) {
      existing.count += item.quantity;
    } else {
      dishStats.set(item.dishId, {
        dishId: item.dishId,
        dishName: item.dishName,
        restaurantId: restId,
        count: item.quantity,
        lastPrice: item.unitPrice,
      });
    }
  }

  const avgTotal = Math.round(
    completed.reduce((s, o) => s + o.total, 0) / completed.length
  );

  return {
    totalOrders: completed.length,
    favoriteRestaurants: Array.from(restCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([restaurantId, orderCount]) => ({
        restaurantId,
        restaurantName: rNameMap.get(restaurantId) ?? restaurantId,
        orderCount,
      })),
    usualDishes: Array.from(dishStats.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4)
      .map((d) => ({
        dishId: d.dishId,
        dishName: d.dishName,
        restaurantId: d.restaurantId,
        restaurantName: rNameMap.get(d.restaurantId) ?? d.restaurantId,
        timesOrdered: d.count,
        lastUnitPrice: d.lastPrice,
      })),
    averageOrderTotal: avgTotal,
  };
}
