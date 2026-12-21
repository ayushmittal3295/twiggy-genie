import { tool } from "ai";
import { z } from "zod";
import type { UserRow } from "@/db/schema";
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  UpdateCartItemInputSchema,
} from "@/mcp/schemas";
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

function formatToolError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    };
  }
  return {
    ok: false,
    error: {
      code: "TOOL_ERROR",
      message: err instanceof Error ? err.message : "Tool execution failed.",
    },
  };
}

/**
 * Shared Vercel AI SDK tool definitions bound to an authenticated user.
 * Calls the exact same Commerce service layer and code-level guardrails as /mcp.
 */
export function buildGenieTools(user: UserRow) {
  return {
    search_restaurants: tool({
      description:
        "Search open restaurants and safe matching dishes in the user's city. Automatically respects the user's diet, allergens, and calculates ETA = prep time + distance travel.",
      parameters: z.object(SearchRestaurantsInputSchema),
      execute: async (args) => {
        try {
          const res = await searchRestaurantsForUser(user, args);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    get_menu: tool({
      description:
        "Get a restaurant's menu by restaurantId (e.g. R001). Each dish is annotated with eligibleForUser and guardrailReasons.",
      parameters: z.object(GetMenuInputSchema),
      execute: async (args) => {
        try {
          const res = await getMenuForUser(user, args);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    add_to_cart: tool({
      description:
        "Add a dish to the user's cart. Strictly enforces diet, allergen, and closed-restaurant guardrails in code.",
      parameters: z.object(AddToCartInputSchema),
      execute: async (args) => {
        try {
          const res = await addToCartForUser(user, args);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    update_cart_item: tool({
      description:
        "Update the quantity of a dish already in the cart (set quantity=0 to remove it).",
      parameters: z.object(UpdateCartItemInputSchema),
      execute: async (args) => {
        try {
          const res = await updateCartItemForUser(user, args.dishId, args.quantity);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    clear_cart: tool({
      description: "Remove all items from the user's cart.",
      parameters: z.object({}),
      execute: async () => {
        try {
          const res = await clearCartForUser(user);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    view_cart: tool({
      description:
        "View the user's current cart, subtotal, delivery fee, GST, total, ETA, budget warning, and >₹2,000 high-value confirmation flag.",
      parameters: z.object({}),
      execute: async () => {
        try {
          const res = await viewCartForUser(user);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    preview_order: tool({
      description:
        "Generate a server-verified order preview and single-use confirmationId. Always show this preview to the user and wait for explicit approval before calling place_order.",
      parameters: z.object(PreviewOrderInputSchema),
      execute: async (args) => {
        try {
          const res = await previewOrderForUser(user, args);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    place_order: tool({
      description:
        "Place an order. Never succeeds without a valid, unexpired confirmationId from preview_order and explicit user confirmation (and confirmHighValue=true for orders > ₹2,000).",
      parameters: z.object(PlaceOrderInputSchema),
      execute: async (args) => {
        try {
          const res = await placeOrderForUser(user, args);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    track_order: tool({
      description:
        "Track an order through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.",
      parameters: z.object(TrackOrderInputSchema),
      execute: async (args) => {
        try {
          const res = await trackOrderForUser(user, args.orderId);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),

    cancel_order: tool({
      description:
        "Cancel an order belonging to the user. Only allowed while in PLACED or ACCEPTED status.",
      parameters: z.object(CancelOrderInputSchema),
      execute: async (args) => {
        try {
          const res = await cancelOrderForUser(user, args.orderId, args.reason);
          return { ok: true, ...res };
        } catch (err) {
          return formatToolError(err);
        }
      },
    }),
  };
}
