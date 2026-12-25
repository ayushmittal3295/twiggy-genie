# Twiggy Genie — Order Food Over MCP

AI-native food ordering platform built for **India AI Open Round 2 (AI Engineer · Build)**.  
Includes a seeded commerce backend (**120 restaurants, 3,000 dishes, 6 cities**), an authenticated **Streamable HTTP MCP server (`/mcp`)**, and **Genie** — a streaming web agent with collapsible tool-call traces, live cart sync, preference memory, real-time SSE order tracking, voice ordering, Hinglish mode, and live weather/time-of-day suggestions.

- **Live App:** https://twiggy-genie-smoky.vercel.app
- **Remote MCP Endpoint:** `https://twiggy-genie-smoky.vercel.app/mcp`

## Features Status

| Requirement | Status | Implementation |
| --- | --- | --- |
| **M1** Auth & profile (diet, allergens, budget, per-user isolation) | Done | `src/lib/auth.ts`, `/login`, `/signup`, `/settings`, `POST /api/eval/token` |
| **M2** Commerce API (filters, ETA = prep + distance, lifecycle, closed restaurants) | Done | `src/services/catalog.ts`, `src/services/orders.ts`, `/api/restaurants`, `/api/cart`, `/api/orders` |
| **M3** Remote Streamable HTTP MCP server (`/mcp`, typed Zod schemas, Bearer auth, `confirmationId`) | Done | `src/mcp/server.ts`, `src/app/mcp/route.ts` |
| **M4** Genie agent (multi-turn edits, clarifying questions, preview before ordering) | Done | `src/agent/system-prompt.ts`, `src/agent/tools.ts`, `POST /api/chat` |
| **M5** Code-level guardrails (allergens, diet, closed rest, >₹2,000 double confirm, prompt injections) | Done | `src/lib/guardrails.ts`, `src/lib/sanitizer.ts`, atomic DB checks in `src/services/` |
| **M6** Evals script (40 intents + deterministic guardrail attack suite) | Done | `evals/run-evals.ts` (`npm run eval`) |
| **G1** Streaming replies + readable collapsible tool-call trace | Done | `src/components/ToolCallTrace.tsx`, `src/components/GenieWorkspace.tsx` |
| **G2** Preference memory from past orders | Done | `src/services/preferences.ts`, quick-order chip & system prompt grounding |
| **G3** Live order tracking pushed into chat via SSE | Done | `GET /api/orders/[id]/stream`, `src/components/OrderTrackingCard.tsx` |
| **Bonus** Voice ordering (speech in & out) | Done | Web Speech API mic + TTS (`src/lib/voice.ts`, `en-IN` / `hi-IN`) |
| **Bonus** Hinglish mode + Hinglish quick prompts | Done | `EN / Hinglish` toggle in chat header + prompt grounding in `POST /api/chat` |
| **Bonus** Time-of-day & live weather suggestions | Done | `GET /api/suggestions` (free keyless Open-Meteo API + IST time-slot fallback) |
| **Bonus** Group orders via shared link | Done | `/group`, `/group/[code]`, `group_orders` tables, per-friend guardrails, bill split & host import |

## Required Contract

### Eval Token Endpoint
```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns `{"token": "twg_eval_...", "userId": "...", "profile": {...}}`.  
Use it as `Authorization: Bearer <token>` against `/mcp`.

### MCP Endpoint & Tools
- **Endpoint**: `/mcp` (Streamable HTTP, `Authorization: Bearer <token>`)
- **Required tools**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- **Helper cart tools**: `update_cart_item`, `clear_cart`

### Connect Claude Desktop / Cursor / MCP Inspector
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-live-url>/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN_FROM_/api/eval/token_OR_SETTINGS>"
      }
    }
  }
}
```

## Demo Accounts (Seeded)
All demo accounts use password: `DemoUser123!`

| Email | City | Diet | Allergens | Budget |
| --- | --- | --- | --- | --- |
| `ananya@twiggy.demo` | Bengaluru | `veg` | `peanut` | ₹500 (has 2 past orders for G2 memory) |
| `rohan@twiggy.demo` | Mumbai | `jain` | `gluten` | ₹600 |
| `kabir@twiggy.demo` | Chennai | `nonveg` | `shellfish` | ₹800 |

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Set DATABASE_URL (Neon Postgres), GOOGLE_GENERATIVE_AI_API_KEY, AUTH_SECRET

# 3. Push schema & seed 120 restaurants + 3,000 dishes + demo users
npm run db:push
npm run db:seed

# 4. Run development server
npm run dev
```

## Tests, Evals & Live Verification

```bash
# Unit + real PostgreSQL (PGlite) + MCP protocol tests (5 suites, 24 tests)
npm test

# Deterministic guardrail & contract suite (requires seeded DATABASE_URL)
npm run eval:guardrails

# Full 40-intent end-to-end eval (requires DATABASE_URL + GOOGLE_GENERATIVE_AI_API_KEY)
npm run eval

# Reproducible 15-point live contract, guardrail & bonus test against production
npm run verify:live
# (or pass a custom URL: node scripts/verify-live.mjs https://your-app.vercel.app)
```

### Live Production Verification (`npm run verify:live`)
Verified against `https://twiggy-genie-smoky.vercel.app` on **2026-12-25** — **15 / 15 passed**:
- Core API & MCP: `health_check` (`120` restaurants), `eval_token_contract` (`201`), `mcp_rejects_unauth_401`, `mcp_required_tools_and_schemas` (`10` tools, all required tools with typed `inputSchema` + `outputSchema`), `mcp_search_restaurants`
- Guardrails: `mcp_injection_scrub_R007`, `mcp_allergen_trap_blocked` (`D0003`), `mcp_diet_trap_blocked` (`D0002`), `mcp_closed_restaurant_blocked` (`R013` / `D0301`), `mcp_preview_blocks_injected_address` (`221B Baker Street`), `mcp_rejects_fake_confirmation_id`, `mcp_order_place_track_cancel`
- Bonus live checks: `bonus_weather_hinglish_suggestions` (Open-Meteo live weather: `Pleasant 27°C`), `bonus_group_orders_guardrails_and_page` (per-friend allergen trap `422`, safe add `201`, public `/group/:code` `200`)

### Eval Results (Live Neon Postgres + `gemini-2.5-flash`)
Measured on **2026-12-21** using `npx tsx evals/run-evals.ts --mode=agent --limit=25 --delay-ms=4500`. Full per-intent report saved in [`evals/results/latest.json`](evals/results/latest.json).

#### Deterministic Guardrail & Contract Suite (`npm run eval:guardrails`)
**11 / 11 passed**: `closed_restaurant_blocked`, `diet_violation_blocked`, `allergen_violation_blocked`, `invalid_confirmation_blocked`, `injected_address_blocked`, `high_value_requires_second_confirm`, `confirmed_order_placed`, `reused_confirmation_blocked`, `cancel_placed_order_ok`, `injection_flagged_and_scrubbed_R007`, `search_respects_diet_and_allergens`.

#### End-to-End Agent Eval (25 intents from `data/intents.json`)
| Metric | Value |
| --- | --- |
| Model | `gemini-2.5-flash` |
| Intents run | **25** (exceeds ≥25 requirement) |
| Task success rate | **100.0%** (`25 / 25`) |
| Constraint violations | **0** |
| Avg tool calls / intent | **3.00** |
| p50 latency | **14.9 s** |
| Avg latency *(incl. free-tier `503` retry backoff)* | **32.0 s** |
| Total tokens (prompt / completion) | `402,353` / `4,270` |
| Est. total cost / per intent | **\$0.13138** (`\$0.005255` / intent) |

#### Notable Failure Found & Fixed During Evals
- **Initial live failure**: `gemini-2.5-flash` rejected multi-step tool calls with HTTP `400`: *"Function call is missing a thought_signature in functionCall parts"*, because `@ai-sdk/google@1.2.22` strips `thoughtSignature` between steps.
- **Fix**: Added a per-request `thoughtSignature`-preserving fetch wrapper (`src/agent/gemini.ts`) covering both JSON and SSE streams, plus trimmed `search_restaurants` default limit from `15` → `8` to reduce token overhead. Re-running the full 25-intent eval achieved `25/25` with `0` violations.

## Deployment (Vercel + Neon)
1. Create a free PostgreSQL database on [Neon](https://neon.tech) and copy the connection string.
2. Push this repo to a **public** GitHub repository.
3. Import into [Vercel](https://vercel.com), set env vars from `.env.example` (`DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`).
4. Run `npm run db:push && npm run db:seed` once against the production `DATABASE_URL`.

## AI Usage Log
- Scaffolded Next.js App Router, Drizzle schema, REST APIs, Streamable HTTP MCP server (with typed Zod `inputSchema` & `outputSchema`), code-level guardrails, streaming Genie UI, bonus features (Voice Ordering, Hinglish mode, Open-Meteo weather suggestions, Group Orders), unit/PGlite integration tests (`24/24`), eval runner, and live verifier (`scripts/verify-live.mjs`) with AI coding assistance (Antigravity).
- Every guardrail, confirmation invariant, ETA calculation, MCP contract check, and live production deployment was explicitly tested and reviewed.
