"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Plus,
  Radio,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import type { PublicUserProfile } from "@/lib/auth";
import type { GroupOrderDetail } from "@/services/group-orders";
import { cn, formatINR } from "@/lib/utils";

const ALLERGEN_OPTIONS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

type DietChoice = "veg" | "jain" | "eggetarian" | "nonveg";

export default function GroupOrderRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = (params?.code ?? "").toUpperCase();

  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [group, setGroup] = useState<GroupOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState<string | null>(null);

  // Friend profile (saved locally so friends don't retype)
  const [friendName, setFriendName] = useState("");
  const [friendDiet, setFriendDiet] = useState<DietChoice>("veg");
  const [friendAllergens, setFriendAllergens] = useState<string[]>([]);
  const [menuQuery, setMenuQuery] = useState("");
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("twiggy_group_guest");
      if (saved) {
        const parsed = JSON.parse(saved) as {
          name?: string;
          diet?: DietChoice;
          allergens?: string[];
        };
        if (parsed.name) setFriendName(parsed.name);
        if (parsed.diet) setFriendDiet(parsed.diet);
        if (Array.isArray(parsed.allergens)) setFriendAllergens(parsed.allergens);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        "twiggy_group_guest",
        JSON.stringify({ name: friendName, diet: friendDiet, allergens: friendAllergens })
      );
    } catch {}
  }, [friendName, friendDiet, friendAllergens]);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d) => {
        if (d.user) {
          setUser(d.user);
          setFriendName((prev) => prev || d.user.name.split(" ")[0]);
          setFriendDiet((prev) => prev || d.user.diet);
        }
      })
      .finally(() => setAuthLoading(false));
  }, []);

  const loadGroup = useCallback(async () => {
    if (!code) return;
    try {
      const res = await fetch(`/api/groups/${code}`, { cache: "no-store" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setNotFound(data?.error?.message ?? "Group order not found.");
        return;
      }
      setGroup(await res.json());
      setNotFound(null);
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    loadGroup();
    const timer = setInterval(loadGroup, 5000);
    return () => clearInterval(timer);
  }, [loadGroup]);

  async function addDish(dishId: string) {
    setFeedback(null);
    if (!friendName.trim()) {
      setFeedback({ type: "err", text: "Enter your name first so the bill split tracks your item!" });
      return;
    }
    setBusyDishId(dishId);
    try {
      const res = await fetch(`/api/groups/${code}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          participantName: friendName.trim(),
          participantDiet: friendDiet,
          participantAllergens: friendAllergens,
          dishId,
          quantity: 1,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: data?.error?.message ?? "Dish blocked by safety guardrails.",
        });
        return;
      }
      setGroup(data);
      setFeedback({ type: "ok", text: `Added ${dishId} for ${friendName.trim()}!` });
    } finally {
      setBusyDishId(null);
    }
  }

  async function removeItem(itemId: string) {
    const res = await fetch(`/api/groups/${code}/items/${itemId}`, { method: "DELETE" });
    if (res.ok) {
      setGroup(await res.json());
    }
  }

  async function importToHostCart() {
    setImporting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/groups/${code}/import`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: data?.error?.message ?? "Unable to import group order.",
        });
        return;
      }
      router.push("/");
    } finally {
      setImporting(false);
    }
  }

  function copyShareLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const isHost = Boolean(user && group && user.id === group.hostUserId);
  const filteredMenu = (group?.menu ?? []).filter((d) =>
    menuQuery.trim()
      ? d.name.toLowerCase().includes(menuQuery.trim().toLowerCase())
      : true
  );

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={user} authLoading={authLoading} />
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {loading ? (
          <div className="flex justify-center py-20 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-500" />
            Loading group order room...
          </div>
        ) : notFound || !group ? (
          <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm font-semibold text-stone-800">{notFound ?? "Group not found"}</p>
            <Link
              href="/group"
              className="mt-4 inline-flex rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Back to Group Orders
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Room Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 font-mono text-xs font-bold text-orange-700">
                    <Users className="h-3 w-3" />
                    {group.code}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                      group.status === "OPEN"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-stone-100 text-stone-600"
                    )}
                  >
                    {group.status}
                  </span>
                  {group.status === "OPEN" && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                      <Radio className="h-3 w-3 animate-pulse-soft" />
                      Auto-syncing
                    </span>
                  )}
                </div>
                <h1 className="mt-1.5 text-xl font-bold text-stone-900">{group.title}</h1>
                <p className="text-xs text-stone-500">
                  Hosted by <strong>{group.hostName}</strong> ·{" "}
                  <strong>{group.restaurant.name}</strong> ({group.restaurant.cuisine} ·{" "}
                  {group.restaurant.city})
                </p>
              </div>

              <button
                onClick={copyShareLink}
                className="inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Link Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Share Link With Friends
                  </>
                )}
              </button>
            </div>

            {feedback && (
              <div
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium",
                  feedback.type === "ok"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                )}
              >
                {feedback.type === "ok" ? (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                {feedback.text}
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
              {/* Left: Friend Safety Profile + Menu */}
              <div className="space-y-4">
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center gap-2 text-xs font-bold text-stone-900">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Your Personal Safety Profile (No login needed — enforced in code!)
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      value={friendName}
                      onChange={(e) => setFriendName(e.target.value)}
                      placeholder="Your name (e.g. Priya)"
                      maxLength={60}
                      className="rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    />
                    <select
                      value={friendDiet}
                      onChange={(e) => setFriendDiet(e.target.value as DietChoice)}
                      className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Vegetarian</option>
                    </select>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] font-medium text-stone-500">
                      Allergens to block:
                    </span>
                    {ALLERGEN_OPTIONS.map((a) => {
                      const active = friendAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() =>
                            setFriendAllergens((prev) =>
                              prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                            )
                          }
                          className={cn(
                            "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition",
                            active
                              ? "border-rose-300 bg-rose-50 text-rose-700"
                              : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                          )}
                        >
                          {a.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Menu List */}
                <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-stone-900">
                      Menu ({filteredMenu.length} dishes)
                    </h2>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-stone-400" />
                      <input
                        value={menuQuery}
                        onChange={(e) => setMenuQuery(e.target.value)}
                        placeholder="Search dishes..."
                        className="w-48 rounded-lg border border-stone-200 py-1.5 pl-8 pr-2.5 text-xs focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <ul className="divide-y divide-stone-100">
                    {filteredMenu.map((dish) => (
                      <li
                        key={dish.id}
                        className="flex items-center justify-between gap-3 py-3"
                      >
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
                            <span className="truncate text-sm font-semibold text-stone-900">
                              {dish.name}
                            </span>
                            <span className="font-mono text-[10px] text-stone-400">
                              {dish.id}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                            <span className="font-semibold text-stone-800">
                              {formatINR(dish.price)}
                            </span>
                            <span>·</span>
                            <span>★ {dish.rating}</span>
                            {dish.jainFriendly && (
                              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                                Jain
                              </span>
                            )}
                            {dish.allergens.length > 0 && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800">
                                {dish.allergens.join(", ")}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          onClick={() => addDish(dish.id)}
                          disabled={group.status !== "OPEN" || busyDishId === dish.id}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-600 hover:text-white disabled:opacity-40"
                        >
                          {busyDishId === dish.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                          Add
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Right: Shared Cart & Bill Split */}
              <aside className="flex h-fit flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
                <div className="border-b border-stone-100 px-5 py-4">
                  <h2 className="text-sm font-bold text-stone-900">
                    Shared Cart & Bill Split
                  </h2>
                  <p className="text-[11px] text-stone-500">
                    {group.participants.length} friend
                    {group.participants.length === 1 ? "" : "s"} · {group.itemCount} item
                    {group.itemCount === 1 ? "" : "s"}
                  </p>
                </div>

                <div className="space-y-4 px-5 py-4">
                  {group.participants.length === 0 ? (
                    <div className="py-8 text-center text-xs text-stone-500">
                      Nobody has added a dish yet. Enter your name on the left and pick a dish!
                    </div>
                  ) : (
                    group.participants.map((p) => (
                      <div
                        key={p.participantName}
                        className="rounded-xl border border-stone-100 bg-stone-50/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-stone-900">
                              {p.participantName}
                            </div>
                            <div className="text-[10px] text-stone-500">
                              {p.diet}
                              {p.allergens.length > 0
                                ? ` · no ${p.allergens.join(", ")}`
                                : ""}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs font-bold text-orange-700">
                              {formatINR(p.estimatedShare)}
                            </div>
                            <div className="text-[10px] text-stone-400">est. share</div>
                          </div>
                        </div>

                        <ul className="mt-2 space-y-1 border-t border-stone-200/70 pt-2">
                          {p.items.map((item) => (
                            <li
                              key={item.itemId}
                              className="flex items-center justify-between gap-2 text-xs text-stone-700"
                            >
                              <span className="truncate">
                                {item.quantity}× {item.dishName}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-medium">
                                  {formatINR(item.lineTotal)}
                                </span>
                                {group.status === "OPEN" && (
                                  <button
                                    onClick={() => removeItem(item.itemId)}
                                    className="text-stone-400 hover:text-rose-600"
                                    title="Remove item"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  )}

                  {group.requiresHighValueConfirmation && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      Group total is above ₹{group.highValueThreshold.toLocaleString("en-IN")} — host will confirm explicitly at checkout.
                    </div>
                  )}
                </div>

                {group.itemCount > 0 && (
                  <div className="border-t border-stone-100 bg-stone-50/60 px-5 py-4 rounded-b-2xl">
                    <div className="space-y-1 text-xs text-stone-600">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span>{formatINR(group.subtotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Delivery fee</span>
                        <span>
                          {group.deliveryFee === 0 ? "FREE" : formatINR(group.deliveryFee)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Taxes (5% GST)</span>
                        <span>{formatINR(group.taxes)}</span>
                      </div>
                      <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-stone-900">
                        <span>Combined Total</span>
                        <span>{formatINR(group.total)}</span>
                      </div>
                    </div>

                    {isHost && group.status === "OPEN" && (
                      <button
                        onClick={importToHostCart}
                        disabled={importing}
                        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-orange-700 disabled:opacity-50"
                      >
                        {importing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" />
                        )}
                        Import to My Cart & Checkout
                      </button>
                    )}

                    {group.status === "IMPORTED" && (
                      <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-semibold text-emerald-700">
                        Imported into host cart!
                      </div>
                    )}
                  </div>
                )}
              </aside>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
