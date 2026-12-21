import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { previewOrderForUser } from "@/services/orders";

const PreviewSchema = z.object({
  deliveryAddress: z.string().max(300).optional(),
  acknowledgeHighValue: z.boolean().optional(),
});

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = PreviewSchema.safeParse(body);
    const preview = await previewOrderForUser(auth.user, parsed.success ? parsed.data : {});
    return NextResponse.json(preview);
  } catch (err) {
    return handleApiError(err);
  }
}
