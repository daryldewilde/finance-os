"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dayjs from "dayjs";
import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import Button from "@mui/material/Button";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Typography from "@mui/material/Typography";
import AddTransactionModal from "@/components/AddTransactionModal";
import AppPage from "@/components/AppPage";
import { useTransactionsQuery } from "@/services/transactions";
import type { TransactionApiRecord } from "@/types/transaction";
import { formatAmount } from "@/utils/formatAmount";
import { useLanguage } from "@/i18n/LanguageContext";

const filterOptions = ["All", "Expense", "Income"] as const;
type FilterOption = (typeof filterOptions)[number];

const getTransactionTypeLabel = (record: TransactionApiRecord): Exclude<FilterOption, "All"> =>
  record.transaction_type.toLowerCase() === "income" ? "Income" : "Expense";

const getCategory = (record: TransactionApiRecord): string =>
  record.category_name?.trim() || getTransactionTypeLabel(record);

const downloadTransactions = (transactions: TransactionApiRecord[]) => {
  const rows = [
    ["Merchant", "Category", "Date", "Amount"],
    ...transactions.map((transaction) => [
      transaction.merchant,
      getCategory(transaction),
      dayjs(transaction.transaction_date).format("YYYY-MM-DD"),
      String(transaction.amount),
    ]),
  ];
  const csv = rows
    .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "financeos-transactions.csv";
  anchor.click();
  URL.revokeObjectURL(url);
};

export default function TransactionsPage() {
  const router = useRouter();
  const { locale, t, translateCategory, translateStatus, formatDate } = useLanguage();
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<FilterOption>("All");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const { data: transactions = [], isLoading, error, refetch, isFetching } =
    useTransactionsQuery();

  const filteredTransactions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return transactions.filter((transaction) => {
      const cat = getCategory(transaction);
      const translatedCat = translateCategory(cat);
      const matchesQuery =
        transaction.merchant.toLowerCase().includes(normalizedQuery) ||
        cat.toLowerCase().includes(normalizedQuery) ||
        translatedCat.toLowerCase().includes(normalizedQuery) ||
        getTransactionTypeLabel(transaction).toLowerCase().includes(normalizedQuery) ||
        String(transaction.amount).includes(normalizedQuery);
      return (
        matchesQuery &&
        (activeFilter === "All" || getTransactionTypeLabel(transaction) === activeFilter)
      );
    });
  }, [activeFilter, query, transactions, translateCategory]);

  const filteredStats = useMemo(() => {
    let income = 0;
    let expenses = 0;
    for (const tx of filteredTransactions) {
      if (tx.amount >= 0) income += Number(tx.amount);
      else expenses += Math.abs(Number(tx.amount));
    }
    return { income, expenses };
  }, [filteredTransactions]);

  const thisMonthCount = transactions.filter((transaction) => {
    const date = dayjs(transaction.transaction_date);
    return date.isValid() && date.isSame(dayjs(), "month");
  }).length;

  const getFilterLabel = (opt: FilterOption) => {
    if (opt === "All") return t.transactions.filterAll;
    if (opt === "Expense") return t.transactions.filterExpense;
    return t.transactions.filterIncome;
  };

  return (
    <AppPage
      title={t.transactions.title}
      subtitle={t.transactions.subtitle(thisMonthCount)}
      action={
        <>
          <Button
            onClick={() => downloadTransactions(transactions)}
            disabled={!transactions.length}
            sx={{
              border: "1px solid var(--border)",
              borderRadius: "8px",
              color: "var(--text)",
              backgroundColor: "var(--surface)",
              px: 1.75,
              py: 0.75,
              fontSize: 13,
              textTransform: "none",
              "&:hover": { borderColor: "#8A7239", backgroundColor: "var(--surface-hover)" },
            }}
          >
            {t.common.exportCsv}
          </Button>
          <Button
            startIcon={<AddIcon />}
            onClick={() => setIsAddModalOpen(true)}
            sx={{
              borderRadius: "8px",
              backgroundColor: "#C9A24B",
              color: "#0F1319",
              px: 2,
              py: 0.75,
              fontSize: 13,
              fontWeight: 600,
              textTransform: "none",
              "&:hover": { backgroundColor: "#D5A947" },
            }}
          >
            {t.common.addTransaction}
          </Button>
        </>
      }
    >
      {/* Search & Filter Controls */}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25, mb: 2.5 }}>
        <Box
          sx={{
            flex: "1 1 260px",
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            borderRadius: "9px",
            px: 1.5,
            "&:focus-within": { borderColor: "#C9A24B" },
          }}
        >
          <SearchIcon sx={{ fontSize: 18, color: "var(--text-mute)", mr: 1 }} />
          <InputBase
            fullWidth
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.transactions.searchPlaceholder}
            aria-label={t.transactions.searchAriaLabel}
            sx={{
              height: 40,
              color: "var(--text)",
              fontSize: 13.5,
              "& input::placeholder": { color: "var(--text-mute)", opacity: 1 },
            }}
          />
          {query && (
            <IconButton
              size="small"
              onClick={() => setQuery("")}
              sx={{ color: "var(--text-mute)", p: 0.5 }}
            >
              <ClearIcon sx={{ fontSize: 16 }} />
            </IconButton>
          )}
        </Box>

        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
          {filterOptions.map((option) => {
            const active = activeFilter === option;
            return (
              <Button
                key={option}
                onClick={() => setActiveFilter(option)}
                sx={{
                  minWidth: 0,
                  px: 1.75,
                  height: 40,
                  borderRadius: "9px",
                  border: `1px solid ${active ? "#8A7239" : "var(--border)"}`,
                  backgroundColor: active ? "rgba(201, 162, 75, 0.14)" : "var(--surface)",
                  color: active ? "var(--gold)" : "var(--text-mute)",
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  textTransform: "none",
                  "&:hover": {
                    backgroundColor: active
                      ? "rgba(201, 162, 75, 0.2)"
                      : "var(--surface-hover)",
                  },
                }}
              >
                {getFilterLabel(option)}
              </Button>
            );
          })}
        </Box>
      </Box>

      {/* Filtered Summary Strip */}
      {transactions.length > 0 && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" },
            gap: 1.5,
            mb: 2.5,
          }}
        >
          <Box
            sx={{
              p: 1.75,
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <Typography sx={{ fontSize: 11.5, color: "var(--text-mute)" }}>
              {t.transactions.totalFiltered}
            </Typography>
            <Typography sx={{ mt: 0.35, fontSize: 17, fontWeight: 600, color: "var(--text)" }}>
              {filteredTransactions.length}
            </Typography>
          </Box>
          <Box
            sx={{
              p: 1.75,
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <Typography sx={{ fontSize: 11.5, color: "var(--text-mute)" }}>
              {t.transactions.totalIncome}
            </Typography>
            <Typography
              sx={{
                mt: 0.35,
                fontSize: 17,
                fontWeight: 600,
                color: "var(--green)",
                fontFamily: "var(--font-geist-mono), monospace",
              }}
            >
              {filteredStats.income === 0
                ? "0 FCFA"
                : formatAmount(filteredStats.income, locale)}
            </Typography>
          </Box>
          <Box
            sx={{
              p: 1.75,
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <Typography sx={{ fontSize: 11.5, color: "var(--text-mute)" }}>
              {t.transactions.totalExpenses}
            </Typography>
            <Typography
              sx={{
                mt: 0.35,
                fontSize: 17,
                fontWeight: 600,
                color: "var(--red)",
                fontFamily: "var(--font-geist-mono), monospace",
              }}
            >
              {filteredStats.expenses === 0
                ? "0 FCFA"
                : formatAmount(-filteredStats.expenses, locale)}
            </Typography>
          </Box>
        </Box>
      )}

      {isLoading ? (
        <Box
          sx={{
            py: 6,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: 1.5,
            color: "var(--text-mute)",
          }}
        >
          <CircularProgress size={18} sx={{ color: "#C9A24B" }} />
          <Typography sx={{ fontSize: 14 }}>{t.transactions.loading}</Typography>
        </Box>
      ) : error ? (
        <Box
          sx={{
            minHeight: 280,
            display: "grid",
            placeContent: "center",
            justifyItems: "center",
            textAlign: "center",
            borderRadius: "12px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            p: 3,
          }}
        >
          <Typography sx={{ color: "var(--red)", fontSize: 28, mb: 1 }}>⚠</Typography>
          <Typography sx={{ color: "var(--text)", fontFamily: "Georgia, serif", fontSize: 18 }}>
            {t.transactions.loadErrorTitle}
          </Typography>
          <Typography sx={{ mt: 0.6, color: "var(--text-mute)", fontSize: 14 }}>
            {error instanceof Error ? error.message : t.transactions.loadErrorFallback}
          </Typography>
          <Button
            onClick={() => void refetch()}
            disabled={isFetching}
            sx={{
              mt: 2,
              px: 2,
              backgroundColor: "#C9A24B",
              color: "#0F1319",
              textTransform: "none",
              "&:hover": { backgroundColor: "#D5A947" },
            }}
          >
            {t.common.retry}
          </Button>
        </Box>
      ) : transactions.length === 0 ? (
        <Box
          sx={{
            minHeight: 300,
            display: "grid",
            placeContent: "center",
            justifyItems: "center",
            textAlign: "center",
            borderRadius: "12px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            p: 3,
          }}
        >
          <Typography sx={{ color: "var(--text-faint)", fontSize: 28, mb: 1 }}>☰</Typography>
          <Typography sx={{ color: "var(--text)", fontFamily: "Georgia, serif", fontSize: 18 }}>
            {t.transactions.emptyTitle}
          </Typography>
          <Typography sx={{ mt: 0.6, color: "var(--text-mute)", fontSize: 14 }}>
            {t.transactions.emptySubtitle}
          </Typography>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25, mt: 2.5 }}>
            <Button
              startIcon={<AddIcon />}
              onClick={() => setIsAddModalOpen(true)}
              sx={{
                px: 2,
                backgroundColor: "#C9A24B",
                color: "#0F1319",
                fontWeight: 600,
                textTransform: "none",
                "&:hover": { backgroundColor: "#D5A947" },
              }}
            >
              {t.common.addTransaction}
            </Button>
            <Button
              onClick={() => router.push("/statements")}
              sx={{
                px: 2,
                border: "1px solid var(--border)",
                color: "var(--text)",
                textTransform: "none",
                "&:hover": { borderColor: "#8A7239" },
              }}
            >
              {t.transactions.uploadStatement}
            </Button>
          </Box>
        </Box>
      ) : filteredTransactions.length ? (
        <Box
          sx={{
            borderRadius: "12px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1.6fr 1fr auto", sm: "2fr 1.1fr 1fr 0.8fr auto" },
              gap: 2,
              px: { xs: 2, sm: 2.5 },
              py: 1.5,
              borderBottom: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              color: "var(--text-faint)",
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <Box>{t.transactions.colMerchant}</Box>
            <Box>{t.transactions.colCategory}</Box>
            <Box sx={{ display: { xs: "none", sm: "block" } }}>{t.transactions.colDate}</Box>
            <Box sx={{ display: { xs: "none", sm: "block" } }}>{t.transactions.colStatus}</Box>
            <Box sx={{ textAlign: "right" }}>{t.transactions.colAmount}</Box>
          </Box>

          {filteredTransactions.map((transaction, index) => {
            const cat = getCategory(transaction);
            return (
              <Box
                key={transaction.id}
                component={Link}
                href={`/transactions/${transaction.id}`}
                sx={{
                  display: "grid",
                  gridTemplateColumns: {
                    xs: "1.6fr 1fr auto",
                    sm: "2fr 1.1fr 1fr 0.8fr auto",
                  },
                  gap: 2,
                  alignItems: "center",
                  px: { xs: 2, sm: 2.5 },
                  minHeight: 58,
                  textDecoration: "none",
                  borderBottom:
                    index < filteredTransactions.length - 1
                      ? "1px solid var(--border-subtle)"
                      : "none",
                  transition: "background-color 140ms ease",
                  "&:hover": { backgroundColor: "var(--surface-hover)" },
                }}
              >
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
                  <Typography
                    sx={{
                      display: { xs: "block", sm: "none" },
                      color: "var(--text-faint)",
                      fontSize: 11.5,
                    }}
                  >
                    {formatDate(transaction.transaction_date)}
                  </Typography>
                </Box>

                <Box>
                  <Box
                    component="span"
                    sx={{
                      display: "inline-block",
                      px: 1,
                      py: 0.3,
                      borderRadius: "6px",
                      backgroundColor: "var(--surface-2)",
                      border: "1px solid var(--border)",
                      color: "var(--gold)",
                      fontSize: 12,
                      fontWeight: 500,
                    }}
                  >
                    {translateCategory(cat)}
                  </Box>
                </Box>

                <Typography
                  sx={{
                    display: { xs: "none", sm: "block" },
                    color: "var(--text-mute)",
                    fontSize: 13,
                  }}
                >
                  {formatDate(transaction.transaction_date)}
                </Typography>

                <Typography
                  sx={{
                    display: { xs: "none", sm: "block" },
                    color: "var(--text-mute)",
                    fontSize: 12.5,
                  }}
                >
                  {translateStatus(transaction.status)}
                </Typography>

                <Typography
                  sx={{
                    color: transaction.amount >= 0 ? "var(--green)" : "var(--red)",
                    fontFamily: "var(--font-geist-mono), monospace",
                    fontSize: 13.5,
                    fontWeight: 600,
                    textAlign: "right",
                  }}
                >
                  {formatAmount(Number(transaction.amount), locale)}
                </Typography>
              </Box>
            );
          })}
        </Box>
      ) : (
        <Box
          sx={{
            py: 5,
            textAlign: "center",
            borderRadius: "12px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            color: "var(--text-mute)",
            fontSize: 14,
          }}
        >
          <Typography sx={{ mb: 1.5 }}>{t.transactions.noMatch}</Typography>
          <Button
            size="small"
            onClick={() => {
              setQuery("");
              setActiveFilter("All");
            }}
            sx={{ color: "var(--gold)", textTransform: "none" }}
          >
            {t.transactions.clearFilters}
          </Button>
        </Box>
      )}
      <AddTransactionModal open={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />
    </AppPage>
  );
}
