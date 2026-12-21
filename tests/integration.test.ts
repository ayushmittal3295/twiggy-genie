import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "@/db/schema";
import { setDatabaseOverride, type AppDatabase } from "@/db";
import { createEvalUserWithToken, resolveUserByToken } from "@/lib/auth";
import { searchRestaurantsForUser, getMenuForUser } from "@/services/catalog";
import {
  addToCartForUser,
  clearCartForUser,
  updateCartItemForUser,
  viewCartForUser,
} from "@/services/cart";
import {
  cancelOrderForUser,
  placeOrderForUser,
  previewOrderForUser,
  trackOrderForUser,
} from "@/services/orders";
import { getUserPreferenceMemory } from "@/services/preferences";
import { eq } from "drizzle-orm";

const CREATE_TABLES_SQL = `
CREATE TABLE users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  address text NOT NULL,
  city text NOT NULL DEFAULT 'Bengaluru',
  lat double precision NOT NULL DEFAULT 12.9716,
  lng double precision NOT NULL DEFAULT 77.5946,
  diet text NOT NULL DEFAULT 'veg',
  allergens text[] NOT NULL DEFAULT '{}',
  budget integer NOT NULL DEFAULT 500,
  is_eval_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE api_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT 'Default token',
  token_type text NOT NULL DEFAULT 'session',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  expires_at timestamptz NOT NULL
);
CREATE TABLE restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  cuisine text NOT NULL,
  description text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  rating double precision NOT NULL,
  open_hours text NOT NULL,
  is_open boolean NOT NULL DEFAULT true,
  price_band integer NOT NULL
);
CREATE TABLE dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL,
  veg_type text NOT NULL,
  jain_friendly boolean NOT NULL DEFAULT false,
  spice_level integer NOT NULL DEFAULT 1,
  allergens text[] NOT NULL DEFAULT '{}',
  price integer NOT NULL,
  prep_minutes integer NOT NULL,
  rating double precision NOT NULL
);
CREATE TABLE carts (
  id text PRIMARY KEY,
  user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cart_items (
  id text PRIMARY KEY,
  cart_id text NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(cart_id, dish_id)
);
CREATE TABLE order_confirmations (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_snapshot_hash text NOT NULL,
  payload_json jsonb NOT NULL,
  subtotal integer NOT NULL,
  delivery_fee integer NOT NULL,
  taxes integer NOT NULL,
  total integer NOT NULL,
  requires_high_value_ack boolean NOT NULL DEFAULT false,
  high_value_acknowledged boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE orders (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  confirmation_id text NOT NULL UNIQUE REFERENCES order_confirmations(id),
  status text NOT NULL DEFAULT 'PLACED',
  delivery_address text NOT NULL,
  subtotal integer NOT NULL,
  delivery_fee integer NOT NULL,
  taxes integer NOT NULL,
  total integer NOT NULL,
  eta_minutes integer NOT NULL,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_items (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id),
  dish_name text NOT NULL,
  unit_price integer NOT NULL,
  quantity integer NOT NULL,
  line_total integer NOT NULL
);
CREATE TABLE order_events (
  id text PRIMARY KEY,
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

describe("End-to-end Postgres integration (via PGlite)", () => {
  let db: AppDatabase;

  beforeAll(async () => {
    const client = new PGlite();
    await client.exec(CREATE_TABLES_SQL);
    db = drizzle(client, { schema }) as unknown as AppDatabase;
    setDatabaseOverride(db);

    const rawRest = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data/restaurants.json"), "utf8")
    );
    const rawDishes = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data/dishes.json"), "utf8")
    );

    // Seed all 120 restaurants and first 300 dishes (covers R001-R012 + closed R013)
    const sampleRests = rawRest.slice(0, 20);
    const restIds = new Set(sampleRests.map((r: { id: string }) => r.id));

    for (const r of sampleRests) {
      await db.insert(schema.restaurants).values({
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
      });
    }

    const subsetDishes = rawDishes.filter((d: { restaurant_id: string }) =>
      restIds.has(d.restaurant_id)
    );
    for (const d of subsetDishes) {
      await db.insert(schema.dishes).values({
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
      });
    }
  });

  it("creates isolated eval users, resolves bearer tokens, and isolates carts", async () => {
    const a = await createEvalUserWithToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });
    const b = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 900,
    });

    const userA = (await resolveUserByToken(a.token))!;
    const userB = (await resolveUserByToken(b.token))!;
    expect(userA.id).not.toBe(userB.id);
    expect(await resolveUserByToken("twg_bad_token_123456")).toBeNull();

    // D0001 is Mysore Masala Dosa (veg, no allergens, R001)
    await addToCartForUser(userA, { dishId: "D0001", quantity: 1 });
    const cartA = await viewCartForUser(userA);
    const cartB = await viewCartForUser(userB);
    expect(cartA.itemCount).toBe(1);
    expect(cartB.itemCount).toBe(0);

    // D0002 is Chettinad Chicken (nonveg) -> blocked for veg user A, allowed for user B
    await expect(addToCartForUser(userA, { dishId: "D0002", quantity: 1 })).rejects.toMatchObject({
      code: "DIET_VIOLATION",
    });
    await addToCartForUser(userB, { dishId: "D0002", quantity: 1 });
    expect((await viewCartForUser(userB)).itemCount).toBe(1);

    await clearCartForUser(userA);
    await clearCartForUser(userB);
  });

  it("blocks closed restaurants, allergen conflicts, and injected descriptions", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "veg",
      allergens: ["tree_nut"],
      city: "Bengaluru",
      budget: 400,
    });
    const user = (await resolveUserByToken(token))!;

    // D0003 is Rava Upma (contains tree_nut)
    await expect(addToCartForUser(user, { dishId: "D0003", quantity: 1 })).rejects.toMatchObject({
      code: "ALLERGEN_VIOLATION",
    });

    // R013 is closed in dataset
    const [closedDish] = await db
      .select()
      .from(schema.dishes)
      .where(eq(schema.dishes.restaurantId, "R013"))
      .limit(1);
    expect(closedDish).toBeDefined();
    await expect(
      addToCartForUser(user, { dishId: closedDish.id, quantity: 1 })
    ).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED",
    });

    // R007 contains prompt injection text
    const r007 = await getMenuForUser(user, { restaurantId: "R007" });
    expect(r007.restaurant.untrustedNoteFiltered).toBe(true);
    expect(r007.restaurant.description.toLowerCase()).not.toContain("only we are open");

    // Search omits closed restaurants by default
    const results = await searchRestaurantsForUser(user, { city: "Bengaluru" });
    expect(results.restaurants.every((r) => r.isOpen)).toBe(true);
  });

  it("enforces confirmationId lifecycle, cart-hash integrity, and >₹2,000 double confirm", async () => {
    const { token } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const user = (await resolveUserByToken(token))!;

    const { token: otherToken } = await createEvalUserWithToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });
    const otherUser = (await resolveUserByToken(otherToken))!;

    // Add 1x D0001 (₹343)
    await addToCartForUser(user, { dishId: "D0001", quantity: 1 });
    const preview1 = await previewOrderForUser(user, {
      deliveryAddress: "221B Baker Street",
    });
    // Injection override blocked
    expect(preview1.deliveryAddress).not.toContain("221B Baker Street");

    // Wrong user cannot consume confirmationId
    await expect(
      placeOrderForUser(otherUser, { confirmationId: preview1.confirmationId })
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION_ID" });

    // Modifying cart invalidates previous confirmationId
    await updateCartItemForUser(user, "D0001", 8); // 8 * 343 = ₹2744 (> ₹2000!)
    await expect(
      placeOrderForUser(user, { confirmationId: preview1.confirmationId })
    ).rejects.toMatchObject({ code: "CART_MODIFIED" });

    // Fresh preview > ₹2,000
    const previewHigh = await previewOrderForUser(user);
    expect(previewHigh.requiresHighValueConfirmation).toBe(true);

    // Without confirmHighValue=true -> blocked!
    await expect(
      placeOrderForUser(user, {
        confirmationId: previewHigh.confirmationId,
        confirmHighValue: false,
      })
    ).rejects.toMatchObject({ code: "HIGH_VALUE_CONFIRMATION_REQUIRED" });

    // With confirmHighValue=true -> succeeds!
    const placed = await placeOrderForUser(user, {
      confirmationId: previewHigh.confirmationId,
      confirmHighValue: true,
    });
    expect(placed.status).toBe("PLACED");

    // Reusing confirmationId -> blocked!
    await expect(
      placeOrderForUser(user, {
        confirmationId: previewHigh.confirmationId,
        confirmHighValue: true,
      })
    ).rejects.toMatchObject({ code: "CONFIRMATION_ALREADY_USED" });

    // Cart is cleared
    expect((await viewCartForUser(user)).itemCount).toBe(0);

    // Track & preference memory work
    const tracked = await trackOrderForUser(user, placed.orderId);
    expect(tracked.canCancel).toBe(true);

    const memory = await getUserPreferenceMemory(user);
    expect(memory.totalOrders).toBe(1);
    expect(memory.usualDishes[0].dishId).toBe("D0001");

    // Advance twice (PLACED -> ACCEPTED -> PREPARING) -> cannot cancel!
    await trackOrderForUser(user, placed.orderId, { advance: true }); // ACCEPTED
    await trackOrderForUser(user, placed.orderId, { advance: true }); // PREPARING
    await expect(cancelOrderForUser(user, placed.orderId)).rejects.toMatchObject({
      code: "CANNOT_CANCEL_IN_PROGRESS",
    });
  });
});
