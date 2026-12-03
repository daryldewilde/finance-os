"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import AddIcon from "@mui/icons-material/Add";
import ClearIcon from "@mui/icons-material/Clear";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AppPage from "@/components/AppPage";
import CommonModal from "@/components/CommonModal";
import { formatAbsAmount } from "@/utils/formatAmount";
import { useLanguage } from "@/i18n/LanguageContext";

type Budget = {
  id: number;
  category_name: string;
  limit_amount: number;
  spent_amount: number;
};

const categories = ["Dining", "Shopping", "Bills", "Investing", "Other"];

export default function BudgetsPage() {
  const { locale, t, translateCategory, formatDate } = useLanguage();
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [category, setCategory] = useState("Dining");
  const [limit, setLimit] = useState("");

  const {
    data: budgets = [],
    isLoading,
    error: loadError,
    refetch,
  } = useQuery({
    queryKey: ["budgets"],
    queryFn: async () => {
      const response = await fetch("/api/finance/budgets", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? t.budgets.loadError);
      return payload as Budget[];
    },
  });

  const totals = useMemo(() => {
    const budgeted = budgets.reduce((sum, b) => sum + Number(b.limit_amount), 0);
    const spent = budgets.reduce((sum, b) => sum + Number(b.spent_amount), 0);
    const remaining = Math.max(budgeted - spent, 0);
    return { budgeted, spent, remaining };
  }, [budgets]);

  const saveBudget = async () => {
    const amount = Number(limit);
    if (!Number.isFinite(amount) || amount <= 0) return;
    setIsSaving(true);
    setError("");
    try {
      const response = await fetch("/api/finance/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_name: category,
          name: category,
          limit_amount: amount,
          currency: "XOF",
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail ?? t.budgets.createError);
      setLimit("");
      setIsOpen(false);
      await refetch();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t.budgets.createError);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteBudget = async (id: number) => {
    setError("");
    try {
      const response = await fetch(`/api/finance/budgets/${id}`, { method: "DELETE" });
      if (!response.ok && response.status !== 204) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.detail ?? t.budgets.loadError);
      }
      await refetch();
    } catch (delErr) {
      setError(delErr instanceof Error ? delErr.message : t.budgets.loadError);
    }
  };

  return (
    <AppPage
      title={t.budgets.title}
      subtitle={formatDate(new Date(), { month: "long", year: "numeric" })}
      action={
        <Button
          startIcon={<AddIcon />}
          onClick={() => setIsOpen(true)}
          sx={{
            borderRadius: "8px",
            px: 2,
            py: 0.85,
            backgroundColor: "#C9A24B",
            color: "#0F1319",
            fontSize: 13.5,
            fontWeight: 600,
            textTransform: "none",
            "&:hover": { backgroundColor: "#D5A947" },
          }}
        >
          {t.budgets.newBudget}
        </Button>
      }
    >
      {(error || loadError) && (
        <Typography role="alert" sx={{ mb: 2, color: "var(--red)", fontSize: 13.5 }}>
          {error || (loadError instanceof Error ? loadError.message : t.budgets.loadError)}
        </Typography>
      )}

      {/* Overall Summary Cards */}
      {budgets.length > 0 && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" },
            gap: 2,
            mb: 3.5,
          }}
        >
          {[
            { label: t.budgets.totalBudgeted, value: totals.budgeted, color: "var(--text)" },
            { label: t.budgets.totalSpent, value: totals.spent, color: "var(--gold)" },
            { label: t.budgets.totalRemaining, value: totals.remaining, color: "var(--green)" },
          ].map((card) => (
            <Box
              key={card.label}
              sx={{
                p: 2.25,
                borderRadius: "12px",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
              }}
            >
              <Typography sx={{ color: "var(--text-mute)", fontSize: 12.5 }}>
                {card.label}
              </Typography>
              <Typography
                sx={{
                  mt: 0.6,
                  fontSize: { xs: 19, md: 22 },
                  fontWeight: 600,
                  fontFamily: "var(--font-geist-mono), monospace",
                  color: card.color,
                }}
              >
                {formatAbsAmount(card.value, locale)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}

      {isLoading ? (
        <Typography sx={{ py: 5, color: "var(--text-mute)", textAlign: "center", fontSize: 14 }}>
          {t.budgets.loading}
        </Typography>
      ) : budgets.length ? (
        <Box sx={{ display: "grid", gap: 2 }}>
          {budgets.map((budget) => {
            const rawPercent =
              budget.limit_amount > 0 ? (budget.spent_amount / budget.limit_amount) * 100 : 0;
            const progress = Math.min(rawPercent, 100);
            const overBudget = budget.spent_amount > budget.limit_amount;
            const nearLimit = !overBudget && rawPercent >= 80;
            const diff = Math.abs(budget.limit_amount - budget.spent_amount);

            const statusBadge = overBudget
              ? { label: t.budgets.overBudgetBadge, color: "var(--red)", bg: "rgba(226,102,75,0.12)" }
              : nearLimit
                ? { label: t.budgets.nearLimitBadge, color: "var(--gold)", bg: "rgba(201,162,75,0.14)" }
                : { label: t.budgets.onTrackBadge, color: "var(--green)", bg: "rgba(111,191,139,0.12)" };

            return (
              <Box
                key={budget.id}
                sx={{
                  p: { xs: 2, sm: 2.5 },
                  borderRadius: "12px",
                  backgroundColor: "var(--surface)",
                  border: overBudget
                    ? "1px solid rgba(226,102,75,0.45)"
                    : "1px solid var(--border)",
                }}
              >
                <Box
                  sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 1,
                    mb: 1.25,
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 600, color: "var(--text)" }}>
                      {translateCategory(budget.category_name)}
                    </Typography>
                    <Box
                      component="span"
                      sx={{
                        px: 1,
                        py: 0.25,
                        borderRadius: "99px",
                        backgroundColor: statusBadge.bg,
                        color: statusBadge.color,
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      {statusBadge.label} ({Math.round(rawPercent)}%)
                    </Box>
                  </Box>

                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <Typography
                      sx={{
                        fontFamily: "var(--font-geist-mono), monospace",
                        fontSize: 13.5,
                        color: "var(--text)",
                      }}
                    >
                      {formatAbsAmount(budget.spent_amount, locale)} /{" "}
                      <Box component="span" sx={{ color: "var(--text-mute)" }}>
                        {formatAbsAmount(budget.limit_amount, locale)}
                      </Box>
                    </Typography>
                    <IconButton
                      size="small"
                      aria-label={t.budgets.deleteBudgetAria}
                      onClick={() => void deleteBudget(budget.id)}
                      sx={{
                        color: "var(--text-faint)",
                        p: 0.5,
                        "&:hover": { color: "var(--red)", backgroundColor: "rgba(226,102,75,0.1)" },
                      }}
                    >
                      <ClearIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                </Box>

                <Box
                  sx={{
                    height: 10,
                    borderRadius: 99,
                    backgroundColor: "var(--surface-2)",
                    overflow: "hidden",
                  }}
                >
                  <Box
                    sx={{
                      height: "100%",
                      width: `${progress}%`,
                      borderRadius: 99,
                      background: overBudget
                        ? "#E2664B"
                        : "linear-gradient(90deg, #C9A24B 0%, #E4BD68 100%)",
                      transition: "width 240ms ease",
                    }}
                  />
                </Box>

                <Typography
                  sx={{ mt: 1, fontSize: 12, color: overBudget ? "var(--red)" : "var(--text-mute)" }}
                >
                  {overBudget
                    ? t.budgets.exceededLabel(formatAbsAmount(diff, locale))
                    : t.budgets.remainingLabel(formatAbsAmount(diff, locale))}
                </Typography>
              </Box>
            );
          })}
        </Box>
      ) : (
        <Box
          sx={{
            minHeight: 260,
            display: "grid",
            placeContent: "center",
            justifyItems: "center",
            gap: 1,
            textAlign: "center",
            borderRadius: "12px",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            p: 3,
          }}
        >
          <Typography sx={{ color: "var(--text)", fontFamily: "Georgia, serif", fontSize: 18 }}>
            {t.budgets.emptyTitle}
          </Typography>
          <Typography sx={{ color: "var(--text-mute)", fontSize: 14 }}>
            {t.budgets.emptySubtitle}
          </Typography>
        </Box>
      )}

      <CommonModal
        open={isOpen}
        onClose={() => setIsOpen(false)}
        title={t.budgets.newBudget}
        onConfirm={saveBudget}
        confirmText={isSaving ? t.common.saving : t.budgets.createBudget}
        disableConfirm={!limit || Number(limit) <= 0 || isSaving}
      >
        <Box sx={{ display: "grid", gap: 1.5, pt: 1, pb: 0.5 }}>
          <Box>
            <Typography sx={{ color: "var(--text-mute)", fontSize: 13, mb: 0.75 }}>
              {t.budgets.categoryLabel}
            </Typography>
            <FormControl fullWidth size="small">
              <Select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                sx={{
                  color: "var(--text)",
                  backgroundColor: "var(--input-bg)",
                  borderRadius: "8px",
                  ".MuiOutlinedInput-notchedOutline": { borderColor: "var(--border)" },
                  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: "#C9A24B" },
                  ".MuiSvgIcon-root": { color: "var(--text-mute)" },
                }}
              >
                {categories.map((item) => (
                  <MenuItem key={item} value={item}>
                    {translateCategory(item)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>

          <Box>
            <Typography sx={{ color: "var(--text-mute)", fontSize: 13, mb: 0.75 }}>
              {t.budgets.monthlyLimitLabel}
            </Typography>
            <TextField
              fullWidth
              type="number"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
              placeholder={t.budgets.limitPlaceholder}
              size="small"
              slotProps={{ htmlInput: { min: 1 } }}
              sx={{
                "& .MuiOutlinedInput-root": {
                  color: "var(--text)",
                  backgroundColor: "var(--input-bg)",
                  borderRadius: "8px",
                  "& fieldset": { borderColor: "var(--border)" },
                  "&.Mui-focused fieldset": { borderColor: "#C9A24B" },
                },
                "& .MuiInputBase-input::placeholder": {
                  color: "var(--text-faint)",
                  opacity: 1,
                },
              }}
            />
          </Box>
        </Box>
      </CommonModal>
    </AppPage>
  );
}
