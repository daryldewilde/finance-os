import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createTransactionAction } from "@/app/action";
import type { CreateTransactionPayload, TransactionApiRecord } from "@/types/transaction";

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();

  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

export async function fetchTransactions(limit: number = 100): Promise<TransactionApiRecord[]> {
  const response = await fetch(`/api/transactions?limit=${limit}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const payload = await parseResponse<{ message?: string; detail?: string }>(response);
    throw new Error(payload?.detail || payload?.message || "Failed to load transactions.");
  }

  const payload = await parseResponse<
    TransactionApiRecord[] | { items: TransactionApiRecord[] }
  >(response);
  if (Array.isArray(payload)) {
    return payload;
  }
  if (payload && Array.isArray(payload.items)) {
    return payload.items;
  }
  throw new Error("Unexpected transaction response from the server.");
}

export async function fetchTransactionById(transactionId: number): Promise<TransactionApiRecord> {
  const response = await fetch(`/api/transactions/${transactionId}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const payload = await parseResponse<{ message?: string; detail?: string }>(response);
    throw new Error(payload?.detail || payload?.message || "Failed to load transaction.");
  }

  const payload = await parseResponse<TransactionApiRecord>(response);
  if (!payload || typeof payload.id !== "number") {
    throw new Error("Unexpected transaction response from the server.");
  }
  return payload;
}

export async function createTransaction(payload: CreateTransactionPayload): Promise<TransactionApiRecord> {
  return createTransactionAction(payload);
}

export function useTransactionsQuery() {
  return useQuery({
    queryKey: ["transactions"],
    queryFn: () => fetchTransactions(100),
  });
}

export function useTransactionQuery(transactionId: number) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: ["transactions", transactionId],
    queryFn: () => fetchTransactionById(transactionId),
    enabled: Number.isInteger(transactionId) && transactionId >= 1,
    initialData: () => {
      const cached = queryClient.getQueryData<TransactionApiRecord[]>(["transactions"]);
      return cached?.find((item) => item.id === transactionId);
    },
  });
}

export function useCreateTransactionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createTransaction,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["budgets"] });
    },
  });
}
