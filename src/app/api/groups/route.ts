import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import {
  createGroupOrderForHost,
  listGroupOrdersForHost,
} from "@/services/group-orders";

const CreateGroupSchema = z.object({
  restaurantId: z.string().min(1),
  title: z.string().max(80).optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const groups = await listGroupOrdersForHost(auth.user);
    return NextResponse.json({ groups });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const parsed = CreateGroupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Choose a valid restaurantId to start a group order.",
          },
        },
        { status: 400 }
      );
    }

    const created = await createGroupOrderForHost(auth.user, parsed.data);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
