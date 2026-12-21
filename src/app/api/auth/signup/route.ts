import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  hashPassword,
  issueToken,
  makeSessionCookieOptions,
  normalizeAllergen,
  toPublicUser,
} from "@/lib/auth";
import { getCityCenter, normalizeCity } from "@/lib/geo";
import { randomId } from "@/lib/utils";
import { DietSchema } from "@/mcp/schemas";
import { handleApiError } from "@/lib/api-helpers";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(100),
  address: z.string().min(3).max(300),
  city: z.string().min(2).max(60).default("Bengaluru"),
  diet: DietSchema.default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().int().min(50).max(100_000).default(500),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid signup fields.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const db = getDb();
    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      return NextResponse.json(
        { error: { code: "EMAIL_EXISTS", message: "An account with this email already exists." } },
        { status: 409 }
      );
    }

    const city = normalizeCity(parsed.data.city);
    const coords = getCityCenter(city);
    const passwordHash = await hashPassword(parsed.data.password);
    const allergens = Array.from(
      new Set(parsed.data.allergens.map(normalizeAllergen).filter(Boolean))
    );

    const [created] = await db
      .insert(users)
      .values({
        id: randomId("usr", 8),
        email,
        passwordHash,
        name: parsed.data.name.trim(),
        address: parsed.data.address.trim(),
        city,
        lat: coords.lat,
        lng: coords.lng,
        diet: parsed.data.diet,
        allergens,
        budget: parsed.data.budget,
        isEvalUser: false,
      })
      .returning();

    const { token, expiresAt } = await issueToken(created.id, "session", "Web Session");
    const response = NextResponse.json(
      { user: toPublicUser(created), token },
      { status: 201 }
    );
    response.cookies.set(makeSessionCookieOptions(expiresAt).name, token, makeSessionCookieOptions(expiresAt));
    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
