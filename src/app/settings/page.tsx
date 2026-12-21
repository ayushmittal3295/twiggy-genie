"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Loader2, Save, ShieldCheck } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import type { PublicUserProfile } from "@/lib/auth";
import { SUPPORTED_CITIES } from "@/lib/geo";
import { cn } from "@/lib/utils";

const ALLERGEN_OPTIONS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

export default function SettingsPage() {
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(500);

  const [mintedToken, setMintedToken] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.profile) {
          const p = data.profile as PublicUserProfile;
          setUser(p);
          setName(p.name);
          setAddress(p.address);
          setCity(p.city);
          setDiet(p.diet);
          setAllergens(p.allergens ?? []);
          setBudget(p.budget);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, address, city, diet, allergens, budget: Number(budget) }),
      });
      const data = await res.json();
      if (res.ok && data.profile) {
        setUser(data.profile);
        setSavedMsg("Profile saved! Guardrails updated immediately.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function mintMcpToken() {
    setMinting(true);
    try {
      const res = await fetch("/api/profile/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "MCP Client Token" }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        setMintedToken(data.token);
      }
    } finally {
      setMinting(false);
    }
  }

  function copyText(key: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const mcpUrl = `${origin}/mcp`;
  const tokenPlaceholder = mintedToken ?? "<YOUR_MCP_BEARER_TOKEN>";

  const claudeSnippet = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="min-h-screen bg-[#fafaf7]">
      <Navbar user={user} authLoading={loading} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">
            MCP & Safety Profile
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Manage your dietary guardrails and connect Claude Desktop, Cursor, or MCP Inspector.
          </p>
        </div>

        {!loading && !user ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center">
            <p className="text-sm text-stone-600">Sign in to manage your profile and MCP token.</p>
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
            Loading profile...
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Profile Form */}
            <form
              onSubmit={saveProfile}
              className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Safety Profile (Enforced in Code)
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  Delivery Address
                </label>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-stone-700">
                    Budget (₹)
                  </label>
                  <input
                    type="number"
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Diet</label>
                <select
                  value={diet}
                  onChange={(e) =>
                    setDiet(e.target.value as "veg" | "jain" | "eggetarian" | "nonveg")
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                  <option value="nonveg">Non-Vegetarian</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-stone-700">
                  Allergens
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() =>
                          setAllergens((prev) =>
                            prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                          )
                        }
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium",
                          active
                            ? "border-rose-300 bg-rose-50 text-rose-700"
                            : "border-stone-200 bg-stone-50 text-stone-600"
                        )}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>

              {savedMsg && (
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
                  {savedMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save Profile
              </button>
            </form>

            {/* MCP Connection Panel */}
            <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <KeyRound className="h-4 w-4 text-orange-600" />
                Connect External MCP Clients
              </div>

              <p className="text-xs leading-relaxed text-stone-600">
                Endpoint (Streamable HTTP):{" "}
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-stone-800">
                  {mcpUrl}
                </span>
              </p>

              <button
                onClick={mintMcpToken}
                disabled={minting}
                className="inline-flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100"
              >
                {minting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                Generate Personal Bearer Token
              </button>

              {mintedToken && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <div className="mb-1 text-[11px] font-semibold text-emerald-800">
                    Copy now (stored hashed in Postgres):
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate font-mono text-xs text-emerald-900">
                      {mintedToken}
                    </code>
                    <button
                      onClick={() => copyText("token", mintedToken)}
                      className="rounded-lg bg-white p-1.5 text-emerald-700 shadow-sm hover:bg-emerald-100"
                    >
                      {copiedKey === "token" ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-stone-700">
                  <span>Cursor / Claude Desktop config</span>
                  <button
                    onClick={() => copyText("config", claudeSnippet)}
                    className="inline-flex items-center gap-1 text-[11px] text-orange-600 hover:underline"
                  >
                    {copiedKey === "config" ? (
                      <>
                        <Check className="h-3 w-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy JSON
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-auto rounded-xl bg-stone-900 p-3 font-mono text-[11px] text-stone-100">
                  {claudeSnippet}
                </pre>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
