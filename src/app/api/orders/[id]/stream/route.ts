import { requireApiUser } from "@/lib/api-helpers";
import { trackOrderForUser } from "@/services/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * G3: Live order tracking pushed over Server-Sent Events (SSE).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(request);
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const user = auth.user;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";
      let closed = false;

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      const pushSnapshot = async () => {
        try {
          const snapshot = await trackOrderForUser(user, id);
          if (snapshot.status !== lastStatus) {
            lastStatus = snapshot.status;
            sendEvent("status", snapshot);
          } else {
            sendEvent("heartbeat", { status: snapshot.status, etaMinutes: snapshot.etaMinutes });
          }

          if (snapshot.status === "DELIVERED" || snapshot.status === "CANCELLED") {
            closed = true;
            controller.close();
            return true;
          }
          return false;
        } catch (err) {
          sendEvent("error", {
            message: err instanceof Error ? err.message : "Failed to track order",
          });
          closed = true;
          controller.close();
          return true;
        }
      };

      const doneImmediately = await pushSnapshot();
      if (doneImmediately) return;

      const interval = setInterval(async () => {
        if (closed || request.signal.aborted) {
          clearInterval(interval);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {}
          }
          return;
        }
        const finished = await pushSnapshot();
        if (finished) clearInterval(interval);
      }, 3000);

      request.signal.addEventListener("abort", () => {
        clearInterval(interval);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {}
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
