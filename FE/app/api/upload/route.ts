import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const accountId = formData.get("account_id") as string | null;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // Validate file
    const allowedExtensions = [".csv", ".pdf", ".txt"];
    const fileName = file.name.toLowerCase();
    const fileExt = "." + fileName.split(".").pop();

    if (!allowedExtensions.includes(fileExt)) {
      return NextResponse.json(
        { error: `Unsupported file type. Allowed: ${allowedExtensions.join(", ")}` },
        { status: 400 }
      );
    }

    const maxSize = 10 * 1024 * 1024; // 10 MB
    if (file.size > maxSize) {
      return NextResponse.json({ error: "File size exceeds 10 MB" }, { status: 400 });
    }

    // Forward to backend
    const backendFormData = new FormData();
    backendFormData.append("file", file);
    if (accountId) {
      backendFormData.append("account_id", accountId);
    }

    const backendUrl = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";
    const background = request.nextUrl.searchParams.get("background");
    const uploadEndpoint =
      background === "true"
        ? `${backendUrl}/assistant/sessions/upload?background=true`
        : `${backendUrl}/assistant/sessions/upload`;

    const response = await fetch(uploadEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: backendFormData,
    });

    if (!response.ok) {
      const backendError = await response.json().catch(() => null);
      return NextResponse.json(
        { error: backendError?.detail ?? backendError?.error ?? "Upload failed" },
        { status: response.status },
      );
    }

    return NextResponse.json(await response.json(), { status: response.status });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: 500 }
    );
  }
}
