"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Plus,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import type { PublicUserProfile } from "@/lib/auth";
import { cn, formatINR } from "@/lib/utils";

interface GroupListItem {
  id: string;
  code: string;
  title: string;
  status: "OPEN" | "IMPORTED" | "CLOSED";
  restaurantName: string;
  restaurantCity: string;
  restaurantCuisine: string;
  participantCount: number;
  itemCount: number;
  total: number;
  sharePath: string;
  createdAt: string;
}

interface RestaurantOption {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
}

export default function GroupOrdersPage() {
  const router = useRouter();
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<GroupListItem[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [title, setTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");

  useEffect(() => {
    Promise.all([
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : { user: null })),
      fetch("/api/groups").then((r) => (r.ok ? r.json() : { groups: [] })),
    ])
      .then(async ([me, grp]) => {
        setUser(me.user);
        setGroups(grp.groups ?? []);
        const city = me.user?.city ?? "Bengaluru";
        const rRes = await fetch(`/api/restaurants?city=${encodeURIComponent(city)}&limit=30`);
        if (rRes.ok) {
          const rData = await rRes.json();
          const list = (rData.restaurants ?? []) as RestaurantOption[];
          setRestaurants(list);
          if (list[0]) setRestaurantId(list[0].id);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!restaurantId) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantId, title: title.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to create group order.");
        return;
      }
      router.push(data.sharePath);
    } catch {
      setError("Network error creating group order.");
    } finally {
      setCreating(false);
    }
  }

  function copyLink(code: string) {
    const url = `${window.location.origin}/group/${code}`;
    navigator.clipboard.writeText(url);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  }

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={user} authLoading={loading} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
            <Users className="h-3.5 w-3.5" />
            Shared Link Ordering
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-stone-900">
            Group Orders
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Start a room, share one link — friends add items with their own diet & allergen guardrails, no login required.
          </p>
        </div>

        {/* Join by code */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = joinCode.trim().toUpperCase();
            if (clean) router.push(`/group/${clean}`);
          }}
          className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
        >
          <span className="text-xs font-semibold text-stone-700">Have a room code?</span>
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="e.g. A7K2P9"
            maxLength={10}
            className="w-40 rounded-xl border border-stone-200 px-3 py-1.5 font-mono text-sm uppercase focus:border-orange-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
          >
            Join Room
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>

        {!loading && !user ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm text-stone-600">
              Sign in to <strong>host</strong> a group order (friends joining a shared link don&apos;t need an account!).
            </p>
            <Link
              href="/login"
              className="mt-4 inline-flex rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Sign in to Host
            </Link>
          </div>
        ) : loading ? (
          <div className="flex justify-center py-16 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-500" />
            Loading group orders...
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
            {/* Create Form */}
            <form
              onSubmit={handleCreate}
              className="h-fit space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
            >
              <h2 className="text-sm font-bold text-stone-900">Start a New Group Order</h2>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Group Name (optional)
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Friday Team Lunch"
                  maxLength={80}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Open Restaurant ({user?.city})
                </label>
                <select
                  value={restaurantId}
                  onChange={(e) => setRestaurantId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.cuisine} · ★ {r.rating})
                    </option>
                  ))}
                </select>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={creating || !restaurantId}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                Create Shareable Link
              </button>
            </form>

            {/* Existing Rooms */}
            <div className="space-y-3">
              <h2 className="text-sm font-bold text-stone-900">Your Hosted Rooms</h2>
              {groups.length === 0 ? (
                <div className="rounded-2xl border border-stone-200 bg-white py-12 text-center text-xs text-stone-500">
                  No group orders yet. Start one on the left and share the link!
                </div>
              ) : (
                groups.map((g) => (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-orange-600">
                          {g.code}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold",
                            g.status === "OPEN"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-stone-100 text-stone-600"
                          )}
                        >
                          {g.status}
                        </span>
                      </div>
                      <h3 className="mt-0.5 text-sm font-semibold text-stone-900">
                        {g.title}
                      </h3>
                      <p className="text-xs text-stone-500">
                        {g.restaurantName} · {g.participantCount} people · {g.itemCount} items ·{" "}
                        <span className="font-semibold text-stone-800">
                          {formatINR(g.total)}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => copyLink(g.code)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                      >
                        {copiedCode === g.code ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Link
                          </>
                        )}
                      </button>
                      <Link
                        href={g.sharePath}
                        className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-700"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
