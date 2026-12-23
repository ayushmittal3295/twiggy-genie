"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Sparkles,
  Store,
  Users,
  Package,
  Settings,
  LogOut,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import type { PublicUserProfile } from "@/lib/auth";
import { cn } from "@/lib/utils";

const DIET_LABELS: Record<string, { label: string; cls: string }> = {
  veg: { label: "Veg", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  jain: { label: "Jain", cls: "bg-teal-50 text-teal-700 border-teal-200" },
  eggetarian: { label: "Egg", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  nonveg: { label: "Non-Veg", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const NAV_ITEMS = [
  { href: "/", label: "Genie Chat", icon: Sparkles },
  { href: "/browse", label: "Browse", icon: Store },
  { href: "/group", label: "Group Order", icon: Users },
  { href: "/orders", label: "Orders", icon: Package },
  { href: "/settings", label: "MCP & Profile", icon: Settings },
];

export function Navbar({
  user,
  authLoading = false,
}: {
  user: PublicUserProfile | null;
  authLoading?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const dietBadge = user ? DIET_LABELS[user.diet] ?? DIET_LABELS.veg : null;

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-200">
              <span className="text-lg font-black leading-none">T</span>
            </div>
            <div className="leading-tight">
              <span className="block text-[15px] font-bold tracking-tight text-stone-900">
                Twiggy <span className="text-orange-600">Genie</span>
              </span>
              <span className="hidden text-[11px] font-medium text-stone-500 sm:block">
                MCP-powered ordering
              </span>
            </div>
          </Link>

          {user && (
            <nav className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active =
                  href === "/" ? pathname === "/" : pathname.startsWith(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-orange-50 text-orange-700"
                        : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {authLoading ? (
            <div className="h-8 w-24 animate-pulse rounded-lg bg-stone-100" />
          ) : user ? (
            <>
              <div className="hidden items-center gap-2 lg:flex">
                <span className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700">
                  <MapPin className="h-3 w-3 text-orange-500" />
                  {user.city}
                </span>
                {dietBadge && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold",
                      dietBadge.cls
                    )}
                  >
                    {dietBadge.label}
                  </span>
                )}
                {user.allergens.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700">
                    <ShieldCheck className="h-3 w-3" />
                    No {user.allergens.join(", ")}
                  </span>
                )}
              </div>

              <button
                onClick={handleLogout}
                title="Sign out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 hover:text-stone-900"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Nav */}
      {user && (
        <div className="flex items-center gap-1 overflow-x-auto border-t border-stone-100 px-3 py-1.5 md:hidden">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium",
                  active
                    ? "bg-orange-50 text-orange-700"
                    : "text-stone-600 hover:bg-stone-100"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}
