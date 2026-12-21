"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  ArrowRight,
  Loader2,
} from "lucide-react";
import type { CartView } from "@/services/cart";
import { cn, formatINR } from "@/lib/utils";

export function CartPanel({
  cart,
  loading,
  onCartUpdate,
  onPreviewClick,
}: {
  cart: CartView | null;
  loading: boolean;
  onCartUpdate: (next: CartView) => void;
  onPreviewClick: () => void;
}) {
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  async function updateQty(dishId: string, quantity: number) {
    setBusyDishId(dishId);
    try {
      const res = await fetch(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      });
      if (res.ok) {
        onCartUpdate(await res.json());
      }
    } finally {
      setBusyDishId(null);
    }
  }

  async function clearCart() {
    setClearing(true);
    try {
      const res = await fetch("/api/cart", { method: "DELETE" });
      if (res.ok) {
        onCartUpdate(await res.json());
      }
    } finally {
      setClearing(false);
    }
  }

  const budgetPct =
    cart && cart.userBudget > 0
      ? Math.min(100, Math.round((cart.total / cart.userBudget) * 100))
      : 0;

  return (
    <aside className="flex h-full flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-stone-900">Live Cart</h2>
            <p className="text-[11px] text-stone-500">
              {cart && cart.itemCount > 0
                ? `${cart.itemCount} item${cart.itemCount > 1 ? "s" : ""} · synced with MCP`
                : "Empty — ask Genie to add dishes"}
            </p>
          </div>
        </div>
        {cart && cart.items.length > 0 && (
          <button
            onClick={clearCart}
            disabled={clearing}
            title="Clear cart"
            className="rounded-lg p-1.5 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {loading && !cart ? (
          <div className="flex items-center justify-center py-12 text-sm text-stone-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading cart...
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-stone-700">Your cart is empty</p>
            <p className="mt-1 max-w-[220px] text-xs text-stone-500">
              Chat with Genie or browse restaurants to add allergy-safe dishes.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {cart.restaurant && (
              <div className="rounded-xl bg-stone-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-stone-900">
                      {cart.restaurant.name}
                    </div>
                    <div className="text-xs text-stone-500">
                      {cart.restaurant.cuisine} · {cart.restaurant.distanceKm} km away
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                    <Clock className="h-3 w-3" />
                    {cart.etaMinutes} min
                  </span>
                </div>
              </div>
            )}

            <ul className="divide-y divide-stone-100">
              {cart.items.map((item) => (
                <li key={item.dishId} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-block h-2.5 w-2.5 shrink-0 rounded-sm border",
                          item.vegType === "veg"
                            ? "border-emerald-600 bg-emerald-500"
                            : item.vegType === "egg"
                            ? "border-amber-600 bg-amber-500"
                            : "border-rose-600 bg-rose-500"
                        )}
                      />
                      <span className="truncate text-sm font-medium text-stone-900">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                      <span className="font-mono">{item.dishId}</span>
                      <span>·</span>
                      <span>{formatINR(item.unitPrice)}</span>
                      {item.jainFriendly && (
                        <span className="rounded bg-teal-50 px-1.5 py-0.2 text-[10px] font-medium text-teal-700">
                          Jain
                        </span>
                      )}
                      {item.spiceLevel > 0 && (
                        <span>{"🌶".repeat(Math.min(3, Math.ceil(item.spiceLevel / 2)))}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <div className="flex items-center rounded-lg border border-stone-200 bg-white">
                      <button
                        onClick={() => updateQty(item.dishId, item.quantity - 1)}
                        disabled={busyDishId === item.dishId}
                        className="p-1 text-stone-500 hover:bg-stone-50 hover:text-stone-900 disabled:opacity-40"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-semibold text-stone-900">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => updateQty(item.dishId, item.quantity + 1)}
                        disabled={busyDishId === item.dishId}
                        className="p-1 text-stone-500 hover:bg-stone-50 hover:text-stone-900 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="text-xs font-semibold text-stone-900">
                      {formatINR(item.lineTotal)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Safety badge */}
            {cart.allItemsSafe && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-800">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                Verified safe for your diet & allergen profile
              </div>
            )}

            {/* High value warning */}
            {cart.requiresHighValueConfirmation && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Order is above <strong>₹{cart.highValueThreshold.toLocaleString("en-IN")}</strong>.
                  Genie requires explicit second confirmation before placing.
                </span>
              </div>
            )}

            {/* Budget bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-stone-500">Default budget</span>
                <span
                  className={cn(
                    "font-semibold",
                    cart.overBudget ? "text-amber-700" : "text-emerald-700"
                  )}
                >
                  {formatINR(cart.total)} / {formatINR(cart.userBudget)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-stone-100">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    cart.overBudget ? "bg-amber-500" : "bg-emerald-500"
                  )}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Totals */}
      {cart && cart.items.length > 0 && (
        <div className="border-t border-stone-100 bg-stone-50/60 px-5 py-4 rounded-b-2xl">
          <div className="space-y-1.5 text-xs text-stone-600">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-medium text-stone-800">{formatINR(cart.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery fee {cart.deliveryFee === 0 ? "(Free ≥ ₹500)" : ""}</span>
              <span className="font-medium text-stone-800">
                {cart.deliveryFee === 0 ? "FREE" : formatINR(cart.deliveryFee)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Taxes (5% GST)</span>
              <span className="font-medium text-stone-800">{formatINR(cart.taxes)}</span>
            </div>
            <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-stone-900">
              <span>Total</span>
              <span>{formatINR(cart.total)}</span>
            </div>
          </div>

          <button
            onClick={onPreviewClick}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-orange-200 transition hover:bg-orange-700"
          >
            Preview order in chat
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </aside>
  );
}
