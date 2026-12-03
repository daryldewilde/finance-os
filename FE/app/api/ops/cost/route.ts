import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";
    const response = await fetch(`${backendUrl}/ops/cost`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      const err = await response.json().catch(() => null);
      return NextResponse.json(
        { error: err?.detail ?? err?.error ?? "Failed to load operational cost metrics" },
        { status: response.status },
      );
    }

    return NextResponse.json(await response.json(), { status: 200 });
  } catch (error) {
    console.error("Ops cost proxy error:", error);
    return NextResponse.json(
      { error: "Operational metrics service temporarily unavailable" },
      { status: 503 },
    );
  }
}
