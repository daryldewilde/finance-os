"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import EastOutlinedIcon from "@mui/icons-material/EastOutlined";
import AddTransactionModal from "@/components/AddTransactionModal";
import AppPage from "@/components/AppPage";
import { useTransactionsQuery } from "@/services/transactions";
import { formatAmount } from "@/utils/formatAmount";
import { useLanguage } from "@/i18n/LanguageContext";

const cardSx = {
  border: "1px solid var(--border)",
  borderRadius: "12px",
  backgroundColor: "var(--surface)",
};

export default function DashboardPage() {
  const { locale, t, translateCategory, formatDate } = useLanguage();
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const { data: transactions = [], isLoading, error } = useTransactionsQuery();

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return t.dashboard.greetingMorning;
    if (hour < 18) return t.dashboard.greetingAfternoon;
    return t.dashboard.greetingEvening;
  }, [t]);

  const summary = useMemo(() => {
    const now = new Date();
    const thisMonth = transactions.filter((transaction) => {
      const date = new Date(transaction.transaction_date);
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    });
    const income = thisMonth.reduce(
      (total, transaction) =>
        transaction.amount > 0 ? total + Number(transaction.amount) : total,
      0
    );
    const spent = thisMonth.reduce(
      (total, transaction) =>
        transaction.amount < 0 ? total + Math.abs(Number(transaction.amount)) : total,
      0
    );
    const balance = transactions.reduce(
      (total, transaction) => total + Number(transaction.amount),
      0
    );
    const totalActivity = Math.max(income + spent, 1);
    const incomeShare = income + spent > 0 ? Math.round((income / totalActivity) * 100) : 50;

    return {
      income,
      spent,
      balance,
      savingsRate: income > 0 ? Math.round(((income - spent) / income) * 100) : 0,
      incomeShare,
      thisMonth,
    };
  }, [transactions]);

  return (
    <AppPage
      title={greeting}
      subtitle={t.dashboard.subtitle}
      action={
        <Button
          startIcon={<AddIcon />}
          onClick={() => setIsAddModalOpen(true)}
          sx={{
            px: 2.25,
            py: 0.9,
            borderRadius: "9px",
            backgroundColor: "#C9A24B",
            color: "#0F1319",
            fontSize: 13.5,
            fontWeight: 600,
            textTransform: "none",
            "&:hover": { backgroundColor: "#D5A947" },
          }}
        >
          {t.common.addTransaction}
        </Button>
      }
    >
      {/* Hero Net Balance Card */}
      <Box
        sx={{
          ...cardSx,
          p: { xs: 2.5, sm: 3.5 },
          mb: 3,
        }}
      >
        <Typography
          sx={{
            color: "var(--text-mute)",
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: "0.14em",
          }}
        >
          {t.dashboard.netActivity}
        </Typography>
        <Typography
          sx={{
            mt: 0.75,
            fontSize: { xs: 32, sm: 42, md: 48 },
            fontWeight: 600,
            lineHeight: 1.15,
            fontFamily: "var(--font-geist-mono), monospace",
            color: summary.balance < 0 ? "var(--red)" : "var(--text)",
          }}
        >
          {summary.balance === 0 ? "0 FCFA" : formatAmount(summary.balance, locale)}
        </Typography>

        <Box sx={{ mt: 2.5 }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", mb: 0.75 }}>
            <Typography sx={{ fontSize: 11.5, color: "var(--text-mute)" }}>
              {t.dashboard.cashFlowRatio}
            </Typography>
            <Typography sx={{ fontSize: 11.5, color: "var(--text-mute)" }}>
              {summary.incomeShare}% {t.transactions.filterIncome} · {100 - summary.incomeShare}%{" "}
              {t.transactions.filterExpense}
            </Typography>
          </Box>
          <Box
            sx={{
              height: 8,
              borderRadius: 99,
              backgroundColor: "rgba(226, 102, 75, 0.35)",
              overflow: "hidden",
              display: "flex",
            }}
          >
            <Box
              sx={{
                width: `${summary.incomeShare}%`,
                height: "100%",
                backgroundColor: "var(--green)",
                transition: "width 240ms ease",
              }}
            />
          </Box>
        </Box>
      </Box>

      {/* Monthly KPI Grid */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" },
          gap: 2,
          mb: 3,
        }}
      >
        {[
          {
            label: t.dashboard.incomeThisMonth,
            value: summary.income,
            color: "var(--green)",
          },
          {
            label: t.dashboard.spentThisMonth,
            value: -summary.spent,
            color: "var(--red)",
          },
          {
            label: t.dashboard.savingsRate,
            value: `${summary.savingsRate}%`,
            color: "var(--gold)",
          },
        ].map((metric) => (
          <Box key={metric.label} sx={{ ...cardSx, p: 2.5 }}>
            <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5, fontWeight: 500 }}>
              {metric.label}
            </Typography>
            <Typography
              sx={{
                mt: 0.75,
                fontFamily: "var(--font-geist-mono), monospace",
                fontSize: { xs: 20, md: 23 },
                fontWeight: 600,
                color: metric.color,
              }}
            >
              {typeof metric.value === "number"
                ? metric.value === 0
                  ? "0 FCFA"
                  : formatAmount(metric.value, locale)
                : metric.value}
            </Typography>
          </Box>
        ))}
      </Box>

      {/* AI Insight Banner */}
      <Box
        sx={{
          ...cardSx,
          p: { xs: 2.25, sm: 2.75 },
          mb: 3.5,
          borderColor: "rgba(201, 162, 75, 0.45)",
          background:
            "linear-gradient(110deg, rgba(201, 162, 75, 0.12) 0%, var(--surface) 65%)",
          display: "flex",
          flexDirection: { xs: "column", sm: "row" },
          alignItems: { xs: "flex-start", sm: "center" },
          justifyContent: "space-between",
          gap: 2,
        }}
      >
        <Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 0.75 }}>
            <AutoAwesomeOutlinedIcon sx={{ fontSize: 16, color: "var(--gold)" }} />
            <Typography
              sx={{
                color: "var(--gold)",
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: "0.12em",
              }}
            >
              {t.dashboard.assistantInsightLabel}
            </Typography>
          </Box>
          <Typography sx={{ color: "var(--text)", fontSize: 13.5, lineHeight: 1.6 }}>
            {summary.thisMonth.length
              ? t.dashboard.assistantInsightWithTx(summary.thisMonth.length)
              : t.dashboard.assistantInsightEmpty}
          </Typography>
        </Box>

        <Button
          component={Link}
          href="/assistant"
          endIcon={<EastOutlinedIcon sx={{ fontSize: 16 }} />}
          sx={{
            px: 2,
            py: 0.85,
            borderRadius: "8px",
            border: "1px solid rgba(201, 162, 75, 0.45)",
            backgroundColor: "rgba(201, 162, 75, 0.12)",
            color: "var(--gold)",
            fontSize: 13,
            fontWeight: 600,
            textTransform: "none",
            whiteSpace: "nowrap",
            flexShrink: 0,
            "&:hover": {
              backgroundColor: "rgba(201, 162, 75, 0.22)",
              borderColor: "#C9A24B",
            },
          }}
        >
          {t.dashboard.askAssistantCta}
        </Button>
      </Box>

      {/* Recent Transactions Section */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 1.5,
        }}
      >
        <Typography
          sx={{
            color: "var(--text-mute)",
            fontSize: 11.5,
            fontWeight: 600,
            letterSpacing: "0.12em",
          }}
        >
          {t.dashboard.recentTransactions}
        </Typography>
        <Link
          href="/transactions"
          style={{
            color: "var(--gold)",
            fontSize: 12.5,
            fontWeight: 500,
            textDecoration: "none",
          }}
        >
          {t.dashboard.viewAll} →
        </Link>
      </Box>

      <Box sx={{ ...cardSx, overflow: "hidden" }}>
        {isLoading ? (
          <Box sx={{ py: 5, display: "flex", justifyContent: "center" }}>
            <CircularProgress size={20} sx={{ color: "#C9A24B" }} />
          </Box>
        ) : error ? (
          <Typography sx={{ p: 3, color: "var(--red)", fontSize: 14 }}>
            {error instanceof Error ? error.message : t.dashboard.loadError}
          </Typography>
        ) : transactions.length ? (
          transactions.slice(0, 6).map((transaction, index, list) => {
            const rawCategory =
              transaction.category_name?.trim() ||
              (transaction.transaction_type === "income" ? "Income" : "Expense");
            return (
              <Box
                key={transaction.id}
                component={Link}
                href={`/transactions/${transaction.id}`}
                sx={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 2,
                  px: { xs: 2, sm: 2.5 },
                  py: 1.6,
                  textDecoration: "none",
                  borderBottom:
                    index < list.length - 1 ? "1px solid var(--border-subtle)" : "none",
                  transition: "background-color 140ms ease",
                  "&:hover": { backgroundColor: "var(--surface-hover)" },
                }}
              >
                <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", minWidth: 0 }}>
                  <Box
                    sx={{
                      width: 38,
                      height: 38,
                      display: "grid",
                      placeItems: "center",
                      backgroundColor: "var(--surface-2)",
                      border: "1px solid var(--border)",
                      color: "var(--gold)",
                      borderRadius: "9px",
                      flexShrink: 0,
                      fontSize: 15,
                    }}
                  >
                    ◈
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography
                      sx={{
                        color: "var(--text)",
                        fontSize: 14,
                        fontWeight: 500,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {transaction.merchant}
                    </Typography>
                    <Typography sx={{ color: "var(--text-mute)", fontSize: 12, mt: 0.2 }}>
                      {translateCategory(rawCategory)} ·{" "}
                      {formatDate(transaction.transaction_date, {
                        month: "short",
                        day: "numeric",
                      })}
                    </Typography>
                  </Box>
                </Box>
                <Typography
                  sx={{
                    fontFamily: "var(--font-geist-mono), monospace",
                    fontSize: 14,
                    fontWeight: 600,
                    color: transaction.amount >= 0 ? "var(--green)" : "var(--red)",
                    flexShrink: 0,
                  }}
                >
                  {formatAmount(Number(transaction.amount), locale)}
                </Typography>
              </Box>
            );
          })
        ) : (
          <Typography sx={{ p: 3, color: "var(--text-mute)", fontSize: 14 }}>
            {t.dashboard.noTransactionsYet}
          </Typography>
        )}
      </Box>

      <AddTransactionModal open={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
    </AppPage>
  );
}
