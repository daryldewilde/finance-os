"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";
import AppPage from "@/components/AppPage";
import { useTransactionsQuery } from "@/services/transactions";
import { formatAbsAmount, formatAmount } from "@/utils/formatAmount";
import { useLanguage } from "@/i18n/LanguageContext";

type OpsCostResponse = {
  dependencies: {
    status: string;
    database: { status: string; dialect: string; latency_ms: number | null };
    redis: { status: string; latency_ms: number | null };
  };
  system_ai_usage: {
    calls_total: number;
    cache_hit_rate_percent: number;
    total_tokens: number;
    total_cost_usd: number;
  };
  unit_economics: {
    estimated_monthly_fixed_infra_usd: number;
    projected_1000_users_monthly_ai_usd: number;
    projected_1000_users_monthly_total_usd: number;
  };
  reliability: {
    total: number;
    error_rate_percent: number;
    global_p95_ms: number;
  };
};

export default function ReportsPage() {
  const { locale, t, translateCategory } = useLanguage();
  const { data: transactions = [], isLoading, error } = useTransactionsQuery();
  const { data: opsCost } = useQuery<OpsCostResponse>({
    queryKey: ["ops-cost"],
    queryFn: async () => {
      const response = await fetch("/api/ops/cost", { cache: "no-store" });
      if (!response.ok) {
        throw new Error("Could not load ops cost data");
      }
      return (await response.json()) as OpsCostResponse;
    },
    retry: false,
  });
  const intlLocale = locale === "fr" ? "fr-FR" : "en-US";

  const months = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 6 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth() - 5 + index, 1);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const spent = transactions.reduce((total, transaction) => {
        const transactionDate = new Date(transaction.transaction_date);
        return transactionDate.getFullYear() === date.getFullYear() &&
          transactionDate.getMonth() === date.getMonth() &&
          transaction.amount < 0
          ? total + Math.abs(Number(transaction.amount))
          : total;
      }, 0);
      return {
        key,
        label: date.toLocaleDateString(intlLocale, { month: "short" }),
        spent,
      };
    });
  }, [transactions, intlLocale]);

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.amount < 0) {
        const cat = tx.category_name?.trim() || "Expense";
        map.set(cat, (map.get(cat) ?? 0) + Math.abs(Number(tx.amount)));
      }
    }
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [transactions]);

  const maxSpent = Math.max(1, ...months.map((month) => month.spent));
  const totalSixMonthSpent = months.reduce((total, month) => total + month.spent, 0);
  const averageMonthlySpent = totalSixMonthSpent / 6;
  const maxCategoryAmount = Math.max(1, ...categoryTotals.map((c) => c.amount));

  return (
    <AppPage
      title={t.reports.title}
      subtitle={t.reports.subtitle}
      action={
        <Button
          onClick={() => window.print()}
          sx={{
            border: "1px solid var(--border)",
            borderRadius: "8px",
            color: "var(--text)",
            backgroundColor: "var(--surface)",
            px: 2,
            py: 0.8,
            fontSize: 13,
            textTransform: "none",
            "&:hover": { borderColor: "#8A7239", backgroundColor: "var(--surface-hover)" },
          }}
        >
          {t.reports.downloadPdf}
        </Button>
      }
    >
      {/* Summary KPI Row */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)" },
          gap: 2,
          mb: 3,
        }}
      >
        <Box
          sx={{
            p: 2.5,
            borderRadius: "12px",
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5 }}>
            {t.reports.sixMonthSpending}
          </Typography>
          <Typography
            sx={{
              mt: 0.6,
              fontSize: { xs: 20, md: 24 },
              fontWeight: 600,
              color: "#E2664B",
              fontFamily: "var(--font-geist-mono), monospace",
            }}
          >
            {totalSixMonthSpent === 0 ? "0 FCFA" : formatAmount(-totalSixMonthSpent, locale)}
          </Typography>
        </Box>
        <Box
          sx={{
            p: 2.5,
            borderRadius: "12px",
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5 }}>
            {t.reports.averageMonthly}
          </Typography>
          <Typography
            sx={{
              mt: 0.6,
              fontSize: { xs: 20, md: 24 },
              fontWeight: 600,
              color: "#C9A24B",
              fontFamily: "var(--font-geist-mono), monospace",
            }}
          >
            {formatAbsAmount(averageMonthlySpent, locale)}
          </Typography>
        </Box>
      </Box>

      {/* Monthly Bar Chart Card */}
      <Box
        sx={{
          p: { xs: 2.25, sm: 3 },
          borderRadius: "12px",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          mb: 3,
        }}
      >
        <Typography
          sx={{
            color: "var(--text-mute)",
            fontSize: 11.5,
            fontWeight: 600,
            letterSpacing: "0.12em",
            mb: 2.5,
          }}
        >
          {t.reports.spendingByMonth}
        </Typography>

        <Box
          role="img"
          aria-label={t.reports.chartAriaLabel}
          sx={{
            height: 240,
            display: "grid",
            gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
            alignItems: "end",
            gap: { xs: 1, sm: 2 },
            px: 0.5,
            borderBottom: "1px solid var(--border)",
          }}
        >
          {months.map((month) => (
            <Box
              key={month.key}
              sx={{
                height: "100%",
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                alignItems: "center",
                gap: 0.75,
              }}
            >
              {month.spent > 0 && (
                <Typography
                  sx={{
                    fontSize: { xs: 9.5, sm: 11 },
                    color: "#C9A24B",
                    fontFamily: "var(--font-geist-mono), monospace",
                  }}
                >
                  {Math.round(month.spent).toLocaleString(intlLocale)}
                </Typography>
              )}
              <Box
                title={`${month.label}: ${
                  month.spent ? formatAmount(-month.spent, locale) : "0 FCFA"
                }`}
                sx={{
                  width: "100%",
                  maxWidth: 68,
                  minHeight: month.spent ? 8 : 2,
                  height: month.spent ? `${Math.max((month.spent / maxSpent) * 76, 6)}%` : "2px",
                  borderRadius: "6px 6px 0 0",
                  background: month.spent
                    ? "linear-gradient(180deg, #E4BD68 0%, #C9A24B 100%)"
                    : "var(--border)",
                  transition: "height 220ms ease",
                }}
              />
            </Box>
          ))}
        </Box>

        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
            gap: { xs: 1, sm: 2 },
            mt: 1.5,
          }}
        >
          {months.map((month) => (
            <Typography
              key={month.key}
              sx={{
                color: "var(--text-mute)",
                textAlign: "center",
                fontSize: 12,
                fontWeight: 500,
                textTransform: "capitalize",
              }}
            >
              {month.label}
            </Typography>
          ))}
        </Box>
      </Box>

      {/* Category Breakdown Card */}
      {categoryTotals.length > 0 && (
        <Box
          sx={{
            p: { xs: 2.25, sm: 3 },
            borderRadius: "12px",
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          <Typography
            sx={{
              color: "var(--text-mute)",
              fontSize: 11.5,
              fontWeight: 600,
              letterSpacing: "0.12em",
              mb: 2,
            }}
          >
            {t.reports.categoryBreakdown}
          </Typography>
          <Box sx={{ display: "grid", gap: 1.75 }}>
            {categoryTotals.map((item) => {
              const barPercent = Math.max((item.amount / maxCategoryAmount) * 100, 4);
              return (
                <Box key={item.category}>
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: 0.6 }}>
                    <Typography sx={{ fontSize: 13.5, fontWeight: 500, color: "var(--text)" }}>
                      {translateCategory(item.category)}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: "var(--text)",
                        fontFamily: "var(--font-geist-mono), monospace",
                      }}
                    >
                      {formatAbsAmount(item.amount, locale)}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      height: 8,
                      borderRadius: 99,
                      backgroundColor: "var(--surface-2)",
                      overflow: "hidden",
                    }}
                  >
                    <Box
                      sx={{
                        width: `${barPercent}%`,
                        height: "100%",
                        borderRadius: 99,
                        backgroundColor: "#C9A24B",
                      }}
                    />
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      )}

      {isLoading ? (
        <Typography sx={{ mt: 2, color: "var(--text-mute)", fontSize: 13 }}>{t.reports.loading}</Typography>
      ) : error ? (
        <Typography sx={{ mt: 2, color: "#E2664B", fontSize: 13 }}>
          {error instanceof Error ? error.message : t.reports.loadError}
        </Typography>
      ) : transactions.length === 0 ? (
        <Typography sx={{ mt: 2, color: "var(--text-faint)", fontSize: 13 }}>{t.reports.empty}</Typography>
      ) : null}

      {opsCost && (
        <Box
          sx={{
            mt: 3,
            p: { xs: 2.25, sm: 3 },
            borderRadius: "12px",
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        >
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 1.5, mb: 2 }}>
            <Typography
              sx={{
                color: "var(--text-mute)",
                fontSize: 11.5,
                fontWeight: 600,
                letterSpacing: "0.12em",
              }}
            >
              {t.reports.opsTitle}
            </Typography>
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              {[
                {
                  label: `${t.reports.opsDatabase} (${opsCost.dependencies.database.dialect})`,
                  ok: opsCost.dependencies.database.status === "ok",
                  ms: opsCost.dependencies.database.latency_ms,
                },
                {
                  label: t.reports.opsRedis,
                  ok: opsCost.dependencies.redis.status === "ok",
                  ms: opsCost.dependencies.redis.latency_ms,
                },
              ].map((dep) => (
                <Box
                  key={dep.label}
                  sx={{
                    px: 1.15,
                    py: 0.35,
                    borderRadius: 99,
                    fontSize: 11.5,
                    fontWeight: 600,
                    backgroundColor: dep.ok ? "rgba(111, 191, 139, 0.12)" : "rgba(226, 102, 75, 0.14)",
                    border: dep.ok ? "1px solid rgba(111, 191, 139, 0.3)" : "1px solid rgba(226, 102, 75, 0.35)",
                    color: dep.ok ? "#6FBF8B" : "#E2664B",
                  }}
                >
                  {dep.label}: {dep.ok ? (dep.ms !== null ? `${dep.ms}ms` : "OK") : "Down"}
                </Box>
              ))}
            </Box>
          </Box>

          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(4, 1fr)" },
              gap: 1.75,
            }}
          >
            <Box sx={{ p: 1.75, borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Typography sx={{ color: "var(--text-mute)", fontSize: 11.5 }}>{t.reports.opsErrorRate}</Typography>
              <Typography sx={{ mt: 0.5, color: "var(--text)", fontSize: 16, fontWeight: 600, fontFamily: "var(--font-geist-mono), monospace" }}>
                {opsCost.reliability.error_rate_percent.toFixed(1)}% · {opsCost.reliability.global_p95_ms}ms
              </Typography>
            </Box>
            <Box sx={{ p: 1.75, borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Typography sx={{ color: "var(--text-mute)", fontSize: 11.5 }}>{t.reports.opsAiCalls}</Typography>
              <Typography sx={{ mt: 0.5, color: "var(--text)", fontSize: 16, fontWeight: 600, fontFamily: "var(--font-geist-mono), monospace" }}>
                {opsCost.system_ai_usage.calls_total} ({opsCost.system_ai_usage.cache_hit_rate_percent.toFixed(0)}%)
              </Typography>
            </Box>
            <Box sx={{ p: 1.75, borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Typography sx={{ color: "var(--text-mute)", fontSize: 11.5 }}>{t.reports.opsMeasuredSpend}</Typography>
              <Typography sx={{ mt: 0.5, color: "#6FBF8B", fontSize: 16, fontWeight: 600, fontFamily: "var(--font-geist-mono), monospace" }}>
                ${opsCost.system_ai_usage.total_cost_usd.toFixed(6)}
              </Typography>
            </Box>
            <Box sx={{ p: 1.75, borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)" }}>
              <Typography sx={{ color: "var(--text-mute)", fontSize: 11.5 }}>{t.reports.opsProjected1k}</Typography>
              <Typography sx={{ mt: 0.5, color: "#C9A24B", fontSize: 16, fontWeight: 600, fontFamily: "var(--font-geist-mono), monospace" }}>
                ${opsCost.unit_economics.projected_1000_users_monthly_total_usd.toFixed(2)}/mo
              </Typography>
              <Typography sx={{ mt: 0.3, color: "var(--text-faint)", fontSize: 11 }}>
                {t.reports.opsInfraIncluded(
                  opsCost.unit_economics.estimated_monthly_fixed_infra_usd,
                  opsCost.unit_economics.projected_1000_users_monthly_ai_usd,
                )}
              </Typography>
            </Box>
          </Box>
        </Box>
      )}
    </AppPage>
  );
}
