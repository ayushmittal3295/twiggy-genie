"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock,
  FastForward,
  PackageCheck,
  Receipt,
  Truck,
  XCircle,
  Radio,
} from "lucide-react";
import { cn, formatINR } from "@/lib/utils";

const STAGES = [
  { key: "PLACED", label: "Placed", icon: Receipt },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: ChefHat },
  { key: "OUT_FOR_DELIVERY", label: "On the way", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: PackageCheck },
] as const;

export interface OrderSnapshot {
  orderId: string;
  status: string;
  restaurantId: string;
  restaurantName: string;
  deliveryAddress: string;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  etaMinutes: number;
  canCancel: boolean;
  cancelReason?: string | null;
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  timeline: Array<{
    status: string;
    message: string;
    timestamp: string;
  }>;
}

export function OrderTrackingCard({
  orderId,
  initialOrder,
  compact = false,
  onOrderChange,
}: {
  orderId: string;
  initialOrder?: OrderSnapshot;
  compact?: boolean;
  onOrderChange?: (order: OrderSnapshot) => void;
}) {
  const [order, setOrder] = useState<OrderSnapshot | null>(initialOrder ?? null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const es = new EventSource(`/api/orders/${orderId}/stream`);

    es.onopen = () => setConnected(true);
    es.addEventListener("status", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as OrderSnapshot;
        setOrder(data);
        onOrderChange?.(data);
        if (data.status === "DELIVERED" || data.status === "CANCELLED") {
          setConnected(false);
          es.close();
        }
      } catch {}
    });
    es.addEventListener("heartbeat", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as {
          status: string;
          etaMinutes: number;
        };
        setOrder((prev) =>
          prev ? { ...prev, etaMinutes: data.etaMinutes, status: data.status } : prev
        );
      } catch {}
    });
    es.onerror = () => {
      setConnected(false);
      es.close();
    };

    return () => {
      setConnected(false);
      es.close();
    };
  }, [orderId, onOrderChange]);

  async function handleAdvance() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/advance`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Failed to advance status");
      setOrder(data);
      onOrderChange?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to advance");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by user from live tracker" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Cannot cancel order");
      setOrder(data);
      onOrderChange?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cannot cancel order");
    } finally {
      setBusy(false);
    }
  }

  if (!order) {
    return (
      <div className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-500">
        Connecting to live tracker for <span className="font-mono">{orderId}</span>...
      </div>
    );
  }

  const cancelled = order.status === "CANCELLED";
  const activeIdx = STAGES.findIndex((s) => s.key === order.status);

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-stone-500">
              {order.orderId}
            </span>
            {connected && !cancelled && order.status !== "DELIVERED" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                <Radio className="h-3 w-3 animate-pulse-soft" />
                Live SSE
              </span>
            )}
            {cancelled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                <XCircle className="h-3 w-3" />
                Cancelled
              </span>
            )}
          </div>
          <h4 className="mt-0.5 text-sm font-semibold text-stone-900">
            {order.restaurantName}
          </h4>
        </div>

        <div className="text-right">
          <div className="text-sm font-bold text-stone-900">
            {formatINR(order.total)}
          </div>
          {!cancelled && order.status !== "DELIVERED" && (
            <div className="flex items-center justify-end gap-1 text-xs text-orange-600 font-medium">
              <Clock className="h-3 w-3" />
              ETA {order.etaMinutes} min
            </div>
          )}
        </div>
      </div>

      {/* Stepper */}
      {!cancelled && (
        <div className="mt-4 grid grid-cols-5 gap-1">
          {STAGES.map((stage, idx) => {
            const Icon = stage.icon;
            const done = idx <= activeIdx;
            const current = idx === activeIdx;
            return (
              <div key={stage.key} className="flex flex-col items-center text-center">
                <div
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border transition-all",
                    current
                      ? "border-orange-500 bg-orange-500 text-white shadow-sm shadow-orange-200 ring-4 ring-orange-100"
                      : done
                      ? "border-emerald-500 bg-emerald-50 text-emerald-600"
                      : "border-stone-200 bg-stone-50 text-stone-400"
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <span
                  className={cn(
                    "mt-1.5 text-[10px] font-medium leading-tight",
                    current
                      ? "text-orange-700 font-semibold"
                      : done
                      ? "text-emerald-700"
                      : "text-stone-400"
                  )}
                >
                  {stage.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {!compact && order.items.length > 0 && (
        <div className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-700">
          {order.items.map((item) => (
            <div key={item.dishId} className="flex justify-between py-0.5">
              <span>
                {item.quantity}× {item.dishName}
              </span>
              <span className="font-medium">{formatINR(item.lineTotal)}</span>
            </div>
          ))}
          <div className="mt-1.5 border-t border-stone-200 pt-1.5 text-[11px] text-stone-500">
            Deliver to: {order.deliveryAddress}
          </div>
        </div>
      )}

      {error && (
        <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
          {error}
        </div>
      )}

      {!cancelled && order.status !== "DELIVERED" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={handleAdvance}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
          >
            <FastForward className="h-3.5 w-3.5 text-orange-500" />
            Advance stage (sim)
          </button>
          {order.canCancel && (
            <button
              onClick={handleCancel}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel order
            </button>
          )}
        </div>
      )}
    </div>
  );
}
