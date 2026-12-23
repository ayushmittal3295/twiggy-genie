import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { DietSchema } from "@/mcp/schemas";
import { addGroupOrderItem } from "@/services/group-orders";

const AddGroupItemSchema = z.object({
  participantName: z.string().min(1).max(60),
  participantDiet: DietSchema.default("veg"),
  participantAllergens: z.array(z.string()).default([]),
  dishId: z.string().min(1),
  quantity: z.number().int().min(1).max(25).default(1),
  notes: z.string().max(200).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const body = await request.json();
    const parsed = AddGroupItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Enter your name and a valid dish to add to the group order.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const updated = await addGroupOrderItem(code, parsed.data);
    return NextResponse.json(updated, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
