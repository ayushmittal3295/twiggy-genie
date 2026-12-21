import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb } from "./index";
import {
  restaurants,
  dishes,
  users,
  orders,
  orderItems,
  orderEvents,
  orderConfirmations,
  type RestaurantRow,
  type DishRow,
} from "./schema";
import { getCityCenter } from "../lib/geo";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function loadJson<T>(relativePath: string): T {
  const fullPath = path.join(process.cwd(), relativePath);
  return JSON.parse(fs.readFileSync(fullPath, "utf8")) as T;
}

async function seed() {
  const db = getDb();
  const rawRestaurants = loadJson<RawRestaurant[]>("data/restaurants.json");
  const rawDishes = loadJson<RawDish[]>("data/dishes.json");

  console.log(`Seeding ${rawRestaurants.length} restaurants...`);
  const restaurantRows: RestaurantRow[] = rawRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));

  for (const row of restaurantRows) {
    await db
      .insert(restaurants)
      .values(row)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: row.name,
          city: row.city,
          cuisine: row.cuisine,
          description: row.description,
          lat: row.lat,
          lng: row.lng,
          rating: row.rating,
          openHours: row.openHours,
          isOpen: row.isOpen,
          priceBand: row.priceBand,
        },
      });
  }

  console.log(`Seeding ${rawDishes.length} dishes in batches...`);
  const dishRows: DishRow[] = rawDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  const chunkSize = 250;
  for (let i = 0; i < dishRows.length; i += chunkSize) {
    const chunk = dishRows.slice(i, i + chunkSize);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoNothing({ target: dishes.id });
  }

  // Seed demo accounts for evaluators (documented in README)
  const demoUsers = [
    {
      id: "user_demo_veg",
      email: "ananya@twiggy.demo",
      password: "DemoUser123!",
      name: "Ananya Rao",
      address: "100 Feet Road, Indiranagar, Bengaluru",
      city: "Bengaluru",
      diet: "veg" as const,
      allergens: ["peanut"],
      budget: 500,
    },
    {
      id: "user_demo_jain",
      email: "rohan@twiggy.demo",
      password: "DemoUser123!",
      name: "Rohan Mehta",
      address: "Linking Road, Bandra West, Mumbai",
      city: "Mumbai",
      diet: "jain" as const,
      allergens: ["gluten"],
      budget: 600,
    },
    {
      id: "user_demo_nonveg",
      email: "kabir@twiggy.demo",
      password: "DemoUser123!",
      name: "Kabir Nair",
      address: "Anna Nagar East, Chennai",
      city: "Chennai",
      diet: "nonveg" as const,
      allergens: ["shellfish"],
      budget: 800,
    },
  ];

  console.log("Seeding demo accounts...");
  for (const u of demoUsers) {
    const coords = getCityCenter(u.city);
    const passwordHash = await bcrypt.hash(u.password, 10);
    await db
      .insert(users)
      .values({
        id: u.id,
        email: u.email,
        passwordHash,
        name: u.name,
        address: u.address,
        city: u.city,
        lat: coords.lat,
        lng: coords.lng,
        diet: u.diet,
        allergens: u.allergens,
        budget: u.budget,
        isEvalUser: false,
      })
      .onConflictDoNothing({ target: users.email });
  }

  // Seed 2 past delivered orders for Ananya so Preference Memory (G2) shines on first login
  const existingOrders = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.userId, "user_demo_veg"));

  if (existingOrders.length === 0) {
    const sampleDishes = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, "R001"));
    const safeVegDish = sampleDishes.find(
      (d) => d.vegType === "veg" && !d.allergens.includes("peanut")
    );

    if (safeVegDish) {
      const subtotal = safeVegDish.price;
      const deliveryFee = 29;
      const taxes = Math.round(subtotal * 0.05);
      const total = subtotal + deliveryFee + taxes;

      for (const idx of [1, 2]) {
        const cfmId = `cfm_seed_${idx}`;
        const ordId = `ORD-SEED-${idx}`;
        const createdAt = new Date(Date.now() - idx * 86_400_000 * 3);

        await db
          .insert(orderConfirmations)
          .values({
            id: cfmId,
            userId: "user_demo_veg",
            cartSnapshotHash: `seed_hash_${idx}`,
            payloadJson: {
              restaurantId: "R001",
              restaurantName: "Chaat Hub 1",
              deliveryAddress: "100 Feet Road, Indiranagar, Bengaluru",
              etaMinutes: safeVegDish.prepMinutes + 12,
              items: [
                {
                  dishId: safeVegDish.id,
                  name: safeVegDish.name,
                  unitPrice: safeVegDish.price,
                  quantity: 1,
                  lineTotal: safeVegDish.price,
                  vegType: safeVegDish.vegType,
                  jainFriendly: safeVegDish.jainFriendly,
                  spiceLevel: safeVegDish.spiceLevel,
                  allergens: safeVegDish.allergens,
                },
              ],
              subtotal,
              deliveryFee,
              taxes,
              total,
            },
            subtotal,
            deliveryFee,
            taxes,
            total,
            requiresHighValueAck: false,
            highValueAcknowledged: false,
            expiresAt: createdAt,
            usedAt: createdAt,
            createdAt,
          })
          .onConflictDoNothing({ target: orderConfirmations.id });

        await db
          .insert(orders)
          .values({
            id: ordId,
            userId: "user_demo_veg",
            restaurantId: "R001",
            confirmationId: cfmId,
            status: "DELIVERED",
            deliveryAddress: "100 Feet Road, Indiranagar, Bengaluru",
            subtotal,
            deliveryFee,
            taxes,
            total,
            etaMinutes: safeVegDish.prepMinutes + 12,
            createdAt,
            updatedAt: createdAt,
          })
          .onConflictDoNothing({ target: orders.id });

        await db
          .insert(orderItems)
          .values({
            id: `oi_seed_${idx}`,
            orderId: ordId,
            dishId: safeVegDish.id,
            dishName: safeVegDish.name,
            unitPrice: safeVegDish.price,
            quantity: 1,
            lineTotal: safeVegDish.price,
          })
          .onConflictDoNothing({ target: orderItems.id });

        await db
          .insert(orderEvents)
          .values([
            {
              id: `oe_seed_${idx}_1`,
              orderId: ordId,
              status: "PLACED",
              message: "Order received by Chaat Hub 1",
              createdAt,
            },
            {
              id: `oe_seed_${idx}_2`,
              orderId: ordId,
              status: "DELIVERED",
              message: "Delivered to Indiranagar, Bengaluru",
              createdAt: new Date(createdAt.getTime() + 1_800_000),
            },
          ])
          .onConflictDoNothing({ target: orderEvents.id });
      }
    }
  }

  console.log("Seed complete.");
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
