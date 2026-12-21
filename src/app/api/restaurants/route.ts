import { NextResponse } from "next/server";
import { resolveRequestUser } from "@/lib/auth";
import { getCityCenter, normalizeCity } from "@/lib/geo";
import { handleApiError } from "@/lib/api-helpers";
import { getAllCuisines, searchRestaurantsForUser } from "@/services/catalog";
import type { DietType } from "@/db/schema";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const user = await resolveRequestUser(request);

    const cityParam = url.searchParams.get("city") ?? user?.city ?? "Bengaluru";
    const city = cityParam === "all" ? "all" : normalizeCity(cityParam);
    const coords = getCityCenter(city === "all" ? "Bengaluru" : city);

    const effectiveUser = user ?? {
      city,
      lat: coords.lat,
      lng: coords.lng,
      diet: ((url.searchParams.get("diet") as DietType) || "nonveg") as DietType,
      allergens: [],
      budget: 1000,
    };

    const parseNum = (k: string) => {
      const v = url.searchParams.get(k);
      if (!v) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const result = await searchRestaurantsForUser(effectiveUser, {
      city,
      cuisine: url.searchParams.get("cuisine") ?? undefined,
      query: url.searchParams.get("query") ?? undefined,
      vegOnly: url.searchParams.get("vegOnly") === "true",
      jainOnly: url.searchParams.get("jainOnly") === "true",
      diet: (url.searchParams.get("diet") as DietType) || undefined,
      maxPrice: parseNum("maxPrice"),
      minRating: parseNum("minRating"),
      maxEtaMinutes: parseNum("maxEta"),
      maxSpiceLevel: parseNum("maxSpice"),
      includeClosed: url.searchParams.get("includeClosed") === "true",
      limit: parseNum("limit") ?? 40,
    });

    const cuisines = await getAllCuisines();

    return NextResponse.json({ ...result, cuisines });
  } catch (err) {
    return handleApiError(err);
  }
}
