import { NextResponse } from "next/server";
import axios from "axios";
import apiClient from "@/apiClient";

export async function GET(request: Request) {
  const search = new URL(request.url).search;

  try {
    const response = await apiClient.get(`/transactions${search}`);
    return NextResponse.json(response.data, { status: response.status });
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      return NextResponse.json(error.response?.data ?? { message: error.message }, {
        status: error.response?.status ?? 500,
      });
    }

    return NextResponse.json({ message: "Failed to fetch transactions" }, { status: 500 });
  }
}

