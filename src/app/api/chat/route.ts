import { streamText, type Message } from "ai";
import { requireApiUser } from "@/lib/api-helpers";
import { createGeminiModel } from "@/agent/gemini";
import { buildGenieSystemPrompt } from "@/agent/system-prompt";
import { buildGenieTools } from "@/agent/tools";
import { getUserPreferenceMemory } from "@/services/preferences";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: {
          code: "MISSING_API_KEY",
          message:
            "GOOGLE_GENERATIVE_AI_API_KEY is not set on the server. Add your Gemini API key to .env to chat with Genie.",
        },
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  try {
    const body = (await request.json()) as {
      messages?: Message[];
      language?: "en" | "hinglish";
    };
    const messages = body.messages ?? [];
    const language = body.language === "hinglish" ? "hinglish" : "en";
    const memory = await getUserPreferenceMemory(auth.user);
    const system = buildGenieSystemPrompt(auth.user, memory, language);
    const tools = buildGenieTools(auth.user);

    const model = createGeminiModel(apiKey, process.env.GEMINI_MODEL || "gemini-2.5-flash");

    const result = streamText({
      model,
      system,
      messages,
      tools,
      maxSteps: 8,
      temperature: 0.2,
    });

    return result.toDataStreamResponse();
  } catch (err) {
    console.error("POST /api/chat failed:", err);
    return new Response(
      JSON.stringify({
        error: {
          code: "AGENT_ERROR",
          message: err instanceof Error ? err.message : "Failed to run Genie agent.",
        },
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
