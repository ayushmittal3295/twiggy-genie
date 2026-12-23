import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { removeGroupOrderItem } from "@/services/group-orders";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ code: string; itemId: string }> }
) {
  try {
    const { code, itemId } = await context.params;
    const updated = await removeGroupOrderItem(code, itemId);
    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
