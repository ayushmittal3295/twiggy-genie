import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { restaurants } from "@/db/schema";

export async function GET() {
  try {
    const db = getDb();
    const rows = await db.select({ id: restaurants.id }).from(restaurants);
    return NextResponse.json({
      ok: true,
      service: "twiggy-genie",
      restaurantCount: rows.length,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 500 }
    );
  }
}
