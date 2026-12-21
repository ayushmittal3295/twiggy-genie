import { NextResponse } from "next/server";
import { resolveRequestUser } from "./auth";
import type { UserRow } from "@/db/schema";
import { CommerceError } from "@/services/errors";

export function handleApiError(err: unknown) {
  if (err instanceof CommerceError) {
    return NextResponse.json(err.toJSON(), { status: err.status });
  }
  console.error("API error:", err);
  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Unexpected server error.",
      },
    },
    { status: 500 }
  );
}

export async function requireApiUser(
  request: Request
): Promise<{ user: UserRow; response?: never } | { user?: never; response: NextResponse }> {
  const user = await resolveRequestUser(request);
  if (!user) {
    return {
      response: NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Authentication required. Sign in or provide a Bearer token.",
          },
        },
        { status: 401 }
      ),
    };
  }
  return { user };
}
