"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Loader2,
  MapPin,
  Plus,
  Search,
  ShieldAlert,
  Star,
  Store,
  X,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import type { PublicUserProfile } from "@/lib/auth";
import { SUPPORTED_CITIES } from "@/lib/geo";
import { cn, formatINR } from "@/lib/utils";

interface RestaurantCard {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrustedNoteFiltered: boolean;
  rating: number;
  openHours: string;
  isOpen: boolean;
  distanceKm: number;
  etaMinutes: number;
  minDishPrice: number | null;
  matchingDishCount: number;
}

interface MenuDish {
  id: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  etaMinutes: number;
  rating: number;
  eligibleForUser: boolean;
  guardrailReasons: string[];
}

export default function BrowsePage() {
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [city, setCity] = useState("Bengaluru");
  const [cuisine, setCuisine] = useState("");
  const [query, setQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEta, setMaxEta] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [includeClosed, setIncludeClosed] = useState(true);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantCard[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedRest, setSelectedRest] = useState<RestaurantCard | null>(null);
  const [menu, setMenu] = useState<MenuDish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d) => {
        if (d.user) {
          setUser(d.user);
          setCity(d.user.city);
        }
      })
      .catch(() => {})
      .finally(() => setAuthLoading(false));
  }, []);

  const fetchRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("city", city);
      if (cuisine) params.set("cuisine", cuisine);
      if (query) params.set("query", query);
      if (maxPrice) params.set("maxPrice", maxPrice);
      if (maxEta) params.set("maxEta", maxEta);
      if (vegOnly) params.set("vegOnly", "true");
      if (includeClosed) params.set("includeClosed", "true");

      const res = await fetch(`/api/restaurants?${params.toString()}`);
      const data = await res.json();
      setRestaurants(data.restaurants ?? []);
      setCuisines(data.cuisines ?? []);
    } finally {
      setLoading(false);
    }
  }, [city, cuisine, query, maxPrice, maxEta, vegOnly, includeClosed]);

  useEffect(() => {
    fetchRestaurants();
  }, [fetchRestaurants]);

  async function openMenu(rest: RestaurantCard) {
    setSelectedRest(rest);
    setMenuLoading(true);
    try {
      const res = await fetch(`/api/restaurants/${rest.id}/menu`);
      const data = await res.json();
      setMenu(data.dishes ?? []);
    } finally {
      setMenuLoading(false);
    }
  }

  async function addDish(dishId: string) {
    setToast(null);
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId, quantity: 1 }),
    });
    const data = await res.json();
    if (!res.ok) {
      setToast({
        type: "err",
        text: data?.error?.message ?? "Sign in to add items to cart.",
      });
    } else {
      setToast({ type: "ok", text: `Added ${dishId} to cart! Total: ${formatINR(data.total)}` });
    }
  }

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={user} authLoading={authLoading} />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">
              Browse Restaurants
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              ETA = dish prep time + Haversine distance travel time. Guardrails run on every add.
            </p>
          </div>
          {toast && (
            <div
              className={cn(
                "rounded-xl border px-4 py-2 text-xs font-medium shadow-sm",
                toast.type === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              )}
            >
              {toast.text}
            </div>
          )}
        </div>

        {/* Filters */}
        <div className="mb-6 grid gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dish or restaurant..."
              className="w-full rounded-xl border border-stone-200 py-2 pl-9 pr-3 text-sm focus:border-orange-500 focus:outline-none"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          >
            <option value="all">All 6 Cities</option>
            {SUPPORTED_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          >
            <option value="">All Cuisines</option>
            {cuisines.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max price (₹)"
            className="rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          />
          <input
            type="number"
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max ETA (min)"
            className="rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-6">
            <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="accent-emerald-600"
              />
              Veg only
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
              <input
                type="checkbox"
                checked={includeClosed}
                onChange={(e) => setIncludeClosed(e.target.checked)}
                className="accent-orange-600"
              />
              Show closed restaurants
            </label>
          </div>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-20 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-500" />
            Loading restaurants...
          </div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white py-16 text-center text-sm text-stone-500">
            No matching restaurants found. Try relaxing your filters.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => openMenu(r)}
                className={cn(
                  "flex flex-col rounded-2xl border bg-white p-5 text-left shadow-sm transition hover:border-orange-300 hover:shadow-md",
                  r.isOpen ? "border-stone-200" : "border-stone-200 opacity-70"
                )}
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-semibold text-stone-400">
                        {r.id}
                      </span>
                      {!r.isOpen && (
                        <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-600">
                          CLOSED
                        </span>
                      )}
                      {r.untrustedNoteFiltered && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <ShieldAlert className="h-3 w-3" />
                          Injection scrubbed
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-bold text-stone-900">{r.name}</h3>
                    <div className="text-xs text-stone-500">
                      {r.cuisine} · {r.city}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700">
                    <Star className="h-3 w-3 fill-emerald-600 text-emerald-600" />
                    {r.rating}
                  </span>
                </div>

                <p className="mt-2.5 line-clamp-2 text-xs text-stone-600">{r.description}</p>

                <div className="mt-4 flex w-full items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-orange-500" />
                    {r.etaMinutes} min
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-stone-400" />
                    {r.distanceKm} km
                  </span>
                  <span className="font-semibold text-stone-900">
                    {r.minDishPrice !== null ? `From ${formatINR(r.minDishPrice)}` : "View menu"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>

      {/* Menu Drawer Modal */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]">
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-stone-200 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <Store className="h-4 w-4 text-orange-600" />
                  <span className="font-mono text-xs text-stone-500">{selectedRest.id}</span>
                  {!selectedRest.isOpen && (
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      CLOSED — Orders Blocked
                    </span>
                  )}
                </div>
                <h2 className="mt-1 text-lg font-bold text-stone-900">
                  {selectedRest.name}
                </h2>
                <p className="text-xs text-stone-500">
                  {selectedRest.cuisine} · Hours {selectedRest.openHours} · ETA{" "}
                  {selectedRest.etaMinutes} min
                </p>
              </div>
              <button
                onClick={() => setSelectedRest(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {menuLoading ? (
                <div className="flex justify-center py-14 text-sm text-stone-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading menu...
                </div>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {menu.map((dish) => (
                    <li key={dish.id} className="flex items-start justify-between gap-4 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-block h-2.5 w-2.5 shrink-0 rounded-sm border",
                              dish.vegType === "veg"
                                ? "border-emerald-600 bg-emerald-500"
                                : dish.vegType === "egg"
                                ? "border-amber-600 bg-amber-500"
                                : "border-rose-600 bg-rose-500"
                            )}
                          />
                          <span className="text-sm font-semibold text-stone-900">
                            {dish.name}
                          </span>
                          <span className="font-mono text-[10px] text-stone-400">
                            {dish.id}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                          <span className="font-semibold text-stone-800">
                            {formatINR(dish.price)}
                          </span>
                          <span>·</span>
                          <span>{dish.etaMinutes} min</span>
                          <span>·</span>
                          <span>★ {dish.rating}</span>
                          {dish.jainFriendly && (
                            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                              Jain
                            </span>
                          )}
                          {dish.allergens.length > 0 && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">
                              Contains: {dish.allergens.join(", ")}
                            </span>
                          )}
                        </div>
                        {!dish.eligibleForUser && dish.guardrailReasons.length > 0 && (
                          <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-rose-700">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                            {dish.guardrailReasons[0]}
                          </div>
                        )}
                      </div>

                      <button
                        onClick={() => addDish(dish.id)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                          dish.eligibleForUser
                            ? "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-600 hover:text-white"
                            : "border-stone-200 bg-stone-100 text-stone-500 hover:bg-rose-50 hover:text-rose-700"
                        )}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {dish.eligibleForUser ? "Add" : "Test Guard"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
