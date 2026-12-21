import { createGoogleGenerativeAI } from "@ai-sdk/google";

function makeCallKey(name: string, args: unknown): string {
  try {
    return `${name}:${JSON.stringify(args ?? {})}`;
  } catch {
    return name;
  }
}

function recordSignaturesFromJson(
  payload: unknown,
  sigMap: Map<string, string>
) {
  if (!payload || typeof payload !== "object") return;
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name?: string; args?: unknown }; thoughtSignature?: string }> } }> }).candidates;
  if (!Array.isArray(candidates)) return;

  for (const cand of candidates) {
    const parts = cand?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      if (part?.functionCall?.name && typeof part.thoughtSignature === "string") {
        sigMap.set(
          makeCallKey(part.functionCall.name, part.functionCall.args),
          part.thoughtSignature
        );
      }
    }
  }
}

function injectSignaturesIntoBody(
  rawBody: string,
  sigMap: Map<string, string>
): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      contents?: Array<{
        parts?: Array<{
          functionCall?: { name?: string; args?: unknown };
          thoughtSignature?: string;
        }>;
      }>;
    };
    if (!Array.isArray(parsed.contents)) return rawBody;

    let changed = false;
    for (const content of parsed.contents) {
      if (!Array.isArray(content.parts)) continue;
      for (const part of content.parts) {
        if (part?.functionCall?.name && !part.thoughtSignature) {
          const key = makeCallKey(part.functionCall.name, part.functionCall.args);
          const sig = sigMap.get(key);
          if (sig) {
            part.thoughtSignature = sig;
            changed = true;
          } else {
            // Replayed historical function calls from client messages have no in-memory sig;
            // Gemini accepts this documented sentinel for externally persisted turns.
            part.thoughtSignature = "skip_thought_signature_validator";
            changed = true;
          }
        }
      }
    }

    return changed ? JSON.stringify(parsed) : rawBody;
  } catch {
    return rawBody;
  }
}

/**
 * Wraps @ai-sdk/google v1.x to round-trip Gemini's `thoughtSignature` field
 * across multi-step function calling (both generateText and streamText SSE).
 */
export function createGeminiModel(apiKey: string, modelName?: string) {
  const sigMap = new Map<string, string>();

  const wrappedFetch: typeof fetch = async (input, init) => {
    let nextInit = init;
    if (init?.body && typeof init.body === "string") {
      const updated = injectSignaturesIntoBody(init.body, sigMap);
      nextInit = { ...init, body: updated };
    }

    const res = await fetch(input, nextInit);
    const contentType = res.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      const cloned = res.clone();
      try {
        const json = await cloned.json();
        recordSignaturesFromJson(json, sigMap);
      } catch {}
      return res;
    }

    if (contentType.includes("text/event-stream") && res.body) {
      const decoder = new TextDecoder();
      let buffer = "";

      const tapStream = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (line.startsWith("data: ")) {
              const payload = line.slice(6).trim();
              if (payload && payload !== "[DONE]") {
                try {
                  recordSignaturesFromJson(JSON.parse(payload), sigMap);
                } catch {}
              }
            }
          }
          controller.enqueue(chunk);
        },
        flush() {
          if (buffer.startsWith("data: ")) {
            const payload = buffer.slice(6).trim();
            if (payload && payload !== "[DONE]") {
              try {
                recordSignaturesFromJson(JSON.parse(payload), sigMap);
              } catch {}
            }
          }
        },
      });

      return new Response(res.body.pipeThrough(tapStream), {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });
    }

    return res;
  };

  const google = createGoogleGenerativeAI({ apiKey, fetch: wrappedFetch });
  return google(modelName || process.env.GEMINI_MODEL || "gemini-2.5-flash");
}
