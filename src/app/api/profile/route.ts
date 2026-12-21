import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { apiTokens, users } from "@/db/schema";
import { normalizeAllergen, toPublicUser } from "@/lib/auth";
import { getCityCenter, normalizeCity } from "@/lib/geo";
import { handleApiError, requireApiUser } from "@/lib/api-helpers";
import { DietSchema } from "@/mcp/schemas";

const UpdateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  address: z.string().min(3).max(300).optional(),
  city: z.string().min(2).max(60).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().min(50).max(100_000).optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  const db = getDb();
  const tokens = await db
    .select({
      id: apiTokens.id,
      label: apiTokens.label,
      tokenType: apiTokens.tokenType,
      createdAt: apiTokens.createdAt,
      lastUsedAt: apiTokens.lastUsedAt,
      expiresAt: apiTokens.expiresAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, auth.user.id))
    .orderBy(desc(apiTokens.createdAt));

  return NextResponse.json({
    profile: toPublicUser(auth.user),
    tokens: tokens.filter((t) => t.tokenType !== "session"),
  });
}

export async function PUT(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid profile fields.", details: parsed.error.flatten() } },
        { status: 400 }
      );
    }

    const db = getDb();
    const nextCity = parsed.data.city ? normalizeCity(parsed.data.city) : auth.user.city;
    const coords = parsed.data.city ? getCityCenter(nextCity) : { lat: auth.user.lat, lng: auth.user.lng };
    const nextAllergens = parsed.data.allergens
      ? Array.from(new Set(parsed.data.allergens.map(normalizeAllergen).filter(Boolean)))
      : auth.user.allergens;

    const [updated] = await db
      .update(users)
      .set({
        name: parsed.data.name?.trim() ?? auth.user.name,
        address: parsed.data.address?.trim() ?? auth.user.address,
        city: nextCity,
        lat: coords.lat,
        lng: coords.lng,
        diet: parsed.data.diet ?? auth.user.diet,
        allergens: nextAllergens,
        budget: parsed.data.budget ?? auth.user.budget,
        updatedAt: new Date(),
      })
      .where(eq(users.id, auth.user.id))
      .returning();

    return NextResponse.json({ profile: toPublicUser(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
