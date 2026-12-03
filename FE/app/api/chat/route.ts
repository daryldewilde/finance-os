import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequest {
  messages: Message[];
  locale?: "en" | "fr";
  sessionId?: number | null;
}

/**
 * Thin Backend-for-Frontend (BFF) Streaming Proxy.
 *
 * Architectural Role:
 * - Reads the HTTP-only `auth_token` cookie (which the browser JS cannot access).
 * - Forwards the chat request to the FastAPI backend (`POST /assistant/sessions/chat/stream`),
 *   where the backend queries PostgreSQL/SQLite directly via SQLAlchemy, builds the RAG
 *   financial context, and streams tokens from Google Gemini.
 * - Pipes the backend's ReadableStream directly back to the browser client.
 */
export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body: ChatRequest = await request.json();
    const { messages } = body;
    const cookieLocale = cookieStore.get("NEXT_LOCALE")?.value;
    const preferredLocale: "en" | "fr" =
      body.locale === "fr" || cookieLocale === "fr" ? "fr" : "en";

    if (
      !Array.isArray(messages) ||
      messages.length === 0 ||
      messages.length > 40 ||
      messages.some(
        (message) =>
          !message ||
          (message.role !== "user" && message.role !== "assistant") ||
          typeof message.content !== "string" ||
          message.content.length === 0 ||
          message.content.length > 30000
      )
    ) {
      return NextResponse.json({ error: "Invalid messages" }, { status: 400 });
    }

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://127.0.0.1:8000";
    const upstreamResponse = await fetch(`${backendUrl}/assistant/sessions/chat/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messages: messages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        })),
        locale: preferredLocale,
        session_id: body.sessionId ?? null,
      }),
    });

    if (!upstreamResponse.ok || !upstreamResponse.body) {
      const errorPayload = await upstreamResponse.json().catch(() => null);
      const detail =
        (typeof errorPayload?.detail === "string" && errorPayload.detail) ||
        (typeof errorPayload?.error === "string" && errorPayload.error) ||
        `AI backend error (HTTP ${upstreamResponse.status})`;
      return NextResponse.json({ error: detail }, { status: upstreamResponse.status });
    }

    const transactionIdsHeader =
      upstreamResponse.headers.get("x-finance-transaction-ids") ?? "";
    const aiModelHeader =
      upstreamResponse.headers.get("x-finance-ai-model") ?? "";
    const ttftHeader =
      upstreamResponse.headers.get("x-finance-ttft-ms") ?? "";
    const toolsUsedHeader =
      upstreamResponse.headers.get("x-finance-tools-used") ?? "";
    const cacheHeader =
      upstreamResponse.headers.get("x-finance-cache") ?? "";

    return new Response(upstreamResponse.body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "x-finance-transaction-ids": transactionIdsHeader,
        "x-finance-ai-model": aiModelHeader,
        "x-finance-ttft-ms": ttftHeader,
        "x-finance-tools-used": toolsUsedHeader,
        "x-finance-cache": cacheHeader,
      },
    });
  } catch (error) {
    console.error("Chat proxy error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
