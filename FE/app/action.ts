"use server"

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import apiClient, { getApiErrorMessage } from "@/apiClient";
import type { CreateTransactionPayload, TransactionApiRecord } from "@/types/transaction";

export type AuthActionState = {
  error: string;
  success: boolean;
};


export async function logoutUser() {
  const cookieStore = await cookies();

  cookieStore.delete("auth_token");
  redirect("/login");
}

export async function submitLoginForm(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const email = normalizeString(formData.get("email"));
  const password = normalizeString(formData.get("password"));

  if (!email || !password) {
    return { error: "Email and password are required.", success: false };
  }

  if (!isValidEmail(email)) {
    return { error: "Please enter a valid email address.", success: false };
  }

  if (password.length < 8) {
    return {
      error: "Password must be at least 8 characters long.",
      success: false,
    };
  }

  try {
    const response = await apiClient.post("/auth/login", {
      email,
      password,
    });

    await storeAuthToken(response.data?.access_token);
    return { error: "", success: true };
  } catch (error: unknown) {
    const message = getApiErrorMessage(error, "Login failed. Please try again.");
    return { error: message, success: false };
  }
}

export async function submitSignupForm(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const name = normalizeString(formData.get("name"));
  const email = normalizeString(formData.get("email"));
  const password = normalizeString(formData.get("password"));
  const confirmPassword = normalizeString(formData.get("confirmPassword"));

  if (!name) {
    return { error: "Name is required.", success: false };
  }

  if (!email || !password) {
    return { error: "Email and password are required.", success: false };
  }

  if (!isValidEmail(email)) {
    return { error: "Please enter a valid email address.", success: false };
  }

  if (password.length < 8) {
    return {
      error: "Password must be at least 8 characters long.",
      success: false,
    };
  }

  if (password !== confirmPassword) {
    return { error: "Passwords do not match.", success: false };
  }

  try {
    const response = await apiClient.post("/auth/signup", {
      name,
      email,
      password,
    });

    await storeAuthToken(response.data?.access_token);
    return { error: "", success: true };
  } catch (error: unknown) {
    const message = getApiErrorMessage(error, "Signup failed. Please try again.");
    return { error: message, success: false };
  }
}

export async function createTransactionAction(
  payload: CreateTransactionPayload,
): Promise<TransactionApiRecord> {
  try {
    const response = await apiClient.post("/transactions", payload);
    revalidatePath("/transactions");
    revalidatePath("/dashboard");
    revalidatePath("/budgets");
    revalidatePath("/reports");
    return response.data as TransactionApiRecord;
  } catch (error: unknown) {
    const message = getApiErrorMessage(error, "Failed to create transaction.");
    throw new Error(message);
  }
}

const normalizeString = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value.trim() : "";

const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const storeAuthToken = async (token?: string) => {
  if (!token) return;

  const cookieStore = await cookies();
  cookieStore.set("auth_token", token, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
};