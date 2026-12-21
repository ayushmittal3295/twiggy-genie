import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { listOrdersForUser, placeOrderForUser } from "@/services/orders";

const PlaceOrderSchema = z.object({
  confirmationId: z.string().min(1),
  confirmHighValue: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const orders = await listOrdersForUser(auth.user);
    return NextResponse.json({ orders });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const parsed = PlaceOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "CONFIRMATION_REQUIRED",
            message: "place_order requires a valid confirmationId from preview_order.",
          },
        },
        { status: 400 }
      );
    }

    const order = await placeOrderForUser(auth.user, parsed.data);
    return NextResponse.json(order, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
