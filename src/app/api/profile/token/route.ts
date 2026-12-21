import { NextResponse } from "next/server";
import { z } from "zod";
import { issueToken } from "@/lib/auth";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";

const MintTokenSchema = z.object({
  label: z.string().min(1).max(80).default("Personal MCP Client"),
});

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = MintTokenSchema.safeParse(body);
    const label = parsed.success ? parsed.data.label : "Personal MCP Client";
    const { token, tokenId, expiresAt } = await issueToken(auth.user.id, "mcp", label);
    return NextResponse.json(
      {
        token,
        tokenId,
        label,
        expiresAt: expiresAt.toISOString(),
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
