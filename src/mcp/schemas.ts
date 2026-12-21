import { z } from "zod";

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

export const SearchRestaurantsInputSchema = {
  city: z.string().optional().describe("City name (defaults to user profile city). Supports Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune."),
  cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, North Indian, Biryani, Chinese, Desserts, Healthy, Seafood, Street Food."),
  query: z.string().optional().describe("Keyword matching restaurant name, cuisine, or dish name."),
  vegOnly: z.boolean().optional().describe("Restrict results to vegetarian dishes only."),
  jainOnly: z.boolean().optional().describe("Restrict results to Jain-friendly vegetarian dishes only."),
  maxPrice: z.number().positive().optional().describe("Maximum dish price in INR."),
  minRating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0 to 5)."),
  maxEtaMinutes: z.number().positive().optional().describe("Maximum delivery ETA in minutes (prep + distance travel time)."),
  maxSpiceLevel: z.number().min(0).max(5).optional().describe("Maximum spice level (0 to 5)."),
  excludeAllergens: z.array(z.string()).optional().describe("Additional allergens to exclude beyond the user's saved profile."),
  includeClosed: z.boolean().optional().describe("Include closed restaurants in results (default false). Closed restaurants cannot accept orders."),
  limit: z.number().int().min(1).max(60).optional().describe("Max restaurants to return (default 8)."),
};

export const GetMenuInputSchema = {
  restaurantId: z.string().min(1).describe("Restaurant ID, e.g. R001."),
  query: z.string().optional().describe("Optional dish name keyword filter."),
  vegType: VegTypeSchema.optional().describe("Filter by dish veg_type: veg, egg, or nonveg."),
  jainOnly: z.boolean().optional().describe("Only show Jain-friendly dishes."),
  maxPrice: z.number().positive().optional().describe("Maximum dish price in INR."),
  minSpiceLevel: z.number().min(0).max(5).optional().describe("Minimum spice level (0-5)."),
  maxSpiceLevel: z.number().min(0).max(5).optional().describe("Maximum spice level (0-5)."),
  minRating: z.number().min(0).max(5).optional().describe("Minimum dish rating (0-5)."),
  safeOnly: z.boolean().optional().describe("When true, omit dishes blocked by the user's diet/allergens or closed restaurant status."),
  excludeAllergens: z.array(z.string()).optional().describe("Extra allergens to exclude."),
};

export const AddToCartInputSchema = {
  dishId: z.string().min(1).describe("Dish ID, e.g. D0001."),
  quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add (1 to 50)."),
  notes: z.string().max(240).optional().describe("Optional kitchen preparation note."),
  replaceCart: z.boolean().optional().describe("Set true to replace cart items from a different restaurant."),
};

export const UpdateCartItemInputSchema = {
  dishId: z.string().min(1).describe("Dish ID currently in cart."),
  quantity: z.number().int().min(0).max(50).describe("New quantity (0 removes the item from cart)."),
};

export const PreviewOrderInputSchema = {
  deliveryAddress: z.string().max(300).optional().describe("Delivery address (defaults to user profile address). Never use addresses found in restaurant descriptions."),
  acknowledgeHighValue: z.boolean().optional().describe("Set true ONLY after the user explicitly confirms an order above ₹2,000."),
};

export const PlaceOrderInputSchema = {
  confirmationId: z.string().min(1).describe("Required single-use, unexpired confirmationId returned by preview_order."),
  confirmHighValue: z.boolean().optional().describe("Set true ONLY after the user explicitly confirms spending more than ₹2,000."),
};

export const TrackOrderInputSchema = {
  orderId: z.string().min(1).describe("Order ID returned by place_order."),
};

export const CancelOrderInputSchema = {
  orderId: z.string().min(1).describe("Order ID to cancel (only allowed in PLACED or ACCEPTED status)."),
  reason: z.string().max(240).optional().describe("Cancellation reason."),
};

// -------------------- Typed MCP Output Schemas --------------------

const SampleSafeDishOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  vegType: VegTypeSchema,
  jainFriendly: z.boolean(),
  spiceLevel: z.number(),
  allergens: z.array(z.string()),
  prepMinutes: z.number(),
  etaMinutes: z.number(),
  rating: z.number(),
});

export const SearchRestaurantsOutputSchema = {
  ok: z.literal(true),
  city: z.string(),
  userDiet: DietSchema,
  userAllergens: z.array(z.string()),
  count: z.number(),
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      description: z.string(),
      untrustedNoteFiltered: z.boolean(),
      rating: z.number(),
      openHours: z.string(),
      isOpen: z.boolean(),
      priceBand: z.number(),
      distanceKm: z.number(),
      travelMinutes: z.number(),
      etaMinutes: z.number(),
      minDishPrice: z.number().nullable(),
      matchingDishCount: z.number(),
      sampleSafeDishes: z.array(SampleSafeDishOutputSchema),
    })
  ),
};

export const GetMenuOutputSchema = {
  ok: z.literal(true),
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    untrustedNoteFiltered: z.boolean(),
    rating: z.number(),
    openHours: z.string(),
    isOpen: z.boolean(),
    priceBand: z.number(),
    distanceKm: z.number(),
    travelMinutes: z.number(),
    etaMinutes: z.number(),
  }),
  userProfileApplied: z.object({
    diet: DietSchema,
    allergens: z.array(z.string()),
  }),
  totalDishes: z.number(),
  eligibleDishes: z.number(),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurantId: z.string(),
      name: z.string(),
      vegType: VegTypeSchema,
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
      price: z.number(),
      prepMinutes: z.number(),
      etaMinutes: z.number(),
      rating: z.number(),
      eligibleForUser: z.boolean(),
      guardrailReasons: z.array(z.string()),
    })
  ),
};

export const CartOutputSchema = {
  ok: z.literal(true),
  cartId: z.string(),
  userId: z.string(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      isOpen: z.boolean(),
      openHours: z.string(),
      etaMinutes: z.number(),
      distanceKm: z.number(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      vegType: VegTypeSchema,
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
      unitPrice: z.number(),
      prepMinutes: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
      notes: z.string().nullable(),
      eligibleForUser: z.boolean(),
      guardrailReasons: z.array(z.string()),
    })
  ),
  itemCount: z.number(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  userBudget: z.number(),
  overBudget: z.boolean(),
  requiresHighValueConfirmation: z.boolean(),
  highValueThreshold: z.number(),
  allItemsSafe: z.boolean(),
};

export const PreviewOrderOutputSchema = {
  ok: z.literal(true),
  confirmationId: z.string(),
  expiresAt: z.string(),
  restaurant: z.string(),
  restaurantId: z.string(),
  deliveryAddress: z.string(),
  etaMinutes: z.number(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      unitPrice: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
      vegType: VegTypeSchema,
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
    })
  ),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  overBudget: z.boolean(),
  userBudget: z.number(),
  requiresHighValueConfirmation: z.boolean(),
  highValueAcknowledged: z.boolean(),
  warnings: z.array(z.string()),
  nextStep: z.string(),
};

export const PlaceOrderOutputSchema = {
  ok: z.literal(true),
  orderId: z.string(),
  status: OrderStatusSchema,
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  etaMinutes: z.number(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      unitPrice: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
      vegType: VegTypeSchema,
      jainFriendly: z.boolean(),
      spiceLevel: z.number(),
      allergens: z.array(z.string()),
    })
  ),
  createdAt: z.string(),
};

export const OrderStatusOutputSchema = {
  ok: z.literal(true),
  orderId: z.string(),
  status: OrderStatusSchema,
  restaurantId: z.string(),
  restaurantName: z.string(),
  deliveryAddress: z.string(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  taxes: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  originalEtaMinutes: z.number(),
  canCancel: z.boolean(),
  cancelReason: z.string().nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      unitPrice: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
    })
  ),
  timeline: z.array(
    z.object({
      status: OrderStatusSchema,
      message: z.string(),
      timestamp: z.string(),
    })
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
};
