import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { addToCartForUser } from "@/services/cart";

const AddItemSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  notes: z.string().max(240).optional(),
  replaceCart: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const parsed = AddItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid cart item.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const cart = await addToCartForUser(auth.user, parsed.data);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
