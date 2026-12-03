import axios from "axios";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import apiClient from "@/apiClient";

type RouteContext = { params: Promise<{ path: string[] }> };

const ALLOWED_FINANCE_ROOTS = new Set(["budgets", "tags", "settings", "statements"]);

async function proxyFinanceRequest(request: NextRequest, context: RouteContext) {
  try {
    const token = (await cookies()).get("auth_token")?.value;
    if (!token) {
      return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
    }

    const { path } = await context.params;
    if (!Array.isArray(path) || path.length === 0 || !ALLOWED_FINANCE_ROOTS.has(path[0])) {
      return NextResponse.json({ detail: "Not found." }, { status: 404 });
    }

    const endpoint = `/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`;
    const data = request.headers.get("content-type")?.includes("application/json")
      ? await request.json()
      : undefined;
    const response = await apiClient.request({
      url: endpoint,
      method: request.method,
      data,
    });
    if (response.status === 204) return new NextResponse(null, { status: 204 });
    return NextResponse.json(response.data, { status: response.status });
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      return NextResponse.json(error.response?.data ?? { detail: error.message }, {
        status: error.response?.status ?? 500,
      });
    }
    return NextResponse.json({ detail: "Finance request failed." }, { status: 500 });
  }
}

export const GET = proxyFinanceRequest;
export const POST = proxyFinanceRequest;
export const PATCH = proxyFinanceRequest;
export const DELETE = proxyFinanceRequest;
