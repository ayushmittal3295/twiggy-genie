import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { updateCartItemForUser } from "@/services/cart";

const PatchQtySchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const { dishId } = await context.params;
    const body = await request.json();
    const parsed = PatchQtySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid quantity." } },
        { status: 400 }
      );
    }

    const cart = await updateCartItemForUser(auth.user, dishId, parsed.data.quantity);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
