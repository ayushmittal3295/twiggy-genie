import { NextResponse } from "next/server";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { getUserPreferenceMemory } from "@/services/preferences";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const memory = await getUserPreferenceMemory(auth.user);
    return NextResponse.json(memory);
  } catch (err) {
    return handleApiError(err);
  }
}
