export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  "new delhi": { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

export function normalizeCity(city: string): string {
  const clean = city.trim();
  const key = clean.toLowerCase();
  if (key === "bangalore") return "Bengaluru";
  if (key === "new delhi") return "Delhi";
  const found = SUPPORTED_CITIES.find((c) => c.toLowerCase() === key);
  return found ?? clean;
}

export function getCityCenter(city: string): { lat: number; lng: number } {
  const key = city.trim().toLowerCase();
  return CITY_CENTERS[key] ?? CITY_CENTERS.bengaluru;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

/**
 * Travel time model for Indian metro traffic:
 * 5 min dispatch/handoff buffer + 3.0 min/km urban rider average (capped reasonably).
 */
export function estimateTravelMinutes(distanceKm: number): number {
  const clampedKm = Math.max(0, Math.min(distanceKm, 25));
  return Math.round(5 + clampedKm * 3);
}

/**
 * Delivery ETA = prep time + distance-based travel time.
 */
export function computeEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restaurantLat: number,
  restaurantLng: number
): { etaMinutes: number; distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineDistanceKm(userLat, userLng, restaurantLat, restaurantLng);
  const travelMinutes = estimateTravelMinutes(distanceKm);
  return {
    etaMinutes: Math.max(1, Math.round(prepMinutes) + travelMinutes),
    distanceKm,
    travelMinutes,
  };
}
