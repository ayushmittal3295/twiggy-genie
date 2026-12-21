import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUserWithToken } from "@/lib/auth";
import { DietSchema } from "@/mcp/schemas";

const EvalTokenBodySchema = z.object({
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().positive().max(100_000).default(500),
  name: z.string().max(120).optional(),
  address: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  try {
    const raw = await request.json();
    const parsed = EvalTokenBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_PROFILE",
            message: "Invalid eval profile payload.",
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const { token, user } = await createEvalUserWithToken(parsed.data);
    return NextResponse.json(
      {
        token,
        userId: user.id,
        profile: {
          diet: user.diet,
          allergens: user.allergens,
          city: user.city,
          budget: user.budget,
          address: user.address,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/eval/token failed:", err);
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : "Failed to create eval token.",
        },
      },
      { status: 500 }
    );
  }
}
