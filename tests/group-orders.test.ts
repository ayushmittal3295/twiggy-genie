import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "@/db/schema";
import { setDatabaseOverride, type AppDatabase } from "@/db";
import { createEvalUserWithToken, resolveUserByToken } from "@/lib/auth";
import { viewCartForUser } from "@/services/cart";
import {
  addGroupOrderItem,
  createGroupOrderForHost,
  getGroupOrderByCode,
  importGroupOrderToHostCart,
  removeGroupOrderItem,
} from "@/services/group-orders";

const CREATE_TABLES_SQL = `
CREATE TABLE users (
  id text PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL,
  name text NOT NULL, address text NOT NULL, city text NOT NULL DEFAULT 'Bengaluru',
  lat double precision NOT NULL DEFAULT 12.9716, lng double precision NOT NULL DEFAULT 77.5946,
  diet text NOT NULL DEFAULT 'veg', allergens text[] NOT NULL DEFAULT '{}',
  budget integer NOT NULL DEFAULT 500, is_eval_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE api_tokens (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, label text NOT NULL DEFAULT 'Default token',
  token_type text NOT NULL DEFAULT 'session', created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz, expires_at timestamptz NOT NULL
);
CREATE TABLE restaurants (
  id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL,
  description text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL,
  rating double precision NOT NULL, open_hours text NOT NULL, is_open boolean NOT NULL DEFAULT true,
  price_band integer NOT NULL
);
CREATE TABLE dishes (
  id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name text NOT NULL, veg_type text NOT NULL, jain_friendly boolean NOT NULL DEFAULT false,
  spice_level integer NOT NULL DEFAULT 1, allergens text[] NOT NULL DEFAULT '{}',
  price integer NOT NULL, prep_minutes integer NOT NULL, rating double precision NOT NULL
);
CREATE TABLE carts (
  id text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cart_items (
  id text PRIMARY KEY, cart_id text NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1, notes text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(cart_id, dish_id)
);
CREATE TABLE group_orders (
  id text PRIMARY KEY, code text NOT NULL UNIQUE,
  host_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  title text NOT NULL DEFAULT 'Group Order', status text NOT NULL DEFAULT 'OPEN',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE group_order_items (
  id text PRIMARY KEY,
  group_order_id text NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
  participant_name text NOT NULL, participant_diet text NOT NULL DEFAULT 'veg',
  participant_allergens text[] NOT NULL DEFAULT '{}',
  dish_id text NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1, notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

describe("Group Orders via Shared Link", () => {
  let host: schema.UserRow;
  let stranger: schema.UserRow;

  beforeAll(async () => {
    const client = new PGlite();
    await client.exec(CREATE_TABLES_SQL);
    const db = drizzle(client, { schema }) as unknown as AppDatabase;
    setDatabaseOverride(db);

    const rawRest = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data/restaurants.json"), "utf8")
    );
    const rawDishes = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data/dishes.json"), "utf8")
    );

    for (const id of ["R001", "R013"]) {
      const r = rawRest.find((x: { id: string }) => x.id === id);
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

    for (const d of rawDishes.filter((x: { restaurant_id: string }) => x.restaurant_id === "R001")) {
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

    const h = await createEvalUserWithToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
      name: "Ananya",
    });
    const s = await createEvalUserWithToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 800,
      name: "Rohan",
    });
    host = (await resolveUserByToken(h.token))!;
    stranger = (await resolveUserByToken(s.token))!;
  });

  it("blocks closed restaurants from hosting a group order", async () => {
    await expect(
      createGroupOrderForHost(host, { restaurantId: "R013", title: "Closed Test" })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("enforces per-participant guardrails, computes bill splits, and restricts import to host", async () => {
    const grp = await createGroupOrderForHost(host, {
      restaurantId: "R001",
      title: "Team Lunch",
    });
    expect(grp.code).toHaveLength(6);

    // Veg + tree_nut friend blocked from nonveg D0002 and tree_nut D0003
    await expect(
      addGroupOrderItem(grp.code, {
        participantName: "Priya",
        participantDiet: "veg",
        participantAllergens: ["tree_nut"],
        dishId: "D0002",
      })
    ).rejects.toMatchObject({ code: "DIET_VIOLATION" });

    await expect(
      addGroupOrderItem(grp.code, {
        participantName: "Priya",
        participantDiet: "veg",
        participantAllergens: ["tree_nut"],
        dishId: "D0003",
      })
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });

    // Safe dish allowed for Priya (D0001 ₹343)
    await addGroupOrderItem(grp.code, {
      participantName: "Priya",
      participantDiet: "veg",
      participantAllergens: ["tree_nut"],
      dishId: "D0001",
      quantity: 1,
    });

    // Nonveg friend Kabir can add D0002 (₹286)
    const afterKabir = await addGroupOrderItem(grp.code, {
      participantName: "Kabir",
      participantDiet: "nonveg",
      participantAllergens: [],
      dishId: "D0002",
      quantity: 1,
    });

    expect(afterKabir.participants).toHaveLength(2);
    expect(afterKabir.subtotal).toBe(343 + 286);
    expect(
      afterKabir.participants.reduce((s, p) => s + p.estimatedShare, 0)
    ).toBeGreaterThanOrEqual(afterKabir.total - 1);

    // Remove and re-check works
    const priyaItemId = afterKabir.participants.find((p) => p.participantName === "Priya")!.items[0].itemId;
    const afterRemove = await removeGroupOrderItem(grp.code, priyaItemId);
    expect(afterRemove.itemCount).toBe(1);

    // Non-host cannot import
    await expect(importGroupOrderToHostCart(stranger, grp.code)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    // Host imports successfully & marks room IMPORTED
    const imported = await importGroupOrderToHostCart(host, grp.code);
    expect(imported.imported).toBe(true);
    expect(imported.hostProfileWarnings.length).toBeGreaterThan(0);

    const hostCart = await viewCartForUser(host);
    expect(hostCart.itemCount).toBe(1);

    const detail = await getGroupOrderByCode(grp.code);
    expect(detail.status).toBe("IMPORTED");
  });
});
