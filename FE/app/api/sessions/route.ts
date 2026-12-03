import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";
    const body = request.headers.get("content-type")?.includes("application/json")
      ? await request.json()
      : {};

    const response = await fetch(`${backendUrl}/assistant/sessions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: body.title ?? "New conversation" }),
    });

    if (!response.ok) {
      return NextResponse.json({ error: "Failed to create session" }, { status: response.status });
    }

    return NextResponse.json(await response.json());
  } catch (error) {
    console.error("Session creation error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(request.url);
    const limit = url.searchParams.get("limit") || "25";
    const offset = url.searchParams.get("offset") || "0";

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";

    const response = await fetch(
      `${backendUrl}/assistant/sessions?limit=${limit}&offset=${offset}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!response.ok) {
      return NextResponse.json({ error: "Failed to fetch sessions" }, { status: response.status });
    }

    return NextResponse.json(await response.json());
  } catch (error) {
    console.error("Fetch sessions error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
