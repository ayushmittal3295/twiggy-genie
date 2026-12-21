import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { trackOrderForUser } from "@/services/orders";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const { id } = await context.params;
    const order = await trackOrderForUser(auth.user, id, { advance: true });
    return NextResponse.json(order);
  } catch (err) {
    return handleApiError(err);
  }
}
