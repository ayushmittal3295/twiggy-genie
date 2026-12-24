export type WeatherMood = "rainy" | "hot" | "chilly" | "pleasant";
export type TimeSlot = "breakfast" | "lunch" | "evening" | "dinner" | "late";

export function classifyWeather(
  code: number,
  tempC: number
): { mood: WeatherMood; label: string } {
  // WMO weather codes: 51-67 drizzle/rain, 80-82 showers, 95-99 thunderstorm
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
    return { mood: "rainy", label: "Rainy" };
  }
  if (tempC >= 32) return { mood: "hot", label: "Hot" };
  if (tempC <= 18) return { mood: "chilly", label: "Chilly" };
  return { mood: "pleasant", label: "Pleasant" };
}

export function getSlotByHour(hour: number): TimeSlot {
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "evening";
  if (hour < 23) return "dinner";
  return "late";
}

export function buildSuggestion(
  slot: TimeSlot,
  mood: WeatherMood | null,
  city: string,
  budget: number,
  hinglish: boolean
): { headline: string; promptEn: string; promptHi: string; tag: string } {
  const cap = Math.min(Math.max(budget, 150), 400);

  if (mood === "rainy") {
    return {
      tag: "Rainy weather pick",
      headline: hinglish
        ? `${city} mein baarish hai — kuch garam aur spicy mangwayein?`
        : `Rainy skies in ${city} — craving something hot & spicy?`,
      promptEn: `It's raining in ${city} — suggest something hot and spicy under ₹${cap}`,
      promptHi: `${city} mein baarish ho rahi hai, kuch garam aur spicy ₹${cap} ke andar suggest karo`,
    };
  }
  if (mood === "hot") {
    return {
      tag: "Beat the heat",
      headline: hinglish
        ? `${city} mein garmi hai — kuch light ya dessert try karein?`
        : `Warm day in ${city} — how about something light or chilled?`,
      promptEn: `It's hot today — suggest a light meal or dessert under ₹${cap}`,
      promptHi: `Bahut garmi hai aaj, kuch light ya dessert ₹${cap} ke andar dikhao`,
    };
  }
  if (mood === "chilly") {
    return {
      tag: "Cozy weather pick",
      headline: hinglish
        ? `${city} mein thand hai — garam comfort food mangwayein?`
        : `Cool weather in ${city} — warm comfort food sounds great!`,
      promptEn: `It's chilly outside — warm comfort food under ₹${cap}`,
      promptHi: `Thand hai bahar, kuch garam comfort food ₹${cap} ke andar suggest karo`,
    };
  }

  switch (slot) {
    case "breakfast":
      return {
        tag: "Morning pick",
        headline: hinglish
          ? `Fresh breakfast ${city} mein ₹${cap} ke andar`
          : `Quick morning bite in ${city} under ₹${cap}`,
        promptEn: `Quick South Indian breakfast under ₹${cap} arriving fast`,
        promptHi: `Jaldi aane wala South Indian breakfast ₹${cap} ke andar dikhao`,
      };
    case "lunch":
      return {
        tag: "Lunch pick",
        headline: hinglish
          ? `Light & tasty lunch ${city} mein`
          : `Fresh lunch picks in ${city} under ₹${cap}`,
        promptEn: `A satisfying lunch under ₹${cap} arriving in 35 minutes`,
        promptHi: `35 min mein aane wala tasty lunch ₹${cap} ke andar batao`,
      };
    case "evening":
      return {
        tag: "Evening snack",
        headline: hinglish
          ? `Shaam ki bhookh — street food ya desserts?`
          : `Evening cravings — quick street food or desserts?`,
        promptEn: `Quick evening snack under ₹250`,
        promptHi: `Shaam ke liye kuch chatpata snack ₹250 ke andar dikhao`,
      };
    case "late":
      return {
        tag: "Late-night craving",
        headline: hinglish
          ? `Late night order — fast delivery options`
          : `Late-night cravings — fast-arriving open kitchens`,
        promptEn: `Quick comforting dinner under ₹${cap} arriving fast`,
        promptHi: `Raat ke liye fast delivery dinner ₹${cap} ke andar suggest karo`,
      };
    default:
      return {
        tag: "Dinner pick",
        headline: hinglish
          ? `Dinner idea ${city} mein ₹${cap} ke andar`
          : `Top-rated dinner picks in ${city} under ₹${cap}`,
        promptEn: `Top-rated dinner under ₹${cap} arriving soon`,
        promptHi: `Top-rated dinner ₹${cap} ke andar jaldi aane wala dikhao`,
      };
  }
}
