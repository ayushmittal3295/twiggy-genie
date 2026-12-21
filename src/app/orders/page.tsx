"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Package, Sparkles } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { OrderTrackingCard, type OrderSnapshot } from "@/components/OrderTrackingCard";
import type { PublicUserProfile } from "@/lib/auth";
import type { PreferenceMemory } from "@/services/preferences";
import { formatINR } from "@/lib/utils";

export default function OrdersPage() {
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [orders, setOrders] = useState<OrderSnapshot[]>([]);
  const [memory, setMemory] = useState<PreferenceMemory | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch("/api/auth/me").then((r) => (r.ok ? r.json() : { user: null })),
      fetch("/api/orders").then((r) => (r.ok ? r.json() : { orders: [] })),
      fetch("/api/preferences").then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([me, ord, pref]) => {
        setUser(me.user);
        setOrders(ord.orders ?? []);
        setMemory(pref);
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={user} authLoading={loading} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Your Orders</h1>
          <p className="mt-1 text-sm text-stone-500">
            Live order updates stream via SSE. Use &ldquo;Advance stage&rdquo; to step through the simulator.
          </p>
        </div>

        {!loading && !user ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm text-stone-600">Sign in to view your orders and live tracking.</p>
            <Link
              href="/login"
              className="mt-4 inline-flex rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Sign in
            </Link>
          </div>
        ) : loading ? (
          <div className="flex justify-center py-20 text-sm text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-orange-500" />
            Loading orders...
          </div>
        ) : (
          <div className="space-y-6">
            {memory && memory.usualDishes.length > 0 && (
              <div className="rounded-2xl border border-orange-200 bg-orange-50/50 p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-orange-900">
                  <Sparkles className="h-4 w-4 text-orange-600" />
                  Preference Memory (Your Usuals)
                </div>
                <p className="mt-1 text-xs text-orange-800/80">
                  Avg order {formatINR(memory.averageOrderTotal)} across {memory.totalOrders} past orders.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {memory.usualDishes.map((d) => (
                    <span
                      key={d.dishId}
                      className="rounded-full border border-orange-200 bg-white px-3 py-1 text-xs font-medium text-stone-800"
                    >
                      {d.dishName} · {d.restaurantName} ({d.timesOrdered}×)
                    </span>
                  ))}
                </div>
              </div>
            )}

            {orders.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-stone-200 bg-white py-16 text-center">
                <Package className="mb-3 h-8 w-8 text-stone-300" />
                <p className="text-sm font-medium text-stone-700">No orders yet</p>
                <Link
                  href="/"
                  className="mt-4 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  Order with Genie
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((ord) => (
                  <OrderTrackingCard key={ord.orderId} orderId={ord.orderId} initialOrder={ord} />
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
