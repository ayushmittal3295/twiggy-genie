import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-helpers";
import {
  buildSuggestion,
  classifyWeather,
  getSlotByHour,
  type WeatherMood,
} from "@/lib/suggestions";
import { getGreetingByHour } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const hinglish = url.searchParams.get("lang") === "hinglish";
  const user = auth.user;

  // IST offset (+05:30) for Indian cities
  const istHour = new Date(Date.now() + 5.5 * 3600_000).getUTCHours();
  const slot = getSlotByHour(istHour);
  const greeting = getGreetingByHour(istHour);

  let weather: {
    tempC: number;
    label: string;
    mood: WeatherMood;
    source: "open-meteo";
  } | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${user.lat}&longitude=${user.lng}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
    const res = await fetch(meteoUrl, {
      signal: controller.signal,
      next: { revalidate: 600 },
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      const tempC = data.current?.temperature_2m;
      const code = data.current?.weather_code;
      if (typeof tempC === "number" && typeof code === "number") {
        const cls = classifyWeather(code, tempC);
        weather = {
          tempC: Math.round(tempC),
          label: cls.label,
          mood: cls.mood,
          source: "open-meteo",
        };
      }
    }
  } catch {
    weather = null;
  }

  const suggestion = buildSuggestion(
    slot,
    weather?.mood ?? null,
    user.city,
    user.budget,
    hinglish
  );

  return NextResponse.json({
    city: user.city,
    greeting,
    slot,
    weather,
    suggestion,
  });
}
