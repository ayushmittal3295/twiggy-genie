import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { clearCartForUser, viewCartForUser } from "@/services/cart";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const cart = await viewCartForUser(auth.user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const cart = await clearCartForUser(auth.user);
    return NextResponse.json(cart);
  } catch (err) {
    return handleApiError(err);
  }
}
