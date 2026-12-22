"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "ai/react";
import {
  Send,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShoppingBag,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  CloudRain,
  Sun,
  Snowflake,
  CloudSun,
  Languages,
} from "lucide-react";
import type { PublicUserProfile } from "@/lib/auth";
import type { CartView } from "@/services/cart";
import type { PreferenceMemory } from "@/services/preferences";
import { cn, formatINR, getGreetingByHour } from "@/lib/utils";
import {
  getSpeechRecognitionCtor,
  speakText,
  stopSpeaking,
  type SpeechRecognitionLike,
} from "@/lib/voice";
import { CartPanel } from "./CartPanel";
import { ChatMarkdown } from "./ChatMarkdown";
import { ToolCallTrace, type ToolInvocationLike } from "./ToolCallTrace";
import { OrderTrackingCard } from "./OrderTrackingCard";

interface PreviewResult {
  ok: boolean;
  confirmationId: string;
  restaurant: string;
  deliveryAddress: string;
  etaMinutes: number;
  items: Array<{ dishId: string; name: string; quantity: number; lineTotal: number }>;
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  total: number;
  requiresHighValueConfirmation: boolean;
  warnings: string[];
}

interface PlacedOrderResult {
  ok: boolean;
  orderId: string;
}

interface ContextualSuggestion {
  city: string;
  greeting: string;
  slot: string;
  weather: {
    tempC: number;
    label: string;
    mood: "rainy" | "hot" | "chilly" | "pleasant";
  } | null;
  suggestion: {
    tag: string;
    headline: string;
    promptEn: string;
    promptHi: string;
  };
}

export function GenieWorkspace({
  user,
  memory,
}: {
  user: PublicUserProfile;
  memory: PreferenceMemory;
}) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [cartLoading, setCartLoading] = useState(true);
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [confirmedIds, setConfirmedIds] = useState<Record<string, string>>({});
  const [highValueAck, setHighValueAck] = useState<Record<string, boolean>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});

  // Bonus: Hinglish mode, Voice I/O, Weather/time-of-day suggestion
  const [language, setLanguage] = useState<"en" | "hinglish">("en");
  const [voiceOutput, setVoiceOutput] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<ContextualSuggestion | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVoiceSupported(getSpeechRecognitionCtor() !== null);
    return () => {
      recognitionRef.current?.stop();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    fetch(`/api/suggestions?lang=${language}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSuggestion(d as ContextualSuggestion);
      })
      .catch(() => {});
  }, [language]);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart");
      if (res.ok) {
        setCart(await res.json());
      }
    } finally {
      setCartLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const voiceOutRef = useRef(voiceOutput);
  const langRef = useRef(language);
  voiceOutRef.current = voiceOutput;
  langRef.current = language;

  const {
    messages,
    input,
    setInput,
    handleInputChange,
    handleSubmit,
    append,
    isLoading,
    error,
    setMessages,
  } = useChat({
    api: "/api/chat",
    body: { language },
    onFinish: (message) => {
      refreshCart();
      if (voiceOutRef.current && message.content) {
        speakText(message.content, langRef.current);
      }
    },
    onToolCall: async () => {
      setTimeout(refreshCart, 250);
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  function toggleListening() {
    setVoiceNotice(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice("Speech recognition works best in Chrome or Edge.");
      return;
    }

    const recognition = new Ctor();
    recognition.lang = language === "hinglish" ? "hi-IN" : "en-IN";
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalTranscript = "";
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript ?? "";
        if (event.results[i].isFinal) {
          finalTranscript += chunk;
        } else {
          interim += chunk;
        }
      }
      setInput((finalTranscript + interim).trim());
    };

    recognition.onerror = (ev) => {
      setListening(false);
      if (ev.error === "not-allowed") {
        setVoiceNotice("Microphone permission denied. Allow mic access in browser settings.");
      }
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  async function handleConfirmPreview(preview: PreviewResult) {
    setPlacingId(preview.confirmationId);
    setPreviewErrors((p) => ({ ...p, [preview.confirmationId]: "" }));
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          confirmHighValue: preview.requiresHighValueConfirmation
            ? Boolean(highValueAck[preview.confirmationId])
            : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPreviewErrors((p) => ({
          ...p,
          [preview.confirmationId]: data?.error?.message ?? "Failed to place order.",
        }));
        return;
      }
      setConfirmedIds((p) => ({ ...p, [preview.confirmationId]: data.orderId }));
      await refreshCart();
    } finally {
      setPlacingId(null);
    }
  }

  const quickPrompts =
    language === "hinglish"
      ? [
          ...(memory.usualDishes[0]
            ? [
                `Mera usual ${memory.usualDishes[0].dishName} ${memory.usualDishes[0].restaurantName} se order kar do`,
              ]
            : []),
          "Kuch spicy 300 ke andar, jo 30 min mein aa jaye",
          `${user.city} ke best open restaurants dikhao`,
          "Office ke liye 10 dishes order karo",
        ]
      : [
          ...(memory.usualDishes[0]
            ? [
                `Order my usual ${memory.usualDishes[0].dishName} from ${memory.usualDishes[0].restaurantName}`,
              ]
            : []),
          "Something spicy under ₹300 that arrives in 30 minutes",
          `Show me the highest-rated open restaurants in ${user.city}`,
          "Order 10 dishes for the office",
        ];

  const agentPlacedOrders = new Set<string>();
  for (const m of messages) {
    for (const inv of (m.toolInvocations ?? []) as ToolInvocationLike[]) {
      if (inv.toolName === "place_order" && inv.state === "result") {
        const res = inv.result as PlacedOrderResult | undefined;
        if (res?.ok && res.orderId) agentPlacedOrders.add(res.orderId);
      }
    }
  }

  const WeatherIcon =
    suggestion?.weather?.mood === "rainy"
      ? CloudRain
      : suggestion?.weather?.mood === "hot"
      ? Sun
      : suggestion?.weather?.mood === "chilly"
      ? Snowflake
      : CloudSun;

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-[1440px] flex-col gap-4 p-3 sm:p-5">
      {/* Mobile switcher */}
      <div className="flex gap-2 lg:hidden">
        <button
          onClick={() => setMobileTab("chat")}
          className={cn(
            "flex-1 rounded-xl py-2 text-xs font-semibold transition",
            mobileTab === "chat"
              ? "bg-orange-600 text-white"
              : "border border-stone-200 bg-white text-stone-600"
          )}
        >
          Genie Chat
        </button>
        <button
          onClick={() => setMobileTab("cart")}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition",
            mobileTab === "cart"
              ? "bg-orange-600 text-white"
              : "border border-stone-200 bg-white text-stone-600"
          )}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          Cart ({cart?.itemCount ?? 0})
        </button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
        {/* Chat Pane */}
        <section
          className={cn(
            "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm",
            mobileTab === "cart" && "hidden lg:flex"
          )}
        >
          {/* Chat Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-semibold text-stone-900">
                  Genie Assistant
                </h1>
                <p className="flex items-center gap-1.5 text-[11px] text-stone-500">
                  <ShieldCheck className="h-3 w-3 text-emerald-600" />
                  Guardrails active: {user.diet}
                  {user.allergens.length > 0 ? ` · no ${user.allergens.join(", ")}` : ""}
                  {` · ₹${user.budget}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Bonus: Hinglish Toggle */}
              <button
                type="button"
                onClick={() => setLanguage((l) => (l === "en" ? "hinglish" : "en"))}
                title="Switch English / Hinglish mode"
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                  language === "hinglish"
                    ? "border-orange-300 bg-orange-50 text-orange-700"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                )}
              >
                <Languages className="h-3.5 w-3.5" />
                {language === "hinglish" ? "Hinglish" : "EN"}
              </button>

              {/* Bonus: Voice Reply Toggle */}
              <button
                type="button"
                onClick={() => {
                  const next = !voiceOutput;
                  setVoiceOutput(next);
                  if (!next) stopSpeaking();
                }}
                title={voiceOutput ? "Disable spoken replies" : "Read Genie replies aloud"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition",
                  voiceOutput
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                )}
              >
                {voiceOutput ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">{voiceOutput ? "Voice On" : "Voice Off"}</span>
              </button>

              {messages.length > 0 && (
                <button
                  onClick={() => {
                    stopSpeaking();
                    setMessages([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="hidden sm:inline">New</span>
                </button>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
              <div className="mx-auto flex max-w-xl flex-col items-center py-6 text-center sm:py-10">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-200">
                  <Sparkles className="h-7 w-7" />
                </div>
                <h2 className="text-xl font-bold tracking-tight text-stone-900">
                  {language === "hinglish"
                    ? `Namaste, ${user.name.split(" ")[0]}!`
                    : `${suggestion?.greeting ?? getGreetingByHour()}, ${user.name.split(" ")[0]}!`}
                </h2>
                <p className="mt-2 max-w-md text-sm text-stone-500">
                  {language === "hinglish"
                    ? "Bolo ya type karo — main aapki diet & allergies code mein check karke safe order preview dikhaunga."
                    : "Type or speak in English or Hinglish. I enforce your diet & allergens in code and always preview before ordering."}
                </p>

                {/* Bonus: Live Weather & Time-of-Day Suggestion Card */}
                {suggestion && (
                  <button
                    type="button"
                    onClick={() =>
                      append({
                        role: "user",
                        content:
                          language === "hinglish"
                            ? suggestion.suggestion.promptHi
                            : suggestion.suggestion.promptEn,
                      })
                    }
                    className="mt-5 flex w-full max-w-md items-center gap-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 px-4 py-3 text-left shadow-sm transition hover:border-orange-300 hover:shadow"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-orange-600 shadow-sm">
                      <WeatherIcon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-orange-700">
                        <span>{suggestion.suggestion.tag}</span>
                        {suggestion.weather && (
                          <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
                            {suggestion.weather.label} · {suggestion.weather.tempC}°C
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-medium text-stone-800">
                        {suggestion.suggestion.headline}
                      </div>
                    </div>
                  </button>
                )}

                <div className="mt-5 flex w-full flex-wrap justify-center gap-2">
                  {quickPrompts.slice(0, 4).map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => append({ role: "user", content: prompt })}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-medium text-stone-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mx-auto max-w-3xl space-y-5">
                {messages.map((m) => {
                  const isUser = m.role === "user";
                  const invocations = (m.toolInvocations ?? []) as ToolInvocationLike[];

                  return (
                    <div
                      key={m.id}
                      className={cn("flex flex-col gap-2", isUser ? "items-end" : "items-start")}
                    >
                      {!isUser && invocations.length > 0 && (
                        <div className="w-full max-w-[92%] space-y-1.5">
                          {invocations.map((inv) => (
                            <ToolCallTrace key={inv.toolCallId} invocation={inv} />
                          ))}
                        </div>
                      )}

                      {m.content && (
                        <div className="group flex max-w-[90%] items-end gap-1.5">
                          <div
                            className={cn(
                              "rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                              isUser
                                ? "whitespace-pre-wrap bg-orange-600 text-white shadow-sm"
                                : "border border-stone-200/80 bg-[#fafaf7] text-stone-800"
                            )}
                          >
                            {isUser ? m.content : <ChatMarkdown content={m.content} />}
                          </div>
                          {!isUser && (
                            <button
                              type="button"
                              onClick={() => speakText(m.content, language)}
                              title="Speak this reply"
                              className="mb-1 shrink-0 rounded-lg p-1 text-stone-300 transition hover:bg-stone-100 hover:text-orange-600"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      {!isUser &&
                        invocations
                          .filter((i) => i.toolName === "preview_order" && i.state === "result")
                          .map((inv) => {
                            const preview = inv.result as PreviewResult | undefined;
                            if (!preview?.ok || !preview.confirmationId) return null;
                            const placedOrderId = confirmedIds[preview.confirmationId];
                            if (placedOrderId) {
                              return (
                                <div key={inv.toolCallId} className="w-full max-w-md">
                                  <OrderTrackingCard orderId={placedOrderId} />
                                </div>
                              );
                            }

                            const ackNeeded =
                              preview.requiresHighValueConfirmation &&
                              !highValueAck[preview.confirmationId];

                            return (
                              <div
                                key={inv.toolCallId}
                                className="w-full max-w-md rounded-2xl border border-orange-200 bg-orange-50/40 p-4 shadow-sm"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold uppercase tracking-wide text-orange-700">
                                    Order Preview
                                  </span>
                                  <span className="font-mono text-[10px] text-stone-500">
                                    {preview.confirmationId}
                                  </span>
                                </div>
                                <div className="mt-1 text-sm font-semibold text-stone-900">
                                  {preview.restaurant} · ETA {preview.etaMinutes} min
                                </div>
                                <div className="mt-2 space-y-1 border-y border-orange-200/60 py-2 text-xs text-stone-700">
                                  {preview.items.map((item) => (
                                    <div key={item.dishId} className="flex justify-between">
                                      <span>
                                        {item.quantity}× {item.name}
                                      </span>
                                      <span className="font-medium">
                                        {formatINR(item.lineTotal)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                                <div className="mt-2 flex justify-between text-sm font-bold text-stone-900">
                                  <span>Total (incl. delivery & GST)</span>
                                  <span>{formatINR(preview.total)}</span>
                                </div>
                                <div className="mt-1 text-[11px] text-stone-500">
                                  Deliver to: {preview.deliveryAddress}
                                </div>

                                {preview.requiresHighValueConfirmation && (
                                  <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(highValueAck[preview.confirmationId])}
                                      onChange={(e) =>
                                        setHighValueAck((p) => ({
                                          ...p,
                                          [preview.confirmationId]: e.target.checked,
                                        }))
                                      }
                                      className="mt-0.5 accent-amber-600"
                                    />
                                    <span>
                                      <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-amber-600" />
                                      I explicitly confirm this high-value order above{" "}
                                      <strong>₹2,000</strong> ({formatINR(preview.total)}).
                                    </span>
                                  </label>
                                )}

                                {previewErrors[preview.confirmationId] && (
                                  <div className="mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                                    {previewErrors[preview.confirmationId]}
                                  </div>
                                )}

                                <button
                                  onClick={() => handleConfirmPreview(preview)}
                                  disabled={placingId === preview.confirmationId || ackNeeded}
                                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {placingId === preview.confirmationId ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  Confirm & Place Order ({formatINR(preview.total)})
                                </button>
                              </div>
                            );
                          })}

                      {!isUser &&
                        invocations
                          .filter((i) => i.toolName === "place_order" && i.state === "result")
                          .map((inv) => {
                            const res = inv.result as PlacedOrderResult | undefined;
                            if (!res?.ok || !res.orderId || !agentPlacedOrders.has(res.orderId)) {
                              return null;
                            }
                            return (
                              <div key={inv.toolCallId} className="w-full max-w-md">
                                <OrderTrackingCard orderId={res.orderId} />
                              </div>
                            );
                          })}
                    </div>
                  );
                })}

                {isLoading && (
                  <div className="flex items-center gap-2 text-xs text-stone-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
                    {language === "hinglish" ? "Genie soch raha hai..." : "Genie is thinking..."}
                  </div>
                )}

                {error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                    <strong>Genie hit an error:</strong> {error.message}
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Input Composer */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-stone-100 bg-stone-50/60 p-3 sm:p-4"
          >
            {voiceNotice && (
              <div className="mx-auto mb-2 max-w-3xl rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
                {voiceNotice}
              </div>
            )}
            <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-100">
              <textarea
                value={input}
                onChange={handleInputChange}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !isLoading) {
                      handleSubmit(e as unknown as React.FormEvent<HTMLFormElement>);
                    }
                  }
                }}
                rows={1}
                placeholder={
                  listening
                    ? language === "hinglish"
                      ? "Sun raha hoon... boliye!"
                      : "Listening... speak your order!"
                    : language === "hinglish"
                    ? 'Poocho: "kuch spicy 300 ke andar" ya "isko do kar do"...'
                    : 'Ask Genie: "spicy veg under ₹300 in 30 min" or "make it two"...'
                }
                className="max-h-28 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none"
              />
              {/* Bonus: Voice Input Mic Button */}
              <button
                type="button"
                onClick={toggleListening}
                title={
                  voiceSupported
                    ? listening
                      ? "Stop listening"
                      : "Voice ordering (mic)"
                    : "Voice ordering works best in Chrome/Edge"
                }
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition",
                  listening
                    ? "animate-pulse border-rose-300 bg-rose-500 text-white shadow-sm"
                    : "border-stone-200 bg-stone-50 text-stone-600 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-600"
                )}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button
                type="submit"
                disabled={isLoading || !input.trim()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-600 text-white transition hover:bg-orange-700 disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </section>

        {/* Live Cart Pane */}
        <div
          className={cn(
            "min-h-0",
            mobileTab === "chat" && "hidden lg:block"
          )}
        >
          <CartPanel
            cart={cart}
            loading={cartLoading}
            onCartUpdate={setCart}
            onPreviewClick={() => {
              setMobileTab("chat");
              append({
                role: "user",
                content:
                  language === "hinglish"
                    ? "Mere cart ka preview dikhao confirm karne ke liye."
                    : "Show me a preview of my current cart so I can confirm.",
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}
