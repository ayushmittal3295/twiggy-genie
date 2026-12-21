import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  issueToken,
  makeSessionCookieOptions,
  toPublicUser,
  verifyPassword,
} from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Enter a valid email and password." } },
        { status: 400 }
      );
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      return NextResponse.json(
        { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." } },
        { status: 401 }
      );
    }

    const { token, expiresAt } = await issueToken(user.id, "session", "Web Session");
    const response = NextResponse.json({ user: toPublicUser(user), token });
    response.cookies.set(makeSessionCookieOptions(expiresAt).name, token, makeSessionCookieOptions(expiresAt));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
