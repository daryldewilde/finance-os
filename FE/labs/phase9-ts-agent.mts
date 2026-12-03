/**
 * Phase 9: Core Tool-Calling Agent Loop in TypeScript (Vercel AI SDK v7).
 * Run with:
 *   FINANCEOS_TOKEN=<jwt> node FE/labs/phase9-ts-agent.mts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { generateText, jsonSchema, stepCountIs, tool } from "ai";

interface TransactionRecord {
  id: number;
  merchant: string;
  amount: number;
  transaction_type: string;
  category_name: string | null;
  transaction_date: string;
}

interface PaginatedTransactions {
  items: TransactionRecord[];
  total: number;
}

interface StatementMatch {
  statement_id: number;
  filename: string;
  chunk_index: number;
  similarity: number;
  citation: string;
  content: string;
}

interface StatementSearchResponse {
  query: string;
  backend: string;
  results: StatementMatch[];
}

interface SearchTxInput {
  merchant?: string;
  transaction_type?: "expense" | "income";
  limit?: number;
}

interface CalcTotalInput {
  category?: string;
  merchant?: string;
  transaction_type?: "expense" | "income";
}

interface LookupStmtInput {
  query: string;
  limit?: number;
}

interface ProposeBudgetInput {
  name: string;
  category_name: string;
  limit_amount: number;
  currency?: "XOF" | "USD" | "EUR";
}

function loadEnvValue(key: string): string {
  const fromEnv = process.env[key];
  if (fromEnv) return fromEnv;

  const currentFile = fileURLToPath(import.meta.url);
  const repoRoot = path.resolve(path.dirname(currentFile), "../..");
  for (const rel of ["BE/.env", "FE/.env"]) {
    const candidate = path.join(repoRoot, rel);
    if (!fs.existsSync(candidate)) continue;
    const lines = fs.readFileSync(candidate, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      if (trimmed.slice(0, eqIdx).trim() === key) {
        return trimmed
          .slice(eqIdx + 1)
          .trim()
          .replace(/^['"]|['"]$/g, "");
      }
    }
  }
  return "";
}

async function apiFetch<T>(
  baseUrl: string,
  token: string,
  pathname: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`HTTP ${response.status} on ${pathname}: ${body}`);
  }
  return (await response.json()) as T;
}

async function main(): Promise<void> {
  const apiKey = loadEnvValue("GOOGLE_GENERATIVE_AI_API_KEY");
  if (!apiKey) {
    throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is required.");
  }
  const token = process.env.FINANCEOS_TOKEN ?? "";
  if (!token) {
    throw new Error("FINANCEOS_TOKEN env var is required to query FinanceOS API.");
  }

  const baseUrl = process.env.FINANCEOS_API_URL || "http://127.0.0.1:8000";
  const allowMutation = process.env.ALLOW_BUDGET_MUTATION === "true";
  const google = createGoogleGenerativeAI({ apiKey });

  const tools = {
    search_transactions: tool({
      description:
        "Search the authenticated user's FinanceOS transactions filtered by merchant or type.",
      inputSchema: jsonSchema<SearchTxInput>({
        type: "object",
        properties: {
          merchant: { type: "string", description: "Optional merchant substring filter." },
          transaction_type: {
            type: "string",
            enum: ["expense", "income"],
            description: "Optional transaction type filter.",
          },
          limit: { type: "integer", minimum: 1, maximum: 25 },
        },
        additionalProperties: false,
      }),
      execute: async ({ merchant, transaction_type, limit }) => {
        const params = new URLSearchParams();
        const clampedLimit = Math.min(25, Math.max(1, limit ?? 10));
        params.set("limit", String(clampedLimit));
        if (merchant) params.set("merchant", merchant);
        if (transaction_type) params.set("transaction_type", transaction_type);
        const page = await apiFetch<PaginatedTransactions>(
          baseUrl,
          token,
          `/transactions?${params.toString()}`,
        );
        return {
          total_matching: page.total,
          returned: page.items.length,
          transactions: page.items,
        };
      },
    }),

    calculate_spending_total: tool({
      description:
        "Fetch transactions and deterministically compute count, sum, and average spend.",
      inputSchema: jsonSchema<CalcTotalInput>({
        type: "object",
        properties: {
          category: { type: "string", description: "Optional exact category name (e.g. Dining)." },
          merchant: { type: "string", description: "Optional merchant substring." },
          transaction_type: { type: "string", enum: ["expense", "income"] },
        },
        additionalProperties: false,
      }),
      execute: async ({ category, merchant, transaction_type }) => {
        const params = new URLSearchParams({ limit: "100" });
        if (transaction_type) params.set("transaction_type", transaction_type);
        if (merchant) params.set("merchant", merchant);
        const page = await apiFetch<PaginatedTransactions>(
          baseUrl,
          token,
          `/transactions?${params.toString()}`,
        );
        const filtered = page.items.filter((tx) => {
          if (!category) return true;
          return (tx.category_name ?? "").toLowerCase() === category.trim().toLowerCase();
        });
        const total = filtered.reduce((acc, tx) => acc + Math.abs(Number(tx.amount)), 0);
        return {
          count: filtered.length,
          total_amount: Math.round(total * 100) / 100,
          average_amount: filtered.length > 0 ? Math.round((total / filtered.length) * 100) / 100 : 0,
          currency: "XOF",
          matched_merchants: filtered.map((tx) => `${tx.merchant} (${Math.abs(tx.amount)})`),
        };
      },
    }),

    lookup_statement: tool({
      description: "Search uploaded bank statement RAG chunks semantically for statement clauses or fees.",
      inputSchema: jsonSchema<LookupStmtInput>({
        type: "object",
        properties: {
          query: { type: "string", minLength: 2, description: "Semantic query text." },
          limit: { type: "integer", minimum: 1, maximum: 5 },
        },
        required: ["query"],
        additionalProperties: false,
      }),
      execute: async ({ query, limit }) => {
        const params = new URLSearchParams({
          q: query,
          limit: String(Math.min(5, Math.max(1, limit ?? 3))),
        });
        return apiFetch<StatementSearchResponse>(
          baseUrl,
          token,
          `/assistant/sessions/statements/search?${params.toString()}`,
        );
      },
    }),

    propose_create_budget: tool({
      description:
        "Propose creating a new FinanceOS monthly spending budget. Requires explicit human approval before committing.",
      inputSchema: jsonSchema<ProposeBudgetInput>({
        type: "object",
        properties: {
          name: { type: "string", minLength: 2, maxLength: 120 },
          category_name: { type: "string", minLength: 2, maxLength: 80 },
          limit_amount: { type: "number", exclusiveMinimum: 0, maximum: 50000000 },
          currency: { type: "string", enum: ["XOF", "USD", "EUR"] },
        },
        required: ["name", "category_name", "limit_amount"],
        additionalProperties: false,
      }),
      execute: async ({ name, category_name, limit_amount, currency }) => {
        if (limit_amount <= 0 || limit_amount > 50_000_000) {
          return { ok: false, status: "validation_error", detail: "Invalid limit_amount." };
        }
        if (!allowMutation) {
          return {
            ok: false,
            status: "approval_required",
            proposed_budget: {
              name,
              category_name,
              limit_amount,
              currency: currency ?? "XOF",
            },
            message:
              "Blocked state mutation: human approval is required (ALLOW_BUDGET_MUTATION is false).",
          };
        }
        const created = await apiFetch<Record<string, unknown>>(baseUrl, token, "/budgets", {
          method: "POST",
          body: JSON.stringify({
            name,
            category_name,
            limit_amount,
            currency: currency ?? "XOF",
          }),
        });
        return { ok: true, status: "created", budget: created };
      },
    }),
  };

  const prompt =
    process.argv.slice(2).join(" ") ||
    "Check my Dining transactions and calculate my total Dining spend, then try to propose creating a monthly Dining budget of 45000 XOF named 'TS Loop Dining Guard'. Explain clearly what succeeded and why budget creation stopped.";

  const candidateModels = ["gemini-3.5-flash-lite", "gemini-3.5-flash"];
  let lastError: unknown;

  for (const modelName of candidateModels) {
    try {
      let stepIndex = 0;
      const result = await generateText({
        model: google(modelName),
        system:
          "You are the FinanceOS TypeScript Agent. Always inspect live data with tools before answering, perform no math in your head, and respect tool approval blocks faithfully.",
        prompt,
        tools,
        stopWhen: stepCountIs(5),
        timeout: 20000,
        maxRetries: 0,
        onStepFinish: (step) => {
          stepIndex += 1;
          const names = step.toolCalls.map((call) => `${call.toolName}(${JSON.stringify(call.input)})`);
          console.log(
            `[TS Agent Step ${stepIndex}] model=${modelName} finishReason=${step.finishReason} tools=${names.join(", ") || "none"} tokens=${step.usage.totalTokens ?? 0}`,
          );
        },
      });

      console.log("\n=== TYPESCRIPT VERCEL AI SDK AGENT FINAL RESPONSE ===");
      console.log(`Model: ${modelName}`);
      console.log(`Total steps: ${result.steps.length}`);
      console.log(`Answer:\n${result.text}`);
      return;
    } catch (err) {
      lastError = err;
      console.warn(`Model ${modelName} failed, trying fallback:`, err);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

main().catch((err) => {
  console.error("Phase 9 TS Agent failed:", err);
  process.exit(1);
});
