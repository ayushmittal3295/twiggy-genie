import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { getCityCenter } from "@/lib/geo";
import { handleApiError } from "@/lib/api-helpers";
import { getMenuForUser } from "@/services/catalog";
import type { VegType } from "@/db/schema";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const url = new URL(request.url);
    const user = await resolveRequestUser(request);
    const fallbackCoords = getCityCenter("Bengaluru");

    const effectiveUser = user ?? {
      lat: fallbackCoords.lat,
      lng: fallbackCoords.lng,
      diet: "nonveg" as const,
      allergens: [],
    };

    const parseNum = (k: string) => {
      const v = url.searchParams.get(k);
      if (!v) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const result = await getMenuForUser(effectiveUser, {
      restaurantId: id,
      query: url.searchParams.get("query") ?? undefined,
      vegType: (url.searchParams.get("vegType") as VegType) || undefined,
      jainOnly: url.searchParams.get("jainOnly") === "true",
      maxPrice: parseNum("maxPrice"),
      minSpiceLevel: parseNum("minSpice"),
      maxSpiceLevel: parseNum("maxSpice"),
      minRating: parseNum("minRating"),
      safeOnly: url.searchParams.get("safeOnly") === "true",
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
