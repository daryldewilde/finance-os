import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

type RouteContext = { params: Promise<{ sessionId: string }> };

async function forwardSessionRequest(
  request: NextRequest,
  context: RouteContext,
  method: "GET" | "POST" | "DELETE",
) {
  try {
    const token = (await cookies()).get("auth_token")?.value;
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { sessionId } = await context.params;
    if (!/^\d+$/.test(sessionId)) {
      return NextResponse.json({ error: "Invalid conversation id." }, { status: 400 });
    }

    const withMessageBody = method === "POST";
    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";
    const response = await fetch(
      `${backendUrl}/assistant/sessions/${sessionId}${withMessageBody ? "/messages" : ""}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(withMessageBody ? { "Content-Type": "application/json" } : {}),
        },
        ...(withMessageBody ? { body: JSON.stringify(await request.json()) } : {}),
        cache: "no-store",
      },
    );

    if (response.status === 204) return new NextResponse(null, { status: 204 });
    const body = await response.json().catch(() => null);
    return NextResponse.json(body ?? { error: "Conversation request failed." }, {
      status: response.status,
    });
  } catch (error) {
    console.error("Session request error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  return forwardSessionRequest(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return forwardSessionRequest(request, context, "POST");
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  return forwardSessionRequest(request, context, "DELETE");
}
