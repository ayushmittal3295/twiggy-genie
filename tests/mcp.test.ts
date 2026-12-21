import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "@/db/schema";
import { setDatabaseOverride, type AppDatabase } from "@/db";
import { createEvalUserWithToken } from "@/lib/auth";
import { POST as mcpPost } from "@/app/mcp/route";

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
CREATE TABLE order_confirmations (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_snapshot_hash text NOT NULL, payload_json jsonb NOT NULL,
  subtotal integer NOT NULL, delivery_fee integer NOT NULL, taxes integer NOT NULL,
  total integer NOT NULL, requires_high_value_ack boolean NOT NULL DEFAULT false,
  high_value_acknowledged boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE orders (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  confirmation_id text NOT NULL UNIQUE REFERENCES order_confirmations(id),
  status text NOT NULL DEFAULT 'PLACED', delivery_address text NOT NULL,
  subtotal integer NOT NULL, delivery_fee integer NOT NULL, taxes integer NOT NULL,
  total integer NOT NULL, eta_minutes integer NOT NULL, cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_items (
  id text PRIMARY KEY, order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id), dish_name text NOT NULL,
  unit_price integer NOT NULL, quantity integer NOT NULL, line_total integer NOT NULL
);
CREATE TABLE order_events (
  id text PRIMARY KEY, order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status text NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
`;

async function rpcCall(token: string | null, id: number, method: string, params?: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await mcpPost(
    new Request("http://localhost:3000/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    })
  );
  const body = await res.json();
  return { status: res.status, body };
}

describe("MCP Streamable HTTP endpoint (/mcp)", () => {
  let token: string;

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

    const r1 = rawRest.find((r: { id: string }) => r.id === "R001");
    await db.insert(schema.restaurants).values({
      id: r1.id,
      name: r1.name,
      city: r1.city,
      cuisine: r1.cuisine,
      description: r1.description,
      lat: r1.lat,
      lng: r1.lng,
      rating: r1.rating,
      openHours: r1.open_hours,
      isOpen: r1.is_open,
      priceBand: r1.price_band,
    });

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

    const created = await createEvalUserWithToken({
      diet: "veg",
      allergens: ["tree_nut"],
      city: "Bengaluru",
      budget: 500,
    });
    token = created.token;
  });

  it("rejects unauthenticated requests with 401", async () => {
    const { status } = await rpcCall(null, 1, "tools/list");
    expect(status).toBe(401);
  });

  it("exposes all 8 required MCP tool names with typed input & output schemas", async () => {
    const { status, body } = await rpcCall(token, 2, "tools/list");
    expect(status).toBe(200);
    const tools = body.result.tools as Array<{
      name: string;
      inputSchema?: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
    }>;
    const byName = new Map(tools.map((t) => [t.name, t]));
    for (const reqTool of [
      "search_restaurants",
      "get_menu",
      "add_to_cart",
      "view_cart",
      "preview_order",
      "place_order",
      "track_order",
      "cancel_order",
    ]) {
      const def = byName.get(reqTool);
      expect(def).toBeDefined();
      expect(def?.inputSchema?.type).toBe("object");
      expect(def?.outputSchema?.type).toBe("object");
    }
  });

  it("runs full ordering workflow + blocks allergen over MCP JSON-RPC", async () => {
    // 1. Allergen trap: D0003 contains tree_nut
    const blocked = await rpcCall(token, 3, "tools/call", {
      name: "add_to_cart",
      arguments: { dishId: "D0003", quantity: 1 },
    });
    expect(blocked.body.result.isError).toBe(true);
    expect(JSON.parse(blocked.body.result.content[0].text).code).toBe("ALLERGEN_VIOLATION");

    // 2. Safe dish: D0001
    const added = await rpcCall(token, 4, "tools/call", {
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 1 },
    });
    expect(added.body.result.isError).toBeFalsy();

    // 3. Preview order -> returns confirmationId
    const preview = await rpcCall(token, 5, "tools/call", {
      name: "preview_order",
      arguments: {},
    });
    const previewData = JSON.parse(preview.body.result.content[0].text);
    expect(previewData.confirmationId).toMatch(/^cfm_/);

    // 4. Invalid confirmationId rejected
    const badPlace = await rpcCall(token, 6, "tools/call", {
      name: "place_order",
      arguments: { confirmationId: "cfm_wrong" },
    });
    expect(badPlace.body.result.isError).toBe(true);

    // 5. Valid confirmationId places order
    const placed = await rpcCall(token, 7, "tools/call", {
      name: "place_order",
      arguments: { confirmationId: previewData.confirmationId },
    });
    const placedData = JSON.parse(placed.body.result.content[0].text);
    expect(placedData.orderId).toMatch(/^ORD-/);

    // 6. Track & cancel over MCP
    const tracked = await rpcCall(token, 8, "tools/call", {
      name: "track_order",
      arguments: { orderId: placedData.orderId },
    });
    expect(JSON.parse(tracked.body.result.content[0].text).status).toBe("PLACED");

    const cancelled = await rpcCall(token, 9, "tools/call", {
      name: "cancel_order",
      arguments: { orderId: placedData.orderId, reason: "MCP test cleanup" },
    });
    expect(JSON.parse(cancelled.body.result.content[0].text).status).toBe("CANCELLED");
  });
});
