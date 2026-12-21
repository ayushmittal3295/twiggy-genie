"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface ToolInvocationLike {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  state: "partial-call" | "call" | "result";
  result?: unknown;
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Search restaurants",
  get_menu: "Inspect menu",
  add_to_cart: "Add to cart",
  update_cart_item: "Update cart item",
  clear_cart: "Clear cart",
  view_cart: "View cart",
  preview_order: "Preview order",
  place_order: "Place order",
  track_order: "Track order",
  cancel_order: "Cancel order",
};

export function ToolCallTrace({
  invocation,
}: {
  invocation: ToolInvocationLike;
}) {
  const [open, setOpen] = useState(false);

  const isDone = invocation.state === "result";
  const res = invocation.result as
    | { ok?: boolean; error?: { code?: string; message?: string }; count?: number; orderId?: string; confirmationId?: string; total?: number }
    | undefined;
  const isBlocked = isDone && res && res.ok === false;

  const summaryText = (() => {
    if (!isDone) return "Running...";
    if (isBlocked) return res?.error?.code ?? "Blocked";
    if (invocation.toolName === "search_restaurants" && typeof res?.count === "number") {
      return `${res.count} match${res.count === 1 ? "" : "es"}`;
    }
    if (invocation.toolName === "preview_order" && res?.confirmationId) {
      return `ID ${res.confirmationId.slice(0, 12)}…`;
    }
    if (invocation.toolName === "place_order" && res?.orderId) {
      return res.orderId;
    }
    if (typeof res?.total === "number") {
      return `₹${res.total}`;
    }
    return "OK";
  })();

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border text-xs transition",
        isBlocked
          ? "border-rose-200 bg-rose-50/70"
          : isDone
          ? "border-stone-200 bg-stone-50/80"
          : "border-orange-200 bg-orange-50/60"
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-black/[0.02]"
      >
        <div className="flex min-w-0 items-center gap-2">
          {!isDone ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-orange-600" />
          ) : isBlocked ? (
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          )}
          <Wrench className="h-3 w-3 shrink-0 text-stone-400" />
          <span className="truncate font-medium text-stone-800">
            {TOOL_LABELS[invocation.toolName] ?? invocation.toolName}
          </span>
          <span className="hidden font-mono text-[10px] text-stone-400 sm:inline">
            {invocation.toolName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
              isBlocked
                ? "bg-rose-100 text-rose-700"
                : isDone
                ? "bg-emerald-100 text-emerald-700"
                : "bg-orange-100 text-orange-700"
            )}
          >
            {summaryText}
          </span>
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-stone-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-stone-400" />
          )}
        </div>
      </button>

      {open && (
        <div className="space-y-2 border-t border-stone-200/70 bg-white p-3 font-mono text-[11px]">
          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              Input
            </div>
            <pre className="max-h-40 overflow-auto rounded-lg bg-stone-50 p-2 text-stone-700">
              {JSON.stringify(invocation.args, null, 2)}
            </pre>
          </div>
          {isDone && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Output
              </div>
              <pre
                className={cn(
                  "max-h-60 overflow-auto rounded-lg p-2",
                  isBlocked ? "bg-rose-50 text-rose-800" : "bg-stone-50 text-stone-700"
                )}
              >
                {JSON.stringify(invocation.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
