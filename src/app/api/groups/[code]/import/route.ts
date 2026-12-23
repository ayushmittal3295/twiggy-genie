import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { importGroupOrderToHostCart } from "@/services/group-orders";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const { code } = await context.params;
    const result = await importGroupOrderToHostCart(auth.user, code);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
