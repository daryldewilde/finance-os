import axios from "axios";
import type { CreateAxiosDefaults } from "axios";

export const API_BASE_URL = process.env.EXTERNAL_API_BASE_URL || "http://localhost:8000";

const axiosConfig: CreateAxiosDefaults = {
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
};

const apiClient = axios.create(axiosConfig);

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { detail?: string | Array<{ msg?: string }>; error?: string; message?: string }
      | undefined;
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      const firstMsg = data.detail[0]?.msg;
      if (typeof firstMsg === "string" && firstMsg.trim()) {
        return firstMsg;
      }
    }
    if (typeof data?.error === "string" && data.error.trim()) {
      return data.error;
    }
    if (typeof data?.message === "string" && data.message.trim()) {
      return data.message;
    }
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

const clearAuthToken = async () => {
  if (typeof window !== "undefined") {
    return;
  }

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    cookieStore.delete("auth_token");
  } catch {
    // no-op when cookies cannot be mutated in the current Next context
  }
};

apiClient.interceptors.request.use(async (config) => {
  if (typeof window !== "undefined") {
    return config;
  }

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const token = cookieStore.get("auth_token")?.value;

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // no-op when this client is used outside the Next request lifecycle
  }

  return config;
}, (error) => Promise.reject(error));

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      await clearAuthToken();
    }

    return Promise.reject(error);
  },
);

export default apiClient;