import Link from "next/link";
import {
  ShieldCheck,
  Sparkles,
  Plug,
  Activity,
  ArrowRight,
  Lock,
  Utensils,
} from "lucide-react";
import { getServerSessionUser, toPublicUser } from "@/lib/auth";
import { getUserPreferenceMemory } from "@/services/preferences";
import { Navbar } from "@/components/Navbar";
import { GenieWorkspace } from "@/components/GenieWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getServerSessionUser();

  if (user) {
    const memory = await getUserPreferenceMemory(user);
    return (
      <div className="min-h-screen bg-[#fafaf7]">
        <Navbar user={toPublicUser(user)} />
        <GenieWorkspace user={toPublicUser(user)} memory={memory} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={null} />
      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-semibold text-orange-700">
            <Plug className="h-3.5 w-3.5" />
            Streamable HTTP MCP Server · /mcp
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-stone-900 sm:text-6xl">
            Order food from{" "}
            <span className="bg-gradient-to-r from-orange-600 to-amber-500 bg-clip-text text-transparent">
              any AI assistant
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-stone-600 sm:text-lg">
            Twiggy Genie exposes 120 restaurants and 3,000 dishes across 6 Indian cities
            over authenticated MCP tools — with code-enforced allergen, diet, confirmation,
            and prompt-injection guardrails.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-6 py-3 text-sm font-semibold text-white shadow-md shadow-orange-200 transition hover:bg-orange-700"
            >
              Open Genie Chat
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/browse"
              className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-6 py-3 text-sm font-semibold text-stone-800 transition hover:bg-stone-50"
            >
              <Utensils className="h-4 w-4 text-orange-500" />
              Browse 120 Restaurants
            </Link>
          </div>
        </div>

        {/* Demo credentials banner */}
        <div className="mx-auto mt-10 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-center text-xs text-amber-900">
          <div className="font-semibold">Quick Evaluator Demo Login</div>
          <div className="mt-1 font-mono text-[11px]">
            ananya@twiggy.demo (Veg, no peanut, Bengaluru) · Password:{" "}
            <span className="font-bold">DemoUser123!</span>
          </div>
          <div className="mt-0.5 text-[11px] text-amber-800">
            Also seeded: <span className="font-mono">rohan@twiggy.demo</span> (Jain, no gluten) &{" "}
            <span className="font-mono">kabir@twiggy.demo</span> (Non-veg, no shellfish)
          </div>
        </div>

        {/* Feature Cards */}
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Sparkles,
              title: "Streaming Genie Agent",
              desc: "Multi-turn edits, clarifying questions, collapsible tool-call traces, and preference memory.",
            },
            {
              icon: ShieldCheck,
              title: "Code-Level Guardrails",
              desc: "Allergens, diets, closed restaurants, >₹2,000 approvals, and prompt injections blocked in server code.",
            },
            {
              icon: Lock,
              title: "Two-Step Confirmation",
              desc: "place_order requires a single-use, unexpired, cart-hash-verified confirmationId from preview_order.",
            },
            {
              icon: Activity,
              title: "Live SSE Tracking",
              desc: "Orders transition PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED in real time.",
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-stone-900">{title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{desc}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
