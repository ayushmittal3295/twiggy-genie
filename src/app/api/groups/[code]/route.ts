import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-helpers";
import { getGroupOrderByCode } from "@/services/group-orders";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await context.params;
    const detail = await getGroupOrderByCode(code);
    return NextResponse.json(detail);
  } catch (err) {
    return handleApiError(err);
  }
}
