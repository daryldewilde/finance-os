import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

type RouteContext = { params: Promise<{ sessionId: string }> };

async function proxyMessages(
  request: NextRequest,
  context: RouteContext,
  method: "GET" | "POST",
) {
  try {
    const token = (await cookies()).get("auth_token")?.value;
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { sessionId } = await context.params;
    if (!/^\d+$/.test(sessionId)) {
      return NextResponse.json({ error: "Invalid conversation id." }, { status: 400 });
    }

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";
    const response = await fetch(`${backendUrl}/assistant/sessions/${sessionId}/messages`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(await request.json()) } : {}),
      cache: "no-store",
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(body ?? { error: "Conversation request failed." }, {
        status: response.status,
      });
    }
    return NextResponse.json(body, { status: response.status });
  } catch (error) {
    console.error("Session messages error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxyMessages(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return proxyMessages(request, context, "POST");
}
