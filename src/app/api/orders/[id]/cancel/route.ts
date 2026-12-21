import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { cancelOrderForUser } from "@/services/orders";

const CancelSchema = z.object({
  reason: z.string().max(240).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = CancelSchema.safeParse(body);
    const result = await cancelOrderForUser(
      auth.user,
      id,
      parsed.success ? parsed.data.reason : undefined
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
