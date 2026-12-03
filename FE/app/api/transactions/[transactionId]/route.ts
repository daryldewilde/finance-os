import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import apiClient from "@/apiClient";

type RouteContext = { params: Promise<{ transactionId: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const { transactionId } = await context.params;
  if (!/^\d+$/.test(transactionId)) {
    return NextResponse.json({ message: "Invalid transaction ID." }, { status: 400 });
  }

  try {
    const response = await apiClient.get(`/transactions/${transactionId}`);
    return NextResponse.json(response.data, { status: response.status });
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      const data = error.response?.data as { detail?: string; message?: string } | undefined;
      return NextResponse.json(
        { message: data?.detail ?? data?.message ?? error.message },
        { status: error.response?.status ?? 500 },
      );
    }

    return NextResponse.json({ message: "Failed to fetch transaction." }, { status: 500 });
  }
}

