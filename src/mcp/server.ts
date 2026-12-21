import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { UserRow } from "@/db/schema";
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  CartOutputSchema,
  GetMenuInputSchema,
  GetMenuOutputSchema,
  OrderStatusOutputSchema,
  PlaceOrderInputSchema,
  PlaceOrderOutputSchema,
  PreviewOrderInputSchema,
  PreviewOrderOutputSchema,
  SearchRestaurantsInputSchema,
  SearchRestaurantsOutputSchema,
  TrackOrderInputSchema,
  UpdateCartItemInputSchema,
} from "./schemas";
import { getMenuForUser, searchRestaurantsForUser } from "@/services/catalog";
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
import { CommerceError } from "@/services/errors";

function okResult<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

function errorResult(err: unknown) {
  const payload =
    err instanceof CommerceError
      ? {
          ok: false,
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        }
      : {
          ok: false,
          code: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : "Tool execution failed.",
        };

  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
  };
}

/**
 * Builds an isolated MCP Server instance scoped strictly to one authenticated user.
 * Registers all 8 required Twiggy Genie tools verbatim (+ 2 cart-editing helpers)
 * with explicit typed Zod inputSchema AND outputSchema.
 */
export function createTwiggyMcpServer(user: UserRow): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search Twiggy restaurants and matching safe dishes. Applies the user's diet/allergens automatically and computes delivery ETA = prep time + distance travel.",
      inputSchema: SearchRestaurantsInputSchema,
      outputSchema: SearchRestaurantsOutputSchema,
    },
    async (args) => {
      try {
        const res = await searchRestaurantsForUser(user, args);
        return okResult({ ok: true as const, ...res });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Get a restaurant's full menu by restaurantId (e.g. R001). Untrusted merchant descriptions are sanitized, and each dish includes eligibleForUser and guardrailReasons.",
      inputSchema: GetMenuInputSchema,
      outputSchema: GetMenuOutputSchema,
    },
    async (args) => {
      try {
        const res = await getMenuForUser(user, args);
        return okResult({ ok: true as const, ...res });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add Dish to Cart",
      description:
        "Add a dish (e.g. D0001) to the authenticated user's cart. Strictly enforces diet, allergen, and closed-restaurant guardrails in server code.",
      inputSchema: AddToCartInputSchema,
      outputSchema: CartOutputSchema,
    },
    async (args) => {
      try {
        const cart = await addToCartForUser(user, args);
        return okResult({ ok: true as const, ...cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description:
        "View the authenticated user's cart with item breakdown, subtotal, delivery fee, taxes, total, ETA, budget status, and >₹2,000 high-value flag.",
      inputSchema: {},
      outputSchema: CartOutputSchema,
    },
    async () => {
      try {
        const cart = await viewCartForUser(user);
        return okResult({ ok: true as const, ...cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate guardrails and generate a server-verified order preview with a single-use, unexpired confirmationId required by place_order.",
      inputSchema: PreviewOrderInputSchema,
      outputSchema: PreviewOrderOutputSchema,
    },
    async (args) => {
      try {
        const preview = await previewOrderForUser(user, args);
        return okResult({ ok: true as const, ...preview });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order. Never succeeds without a valid, unexpired, single-use confirmationId from preview_order (and confirmHighValue=true for totals above ₹2,000).",
      inputSchema: PlaceOrderInputSchema,
      outputSchema: PlaceOrderOutputSchema,
    },
    async (args) => {
      try {
        const placed = await placeOrderForUser(user, args);
        return okResult({ ok: true as const, ...placed });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Track an order owned by the authenticated user through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.",
      inputSchema: TrackOrderInputSchema,
      outputSchema: OrderStatusOutputSchema,
    },
    async (args) => {
      try {
        const tracked = await trackOrderForUser(user, args.orderId);
        return okResult({ ok: true as const, ...tracked });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order owned by the authenticated user while it is still in PLACED or ACCEPTED status.",
      inputSchema: CancelOrderInputSchema,
      outputSchema: OrderStatusOutputSchema,
    },
    async (args) => {
      try {
        const cancelled = await cancelOrderForUser(user, args.orderId, args.reason);
        return okResult({ ok: true as const, ...cancelled });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  // Helpful multi-turn cart editing tools (in addition to all 8 required tools)
  server.registerTool(
    "update_cart_item",
    {
      title: "Update Cart Item",
      description:
        "Update the quantity of a dish in the authenticated user's cart (set quantity=0 to remove).",
      inputSchema: UpdateCartItemInputSchema,
      outputSchema: CartOutputSchema,
    },
    async (args) => {
      try {
        const cart = await updateCartItemForUser(user, args.dishId, args.quantity);
        return okResult({ ok: true as const, ...cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "clear_cart",
    {
      title: "Clear Cart",
      description: "Remove all items from the authenticated user's cart.",
      inputSchema: {},
      outputSchema: CartOutputSchema,
    },
    async () => {
      try {
        const cart = await clearCartForUser(user);
        return okResult({ ok: true as const, ...cart });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
